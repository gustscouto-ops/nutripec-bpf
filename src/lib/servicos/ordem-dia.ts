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

export { FUBA_POR_LIMPEZA_PADRAO_KG, exigeLimpeza, ordenarPelaMatriz, planejar, type ItemPlanejado } from "../ordem-dia-regras";
import { FUBA_POR_LIMPEZA_PADRAO_KG, planejar } from "../ordem-dia-regras";

export type ItemOrdemInput = { produtoId: string; quantidadeKg: number; limpezaPrevia?: boolean };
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

/** Cria e assina a Ordem do Dia. */
export async function criarOrdemDia(ctx: Ctx, input: OrdemDiaInput, agora = new Date()) {
  const dataProducao = validarData(input.data);
  const itensEntrada = (input.itens ?? []).filter((i) => i.produtoId);
  if (!itensEntrada.length) throw new ErroNegocio("Inclua ao menos uma ração na Ordem do Dia.");
  if (itensEntrada.some((i) => !(i.quantidadeKg > 0))) throw new ErroNegocio("Informe a quantidade (kg) de cada ração.");
  const fuba = input.fubaPorLimpezaKg && input.fubaPorLimpezaKg > 0 ? input.fubaPorLimpezaKg : FUBA_POR_LIMPEZA_PADRAO_KG;

  const ids = [...new Set([...itensEntrada.map((i) => i.produtoId), ...(input.ultimaRacaoAnteriorId ? [input.ultimaRacaoAnteriorId] : [])])];
  const produtos = await prisma.produto.findMany({ where: { tenantId: ctx.tenantId, id: { in: ids } } });
  const porId = new Map(produtos.map((p) => [p.id, p]));
  for (const i of itensEntrada) {
    const p = porId.get(i.produtoId);
    if (!p || !p.ativo) throw new ErroNegocio("Produto não encontrado.");
    if (p.statusFormula !== "APROVADA") throw new ErroNegocio(`${p.nome}: fórmula sem aprovação do RT. Não pode entrar na Ordem do Dia.`);
  }
  const anterior = input.ultimaRacaoAnteriorId ? porId.get(input.ultimaRacaoAnteriorId) : null;
  const plano = planejar(
    itensEntrada.map((i) => {
      const p = porId.get(i.produtoId)!;
      return { ...i, grupo: p.grupoSensibilidade, pesoSacariaKg: num(p.pesoSacariaKg) };
    }),
    anterior?.grupoSensibilidade ?? null,
    fuba,
  );

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.tenantId}|ORDEM_DIA`}))`;
    const ultimo = await tx.ordemDia.aggregate({ where: { tenantId: ctx.tenantId }, _max: { numero: true } });
    const numero = (ultimo._max.numero ?? 0) + 1;
    const { DD, MM, AA } = partesData(dataProducao);
    const itens = plano.map((p) => ({ ...p, loteFlushing: p.limpezaPrevia ? `FLS-${DD}${MM}${AA}-${numero}.${p.sequencia}` : null }));
    const conteudo = {
      tenantId: ctx.tenantId,
      numero,
      data: input.data,
      fubaPorLimpezaKg: fuba,
      ultimaRacaoAnterior: anterior ? `${anterior.codigo} · ${anterior.nome}` : null,
      itens,
      assinante: { id: ctx.userId, nome: ctx.nome, perfil: ctx.perfil },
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
        userId: ctx.userId,
        userNome: ctx.nome,
        perfil: ctx.perfil,
        hash: hashAssinatura(conteudo),
        createdAt: agora,
        itens: {
          create: itens.map((i) => ({
            sequencia: i.sequencia,
            produtoId: i.produtoId,
            quantidadeKg: i.quantidadeKg,
            sacos: i.sacos,
            grupo: i.grupo,
            limpezaPrevia: i.limpezaPrevia,
            fubaKg: i.fubaKg,
            loteFlushing: i.loteFlushing,
            grupoFlushing: i.grupoFlushing,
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
    sequencia: i.sequencia,
    produtoId: i.produto.id,
    produto: `${i.produto.codigo} · ${i.produto.nome}`,
    quantidadeKg: num(i.quantidadeKg),
    limpezaPrevia: i.limpezaPrevia,
  }));
}

/** Lotes de flushing (fubá das limpezas) com saldo para reaproveitar. */
export async function flushingDisponivel(db: Tx, tenantId: string) {
  const itens = await db.ordemDiaItem.findMany({
    where: { limpezaPrevia: true, fubaKg: { gt: 0 }, ordemDia: { tenantId, excluidoEm: null } },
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
      geradoKg: num(i.fubaKg),
      saldoKg: Math.round((num(i.fubaKg) - i.reaproveitos.reduce((s, r) => s + num(r.flushingKg), 0)) * 1000) / 1000,
    }))
    .filter((f) => f.saldoKg > 0);
}
