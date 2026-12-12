import { prisma, num, type Tx } from "../db";
import { registrarAuditoria } from "../audit";
import { ErroNegocio } from "../erros";
import { hashAssinatura } from "../hash";
import { partesData } from "../lote";
import type { Ctx } from "../auth";

/**
 * POP 05 — Ordem do Dia (Registro 02: montagem da ordem de produção).
 * A sequência das rações segue a matriz de sensibilidade: grupo 1 é o mais sensível e vem primeiro.
 * Voltar de um grupo maior para um menor exige limpeza prévia (flushing com fubá), que gera um lote de flushing
 * reaproveitável só em rações do grupo que deixou o resíduo.
 */

export { FUBA_POR_LIMPEZA_PADRAO_KG, codigoLoteFlushing, exigeLimpeza, ordenarPelaMatriz, planejar, type ItemPlanejado } from "../ordem-dia-regras";
import { FUBA_POR_LIMPEZA_PADRAO_KG, codigoLoteFlushing, planejar } from "../ordem-dia-regras";

/** Item da montagem: nº de batidas × batida (kg) da fórmula = quantidade; ou a quantidade direto (kg). */
/** fubaKg = quantidade prevista do flushing feito antes desta ração (padrão: fubaPorLimpezaKg). */
export type ItemOrdemInput = { produtoId: string; quantidadeKg?: number | null; batidas?: number | null; sacariaKg?: number | null; limpezaPrevia?: boolean; fubaKg?: number | null };

export type OrdemDiaInput = {
  data: string; // AAAA-MM-DD
  fubaPorLimpezaKg?: number | null;
  ultimaRacaoAnteriorId?: string | null;
  observacoes?: string | null;
  itens: ItemOrdemInput[];
};

function validarData(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v ?? "")) throw new ErroNegocio("Informe a data de produção.");
  const d = new Date(`${v}T12:00:00-03:00`);
  if (Number.isNaN(d.getTime())) throw new ErroNegocio("Data de produção inválida.");
  return d;
}

