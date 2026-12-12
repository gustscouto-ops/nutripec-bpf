import { Prisma, type LoteMateriaPrima, type RqExecucao } from "@prisma/client";
import { prisma, num } from "../db";
import { registrarAuditoria } from "../audit";
import { ErroNegocio } from "../erros";
import { hashAssinatura } from "../hash";
import { codigoUnico } from "../lote";
import { periodoDoDia } from "../agenda";
import { avaliarRespostas, type CampoRq, type Respostas } from "../rq/campos";
import type { Ctx } from "../auth";
import { saldosMp } from "./controles";
import { reprovarSeAtingiuLimite } from "./avaliacao-fornecedor";
import { CODIGO_RQ_RECEBIMENTO, MAX_FOTOS, abrirNcsDaExecucao, gravarFotos, modeloEfetivo, proximoNumero, travarRq, validarFotos } from "./rq";

export { CODIGO_RQ_RECEBIMENTO, MAX_FOTOS };

export type RecebimentoInput = {
  fornecedorId: string;
  materiaPrimaId: string;
  numeroNf?: string | null;
  quantidadeKg: number;
  loteFornecedor?: string | null;
  /** Data do recebimento (AAAA-MM-DD). Padrão: hoje. */
  dataRecebimento?: string | null;
  tipo?: TipoCarga | null;
  dataFabricacao?: string | null;
  dataValidade?: string | null;
  placaVeiculo?: string | null;
  transportadora?: string | null;
  motorista?: string | null;
  observacoes?: string | null;
  respostas: Respostas;
  fotos: { conteudo: Buffer; mimeType: string; descricao?: string }[];
};

export type TipoCarga = "ENSACADO" | "A_GRANEL";
export const ROTULO_TIPO_CARGA: Record<TipoCarga, string> = { ENSACADO: "Ensacado", A_GRANEL: "A granel" };

/** Prazo de guarda dos registros (IN MAPA 04/2007): 2 anos. */
export const ANOS_GUARDA = 2;
export const arquivadoAte = (recebido: Date) => {
  const d = new Date(recebido);
  d.setFullYear(d.getFullYear() + ANOS_GUARDA);
  return d;
};

export type CabecalhoRecebimento = {
  fornecedor: { id: string; razaoSocial: string; cnpj: string | null; registroMapa: string | null };
  materiaPrima: { id: string; nome: string; categoria: string; unidade: string };
  numeroNf: string;
  quantidadeKg: number;
  loteFornecedor: string | null;
  dataRecebimento?: string;
  tipo?: TipoCarga | null;
  dataFabricacao: string | null;
  dataValidade: string | null;
  placaVeiculo: string | null;
  transportadora: string | null;
  motorista: string | null;
  codigoLoteInterno: string;
  limites: { umidadeMaxPct: number | null; temperaturaMaxC: number | null };
};