/** Cria e assina a Ordem do Dia (RQ 5.1 — Montagem da Ordem de Produção do Dia). */
export async function criarOrdemDia(ctx: Ctx, input: OrdemDiaInput, agora = new Date(), opcoes: { monitor?: { userId: string; nome: string; perfil: Ctx["perfil"] } } = {}) {
  const dataProducao = validarData(input.data);
  const itensBrutos = (input.itens ?? []).filter((i) => i.produtoId);
  if (!itensBrutos.length) throw new ErroNegocio("Inclua ao menos uma ração na Ordem do Dia.");
  if (itensBrutos.some((i) => !((i.batidas ?? 0) > 0) && !((i.quantidadeKg ?? 0) > 0))) throw new ErroNegocio("Informe o nº de batidas de cada ração.");
  if (itensBrutos.some((i) => i.sacariaKg != null && !(i.sacariaKg > 0))) throw new ErroNegocio("Sacaria inválida.");
  const fuba = input.fubaPorLimpezaKg && input.fubaPorLimpezaKg > 0 ? input.fubaPorLimpezaKg : FUBA_POR_LIMPEZA_PADRAO_KG;

  const ids0 = [...new Set([...itensBrutos.map((i) => i.produtoId), ...(input.ultimaRacaoAnteriorId ? [input.ultimaRacaoAnteriorId] : [])])];
  const produtos = await prisma.produto.findMany({ where: { tenantId: ctx.tenantId, id: { in: ids0 } }, include: { tipoFlushing: true } });
  const porId = new Map(produtos.map((p) => [p.id, p]));
  const itensEntrada = itensBrutos.map((i) => {
    const p = porId.get(i.produtoId);
    const bateladaKg = p ? num(p.tamanhoBateladaKg) : 0;
    const batidas = i.batidas && i.batidas > 0 ? Math.round(i.batidas * 1000) / 1000 : null;
    const quantidadeKg = batidas ? Math.round(batidas * bateladaKg * 1000) / 1000 : Number(i.quantidadeKg);
    return { ...i, batidas, bateladaKg, quantidadeKg, sacariaKg: i.sacariaKg ?? (p ? num(p.pesoSacariaKg) : 1) };
  });
  for (const i of itensEntrada) {
    const p = porId.get(i.produtoId);
    if (!p || !p.ativo) throw new ErroNegocio("Produto não encontrado.");
    if (p.statusFormula !== "APROVADA") throw new ErroNegocio(`${p.nome}: fórmula sem aprovação do RT. Não pode entrar na Ordem do Dia.`);
  }
  const anterior = input.ultimaRacaoAnteriorId ? porId.get(input.ultimaRacaoAnteriorId) : null;
  const plano = planejar(
    itensEntrada.map((i) => {
      const p = porId.get(i.produtoId)!;
      return { produtoId: i.produtoId, quantidadeKg: i.quantidadeKg, limpezaPrevia: i.limpezaPrevia, grupo: p.grupoSensibilidade, pesoSacariaKg: i.sacariaKg, fubaKg: i.fubaKg };
    }),
    anterior?.grupoSensibilidade ?? null,
    fuba,
  );

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.tenantId}|ORDEM_DIA`}))`;
    const ultimo = await tx.ordemDia.aggregate({ where: { tenantId: ctx.tenantId }, _max: { numero: true } });
    const numero = (ultimo._max.numero ?? 0) + 1;
    const { DD, MM, AA } = partesData(dataProducao);
    // o flushing é do tipo definido no PL 01 para o produto que deixou o resíduo (o anterior na sequência)
    const itens = plano.map((p, idx) => {
      const residuo = idx === 0 ? anterior : porId.get(itensEntrada[idx - 1].produtoId);
      const tipo = p.limpezaPrevia ? (residuo?.tipoFlushing ?? null) : null;
      const e = itensEntrada[idx];
      return {
        ...p,
        batidas: e.batidas,
        bateladaKg: e.bateladaKg,
        sacariaKg: e.sacariaKg,
        tipoFlushingNome: p.limpezaPrevia ? (tipo?.nome ?? "Flushing") : null,
        tipoFlushingCodigo: p.limpezaPrevia ? (tipo?.codigo ?? "FL") : null,
        loteFlushing: p.limpezaPrevia ? codigoLoteFlushing(tipo?.codigo ?? "FL", p.numeroFlushing!, DD, MM, AA) : null,
      };
    });
    const assinante = opcoes.monitor ?? { userId: ctx.userId, nome: ctx.nome, perfil: ctx.perfil };
    const conteudo = {
      tenantId: ctx.tenantId,
      numero,
      data: input.data,
      fubaPorLimpezaKg: fuba,
      ultimaRacaoAnterior: anterior ? `${anterior.codigo} · ${anterior.nome}` : null,
      itens,
      assinante: { id: assinante.userId, nome: assinante.nome, perfil: assinante.perfil },
      dataHora: agora.toISOString(),
    };
    const ordem = await tx.ordemDia.create({
      data: {
        tenantId: ctx.tenantId,
        numero,
        data: input.data,
        fubaPorLimpezaKg: fuba,
        ultimaRacaoAnterior: conteudo.ultimaRacaoAnterior,
        grupoAnterior: anterior?.grupoSensibilidade ?? null,
        observacoes: input.observacoes?.trim() || null,
        userId: assinante.userId,
        userNome: assinante.nome,
        perfil: assinante.perfil,
        hash: hashAssinatura(conteudo),
        createdAt: agora,
        itens: {
          create: itens.map((i) => ({
            sequencia: i.numeroOrdem ?? i.sequencia,
            produtoId: i.produtoId,
            quantidadeKg: i.quantidadeKg,
            sacos: i.sacos,
            grupo: i.grupo,
            limpezaPrevia: i.limpezaPrevia,
            fubaKg: i.fubaKg,
            loteFlushing: i.loteFlushing,
            grupoFlushing: i.grupoFlushing,
            batidas: i.batidas,
            bateladaKg: i.bateladaKg || null,
            sacariaKg: i.sacariaKg,
            tipoFlushingNome: i.tipoFlushingNome,
            tipoFlushingCodigo: i.tipoFlushingCodigo,
            numeroOrdem: i.numeroOrdem,
            numeroFlushing: i.numeroFlushing,
          })),
        },
      },
      include: { itens: true },
    });
    await registrarAuditoria(tx, ctx, { tabela: "ordemDia", registroId: ordem.id, acao: "ASSINATURA", depois: ordem });
    return ordem;
  });
}

/** Itens de Ordens do Dia (até 7 dias atrás) que ainda não foram produzidos: o operador escolhe um ao lançar a produção. */
export async function itensParaProduzir(tenantId: string, hoje = new Date()) {
  const desde = new Date(hoje.getTime() - 7 * 86400000);
  const { DD, MM, AAAA } = partesData(desde);
  const itens = await prisma.ordemDiaItem.findMany({
    where: {
      ordemDia: { tenantId, excluidoEm: null, data: { gte: `${AAAA}-${MM}-${DD}` } },
      producao: null,
    },
    include: { ordemDia: { select: { id: true, numero: true, data: true } }, produto: { select: { id: true, codigo: true, nome: true } } },
    orderBy: [{ ordemDia: { data: "asc" } }, { sequencia: "asc" }],
  });
  return itens.map((i) => ({
    id: i.id,
    ordemDiaId: i.ordemDia.id,
    ordemNumero: i.ordemDia.numero,
    data: i.ordemDia.data,
    sequencia: i.numeroOrdem ?? i.sequencia,
    produtoId: i.produto.id,
    produto: `${i.produto.codigo} · ${i.produto.nome}`,
    quantidadeKg: num(i.quantidadeKg),
    limpezaPrevia: i.limpezaPrevia,
  }));
}

/** Lotes de flushing (fubá das limpezas) com saldo para reaproveitar. */
export async function flushingDisponivel(db: Tx, tenantId: string) {
  const itens = await db.ordemDiaItem.findMany({
    where: { limpezaPrevia: true, OR: [{ fubaKg: { gt: 0 } }, { fubaRealKg: { gt: 0 } }], ordemDia: { tenantId, excluidoEm: null } },
    include: {
      reaproveitos: { where: { excluidoEm: null }, select: { flushingKg: true } },
      ordemDia: { select: { data: true } },
      produto: { select: { nome: true } },
    },
    orderBy: { ordemDia: { data: "asc" } },
  });
  return itens
    .map((i) => ({
      id: i.id,
      lote: i.loteFlushing ?? `FLS-${i.id.slice(-6)}`,
      data: i.ordemDia.data,
      grupo: i.grupoFlushing,
      origem: `Limpeza antes de ${i.produto.nome}`,
      geradoKg: num(i.fubaRealKg ?? i.fubaKg),
      saldoKg: Math.round((num(i.fubaRealKg ?? i.fubaKg) - i.reaproveitos.reduce((s, r) => s + num(r.flushingKg), 0)) * 1000) / 1000,
    }))
    .filter((f) => f.saldoKg > 0);
}

/**
 * Quantidade de fubá realmente usada no flushing (passa da prevista pelo arraste de produto na limpeza).
 * Registrada por quem lança, até o RT conferir a ordem.
 */
export async function registrarFlushingReal(ctx: Ctx, itemId: string, kg: number) {
  if (!(kg > 0) || kg > 100000) throw new ErroNegocio("Informe a quantidade de flushing utilizada (kg).");
  const item = await prisma.ordemDiaItem.findFirst({ where: { id: itemId, limpezaPrevia: true, ordemDia: { tenantId: ctx.tenantId } }, include: { ordemDia: true } });
  if (!item) throw new ErroNegocio("Flushing não encontrado.");
  if (item.ordemDia.excluidoEm) throw new ErroNegocio("Ordem do Dia excluída.");
  const conferida = await prisma.controleVerificacao.findFirst({ where: { tenantId: ctx.tenantId, tipo: "ORDEM_DIA", registroId: item.ordemDiaId } });
  if (conferida) throw new ErroNegocio("A ordem já foi verificada pelo RT: a quantidade do flushing não muda mais.");
  const usado = await prisma.producaoOrdem.aggregate({ where: { flushingItemId: item.id, excluidoEm: null }, _sum: { flushingKg: true } });
  if (kg + 0.0005 < num(usado._sum.flushingKg ?? 0)) throw new ErroNegocio(`Já foram reaproveitados ${num(usado._sum.flushingKg ?? 0)} kg deste flushing.`);
  const kgR = Math.round(kg * 1000) / 1000;
  return prisma.$transaction(async (tx) => {
    const depois = await tx.ordemDiaItem.update({ where: { id: item.id }, data: { fubaRealKg: kgR } });
    await registrarAuditoria(tx, ctx, { tabela: "ordemDiaItem", registroId: item.id, acao: "ALTERACAO", antes: { fubaRealKg: item.fubaRealKg }, depois: { fubaRealKg: kgR, loteFlushing: item.loteFlushing } });
    return depois;
  });
}

/** Guarda do RQ 5.1: 2 anos a partir da data de produção; depois, exclusão automática (soft delete com registro). */
export const ANOS_GUARDA_ORDEM_DIA = 2;
export function ordemDiaArquivadaAte(data: string) {
  const [a, m, d] = data.split("-").map(Number);
  return `${a + ANOS_GUARDA_ORDEM_DIA}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export async function excluirOrdensDiaVencidas(agora = new Date()) {
  const { DD, MM, AAAA } = partesData(agora);
  const limite = `${Number(AAAA) - ANOS_GUARDA_ORDEM_DIA}-${MM}-${DD}`;
  const vencidas = await prisma.ordemDia.findMany({ where: { excluidoEm: null, data: { lt: limite } }, select: { id: true, tenantId: true, numero: true, data: true } });
  for (const o of vencidas) {
    await prisma.$transaction(async (tx) => {
      await tx.ordemDia.update({ where: { id: o.id }, data: { excluidoEm: agora } });
      const motivo = `Prazo de guarda: ${ANOS_GUARDA_ORDEM_DIA} anos (RQ 5.1).`;
      await tx.controleExclusao.create({
        data: {
          tenantId: o.tenantId,
          tipo: "ORDEM_DIA",
          registroId: o.id,
          descricao: `Ordem do Dia nº ${String(o.numero).padStart(4, "0")} de ${o.data.split("-").reverse().join("/")}`,
          motivo,
          estavaAssinado: true,
          userId: "sistema",
          nome: "Sistema (prazo de guarda)",
          perfil: null,
          dataHora: agora,
          hash: hashAssinatura({ tipo: "ORDEM_DIA", registroId: o.id, motivo, dataHora: agora.toISOString() }),
          ip: null,
        },
      });
    });
  }
  return vencidas.length;
}