function data(v?: string | null) {
  if (!v) return null;
  const d = new Date(`${v}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new ErroNegocio("Data inválida.");
  return d;
}

/** Pares fornecedor × matéria-prima liberados para recebimento (fornecedor aprovado e MP homologada). */
export async function paresHomologados(tenantId: string) {
  return prisma.fornecedorMateriaPrima.findMany({
    where: {
      homologado: true,
      fornecedor: { tenantId, ativo: true, excluidoEm: null, statusQualificacao: "APROVADO" },
      materiaPrima: { tenantId, ativo: true },
    },
    include: { fornecedor: true, materiaPrima: true },
    orderBy: [{ fornecedor: { razaoSocial: "asc" } }, { materiaPrima: { nomeComercial: "asc" } }],
  });
}

/**
 * RQ 1.2 — Recebimento e Inspeção de Carga.
 * Valida o checklist, gera o lote interno, grava fotos, assina (hash SHA-256) e cria o lote de MP.
 * Carga conforme → lote LIBERADO. Qualquer não conformidade → lote em QUARENTENA até decisão do RT.
 */
export async function registrarRecebimento(ctx: Ctx, input: RecebimentoInput, monitor?: { userId: string; nome: string; perfil: Ctx["perfil"] }) {
  // "Monitorado por": quem assina pode ser outra pessoa digitando a própria senha neste aparelho
  const assinante = monitor ?? { userId: ctx.userId, nome: ctx.nome, perfil: ctx.perfil };
  const numeroNf = input.numeroNf?.trim() ?? "";
  if (!(input.quantidadeKg > 0)) throw new ErroNegocio("Informe a quantidade (kg).", { quantidadeKg: "Obrigatório" });
  if (input.tipo && input.tipo !== "ENSACADO" && input.tipo !== "A_GRANEL") throw new ErroNegocio("Tipo inválido: Ensacado ou A granel.");
  const hojeBrt = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const diaRecebimento = input.dataRecebimento?.trim() || hojeBrt;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(diaRecebimento)) throw new ErroNegocio("Data de recebimento inválida.", { dataRecebimento: "Inválida" });
  if (diaRecebimento > hojeBrt) throw new ErroNegocio("A data de recebimento não pode ser futura.", { dataRecebimento: "Futura" });
  const numeroLote = (input.loteFornecedor ?? "").trim().toUpperCase().replace(/\s+/g, " ");
  if (!numeroLote) throw new ErroNegocio("Informe o Nº do Lote da matéria-prima.", { loteFornecedor: "Obrigatório" });
  validarFotos(input.fotos);

  const [tenant, modelo, vinculo] = await Promise.all([
    prisma.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId } }),
    modeloEfetivo(ctx.tenantId, CODIGO_RQ_RECEBIMENTO),
    prisma.fornecedorMateriaPrima.findUnique({
      where: { fornecedorId_materiaPrimaId: { fornecedorId: input.fornecedorId, materiaPrimaId: input.materiaPrimaId } },
      include: { fornecedor: true, materiaPrima: true },
    }),
  ]);
  if (!modelo || !modelo.ativo) throw new ErroNegocio("RQ 1.2 indisponível.");
  if (!vinculo || vinculo.fornecedor.tenantId !== ctx.tenantId || vinculo.materiaPrima.tenantId !== ctx.tenantId) {
    throw new ErroNegocio("Esta matéria-prima não está vinculada a este fornecedor.");
  }
  if (vinculo.fornecedor.excluidoEm) throw new ErroNegocio("Fornecedor excluído do cadastro. Recebimento bloqueado.");
  if (vinculo.fornecedor.statusQualificacao !== "APROVADO") {
    throw new ErroNegocio("Fornecedor não homologado (POP 01). Recebimento bloqueado.");
  }
  if (!vinculo.homologado) throw new ErroNegocio("Matéria-prima não homologada para este fornecedor (POP 01).");

  const mp = vinculo.materiaPrima;
  const limites = {
    umidadeMaxPct: mp.umidadeMaxPct === null ? null : num(mp.umidadeMaxPct),
    temperaturaMaxC: mp.temperaturaMaxC === null ? null : num(mp.temperaturaMaxC),
  };
  const campos = modelo.campos as unknown as CampoRq[];
  // Na ficha da fábrica a não conformidade (NÃO) é descrita em Observações: ela vale como descrição de cada item,
  // e a ação imediata é a quarentena do lote até a decisão do RT.
  const observacoes = input.observacoes?.trim() || "";
  const respostasEntrada: Respostas = Object.fromEntries(
    Object.entries(input.respostas ?? {}).map(([k, r]) => [
      k,
      r && !r.descricaoNc && observacoes.length >= 5 ? { ...r, descricaoNc: observacoes, acaoCorretiva: r.acaoCorretiva || "Lote em quarentena até a decisão do RT." } : r,
    ]),
  );
  const avaliacao = avaliarRespostas(campos, respostasEntrada, limites);
  if (Object.keys(avaliacao.erros).some((k) => avaliacao.erros[k].startsWith("Não conformidade"))) {
    throw new ErroNegocio("Há item com NÃO (ou umidade acima do limite): descreva o ocorrido em Observações.", { observacoes: "Descreva a não conformidade" });
  }
  if (Object.keys(avaliacao.erros).length) {
    throw new ErroNegocio("Checklist incompleto. Revise os itens destacados.", avaliacao.erros);
  }

  // Fotos são gravadas antes da transação; o hash de cada uma entra no conteúdo assinado.
  const fotos = await gravarFotos(ctx.tenantId, input.fotos);

  for (let tentativa = 0; ; tentativa++) {
    try {
      const feito = await prisma.$transaction(async (tx) => {
        const agora = new Date();
        // recebimento lançado em outro dia: vale a data informada (meio-dia, horário de Brasília)
        const recebidoEm = diaRecebimento === hojeBrt ? agora : new Date(`${diaRecebimento}T12:00:00-03:00`);
        const periodo = periodoDoDia(recebidoEm);
        await travarRq(tx, ctx.tenantId, modelo.codigoRq);
        const numero = await proximoNumero(tx, ctx.tenantId, modelo.codigoRq);
        // o lote da MP é o Nº do Lote informado na entrada (sufixo -2, -3... se repetir)
        const codigoLoteInterno = await codigoUnico(
          numeroLote,
          async (c) => !!(await tx.loteMateriaPrima.findUnique({ where: { tenantId_codigoLoteInterno: { tenantId: ctx.tenantId, codigoLoteInterno: c } } })),
        );

        const cabecalho: CabecalhoRecebimento = {
          fornecedor: {
            id: vinculo.fornecedor.id,
            razaoSocial: vinculo.fornecedor.razaoSocial,
            cnpj: vinculo.fornecedor.cnpj,
            registroMapa: vinculo.registroMapa ?? vinculo.fornecedor.registroMapa,
          },
          materiaPrima: { id: mp.id, nome: mp.nomeComercial, categoria: mp.categoria, unidade: mp.unidadeMedida },
          numeroNf,
          quantidadeKg: input.quantidadeKg,
          loteFornecedor: numeroLote,
          dataRecebimento: diaRecebimento,
          tipo: input.tipo ?? null,
          dataFabricacao: input.dataFabricacao || null,
          dataValidade: input.dataValidade || null,
          placaVeiculo: input.placaVeiculo?.trim().toUpperCase() || null,
          transportadora: input.transportadora?.trim() || null,
          motorista: input.motorista?.trim() || null,
          codigoLoteInterno,
          limites,
        };

        const hash = hashAssinatura({
          tenantId: ctx.tenantId,
          rq: modelo.codigoRq,
          versaoModelo: modelo.versao,
          campos,
          numero,
          dataHora: agora.toISOString(),
          assinante: { id: assinante.userId, nome: assinante.nome, perfil: assinante.perfil },
          status: avaliacao.status,
          cabecalho,
          respostas: avaliacao.respostas,
          observacoes: input.observacoes?.trim() || null,
          fotos: fotos.map((f) => f.hashArquivo),
        });

        const execucao: RqExecucao = await tx.rqExecucao.create({
          data: {
            tenantId: ctx.tenantId,
            rqModeloId: modelo.id,
            codigoRq: modelo.codigoRq,
            versaoModelo: modelo.versao,
            campos: campos as unknown as Prisma.InputJsonValue,
            numero,
            referenciaInicio: periodo.inicio,
            referenciaFim: periodo.fim,
            userIdAssinatura: assinante.userId,
            nomeAssinatura: assinante.nome,
            perfilAssinatura: assinante.perfil,
            dataHoraExecucao: agora,
            status: avaliacao.status,
            respostas: avaliacao.respostas as Prisma.InputJsonValue,
            cabecalho: cabecalho as unknown as Prisma.InputJsonValue,
            observacoes: input.observacoes?.trim() || null,
            hashAssinatura: hash,
            ipOrigem: ctx.ip,
            pdfUrl: null,
            fotos: { create: fotos },
          },
        });

        const conforme = avaliacao.status === "CONFORME";
        const lote: LoteMateriaPrima = await tx.loteMateriaPrima.create({
          data: {
            tenantId: ctx.tenantId,
            materiaPrimaId: mp.id,
            fornecedorId: vinculo.fornecedor.id,
            codigoLoteInterno,
            loteFornecedor: cabecalho.loteFornecedor,
            numeroNf,
            quantidadeKg: input.quantidadeKg,
            dataRecebimento: recebidoEm,
            dataFabricacao: data(input.dataFabricacao),
            dataValidade: data(input.dataValidade),
            status: conforme ? "LIBERADO" : "QUARENTENA",
            aprovado: conforme,
            rqExecucaoId: execucao.id,
          },
        });
        await tx.rqExecucao.update({ where: { id: execucao.id }, data: { pdfUrl: `/api/rq/${execucao.id}/pdf` } });

        await registrarAuditoria(tx, ctx, { tabela: "rqExecucao", registroId: execucao.id, acao: "ASSINATURA", depois: { ...execucao, fotos } });
        await registrarAuditoria(tx, ctx, { tabela: "loteMateriaPrima", registroId: lote.id, acao: "CREATE", depois: lote });
        const ncs = await abrirNcsDaExecucao(tx, ctx, execucao, modelo, avaliacao, {
          fornecedorId: vinculo.fornecedor.id,
          loteReferencia: codigoLoteInterno,
          prefixoTitulo: `${mp.nomeComercial} (${codigoLoteInterno})`,
        });
        return { execucao, lote, ncs };
      });
      // RQ 1.3: 3 faltas da mesma característica no ano reprovam o fornecedor
      const reprovacao = feito.execucao.status === "NAO_CONFORME" ? await reprovarSeAtingiuLimite(ctx, vinculo.fornecedor.id, feito.lote.dataRecebimento) : null;
      return { ...feito, reprovacao };
    } catch (e) {
      const conflito = e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
      if (conflito && tentativa < 3) continue; // dois recebimentos simultâneos: tenta o próximo número
      throw e;
    }
  }
}

/** Decisão do RT sobre lote em quarentena (liberar com ressalva ou reprovar/devolver). */
export async function decidirLote(ctx: Ctx, loteId: string, decisao: "LIBERADO" | "REPROVADO", motivo: string) {
  if ((motivo ?? "").trim().length < 5) throw new ErroNegocio("Descreva a justificativa da decisão.");
  return prisma.$transaction(async (tx) => {
    const lote = await tx.loteMateriaPrima.findFirst({ where: { id: loteId, tenantId: ctx.tenantId }, include: { consumos: true } });
    if (!lote) throw new ErroNegocio("Lote não encontrado.");
    if (lote.excluidoEm) throw new ErroNegocio("Esta entrada de matéria-prima foi excluída.");
    if (lote.status !== "QUARENTENA") throw new ErroNegocio("Somente lotes em quarentena aguardam decisão.");
    const depois = await tx.loteMateriaPrima.update({
      where: { id: lote.id },
      data: {
        status: decisao,
        aprovado: decisao === "LIBERADO",
        decisaoRtUserId: ctx.userId,
        decisaoRtNome: ctx.nome,
        decisaoRtEm: new Date(),
        decisaoRtMotivo: motivo.trim(),
      },
    });
    const { consumos: _c, ...antes } = lote;
    await registrarAuditoria(tx, ctx, { tabela: "loteMateriaPrima", registroId: lote.id, acao: `DECISAO_RT_${decisao}`, antes, depois });
    return depois;
  });
}

/** Saldo em estoque (kg) de cada lote = recebido − consumido em produção. */
/** Saída (kg) de cada lote = dosado em produção + vendido diretamente (controles excluídos não contam). */
export async function saldosLotes(tenantId: string, loteIds?: string[]) {
  const saidas = await saldosMp(prisma, tenantId, loteIds);
  return new Map([...saidas].map(([id, s]) => [id, s.producao + s.venda]));
}


/**
 * Prazo de guarda (IN MAPA 04/2007): a entrada de MP fica no arquivo por 2 anos. Depois disso, e só se o lote
 * não tiver mais saldo nem saída (produção ou venda direta) nos últimos 2 anos, o sistema a exclui sozinho.
 * Nada é apagado do banco: a entrada sai das telas e fica a marca de exclusão (com motivo e hash), como nas exclusões manuais.
 * Chamado pelo agendamento diário (/api/cron/alertas).
 */
export async function excluirEntradasVencidas(agora = new Date(), somenteEmpresa?: string) {
  const limite = new Date(agora);
  limite.setFullYear(limite.getFullYear() - ANOS_GUARDA);
  const candidatos = await prisma.loteMateriaPrima.findMany({
    where: {
      ...(somenteEmpresa ? { tenantId: somenteEmpresa } : {}),
      excluidoEm: null,
      dataRecebimento: { lt: limite },
      consumos: { none: { ordem: { excluidoEm: null, dataHoraInicio: { gte: limite } } } },
      vendasDiretas: { none: { venda: { excluidoEm: null, dataHora: { gte: limite } } } },
    },
    select: { id: true, tenantId: true, quantidadeKg: true, codigoLoteInterno: true, dataRecebimento: true, rqExecucaoId: true, materiaPrima: { select: { nomeComercial: true } } },
  });
  const porEmpresa = new Map<string, typeof candidatos>();
  for (const l of candidatos) porEmpresa.set(l.tenantId, [...(porEmpresa.get(l.tenantId) ?? []), l]);

  const excluidos: { tenantId: string; loteId: string; codigo: string }[] = [];
  for (const [tenantId, lotes] of porEmpresa) {
    const saidas = await saldosMp(prisma, tenantId, lotes.map((l) => l.id));
    for (const l of lotes) {
      const s = saidas.get(l.id);
      if (num(l.quantidadeKg) - (s ? s.producao + s.venda : 0) > 0.0005) continue; // ainda tem saldo: continua no arquivo
      const verificado = l.rqExecucaoId ? !!(await prisma.rqVerificacao.findUnique({ where: { rqExecucaoId: l.rqExecucaoId } })) : false;
      const descricao = `Entrada de MP ${l.codigoLoteInterno} (${l.materiaPrima.nomeComercial})`;
      const motivo = `Prazo de guarda de ${ANOS_GUARDA} anos encerrado (recebida em ${l.dataRecebimento.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}, sem saldo). Exclusão automática conforme a IN MAPA 04/2007.`;
      await prisma.$transaction(async (tx) => {
        await tx.loteMateriaPrima.update({ where: { id: l.id }, data: { excluidoEm: agora } });
        if (l.rqExecucaoId) await tx.rqExecucao.update({ where: { id: l.rqExecucaoId }, data: { excluidoEm: agora } });
        const conteudo = { tipo: "ENTRADA_MP", registroId: l.id, descricao, motivo, estavaAssinado: verificado, por: "sistema", dataHora: agora.toISOString() };
        await tx.controleExclusao.create({
          data: { tenantId, tipo: "ENTRADA_MP", registroId: l.id, descricao, motivo, estavaAssinado: verificado, userId: "sistema", nome: "Sistema (prazo de guarda)", perfil: null, dataHora: agora, hash: hashAssinatura(conteudo) },
        });
        await tx.auditLog.create({ data: { tenantId, userNome: "Sistema", tabelaAfetada: "ENTRADA_MP", registroId: l.id, acao: "EXCLUSAO_PRAZO_GUARDA", dadosNovos: conteudo } });
      });
      excluidos.push({ tenantId, loteId: l.id, codigo: l.codigoLoteInterno });
    }
  }
  return excluidos;
}
