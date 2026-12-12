import type { AvaliacaoFornecedor, Prisma } from "@prisma/client";
import { prisma, type Tx } from "../db";
import { registrarAuditoria } from "../audit";
import { ErroNegocio } from "../erros";
import { hashAssinatura } from "../hash";
import { pode } from "../permissions";
import type { Ctx } from "../auth";
import type { CampoRq, Respostas } from "../rq/campos";
import { CAMPOS_RQ_1_2 } from "../rq/catalogo";
import { CODIGO_RQ_RECEBIMENTO, codigosEquivalentes } from "../rq/codigos";
import { CRITERIOS, LIMITE_FALTAS, type IdCriterio, type ItemAvaliacao, type Nota, type Ocorrencia, type RegistroMapa } from "./avaliacao-fornecedor-regras";

export * from "./avaliacao-fornecedor-regras";

/**
 * RQ 1.3 — Qualificação e Avaliação dos Fornecedores.
 *
 * Cada NÃO da avaliação de entrada (RQ 1.2) é uma falta do fornecedor naquela característica.
 * Três faltas da mesma característica no mesmo ano (janeiro a dezembro, data do recebimento)
 * reprovam o fornecedor automaticamente. A avaliação anual congela o resumo do ano, é assinada
 * pelo Monitorado por e conferida pelo Verificado por (RT), e fica no arquivo por 2 anos.
 */

export const ANOS_GUARDA_AVALIACAO = 2;

export type ResumoAno = {
  fornecedorId: string;
  ano: number;
  entradas: number;
  entradasComFalta: number;
  itens: ItemAvaliacao[];
  reprovado: boolean;
  /** Características que chegaram ao limite de faltas. */
  motivos: string[];
};

/** A umidade acima do limite e o NÃO em "umidade dentro dos padrões" são a mesma característica. */
const MESMA_CARACTERISTICA: Record<string, string> = { umidade: "umidade_padrao" };
const ITENS_FICHA = CAMPOS_RQ_1_2.filter((c) => c.tipo === "conformidade");

/** Início e fim do ano no horário de Brasília. */
export function periodoDoAno(ano: number) {
  return { inicio: new Date(`${ano}-01-01T00:00:00-03:00`), fim: new Date(`${ano + 1}-01-01T00:00:00-03:00`) };
}

export const anoBrt = (d: Date = new Date()) => Number(d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).slice(0, 4));
const dataBr = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/** Faltas de cada característica nas entradas de MP do fornecedor no ano. */
export async function resumoDoAno(db: Tx, tenantId: string, fornecedorId: string, ano: number): Promise<ResumoAno> {
  const { inicio, fim } = periodoDoAno(ano);
  const lotes = await db.loteMateriaPrima.findMany({
    where: {
      tenantId,
      fornecedorId,
      excluidoEm: null,
      dataRecebimento: { gte: inicio, lt: fim },
      rqExecucao: { excluidoEm: null, codigoRq: { in: codigosEquivalentes(CODIGO_RQ_RECEBIMENTO) } },
    },
    select: {
      codigoLoteInterno: true,
      dataRecebimento: true,
      materiaPrima: { select: { nomeComercial: true } },
      rqExecucao: { select: { codigoRq: true, numero: true, campos: true, respostas: true } },
    },
    orderBy: { dataRecebimento: "asc" },
  });

  const itens = new Map<string, ItemAvaliacao>(ITENS_FICHA.map((c) => [c.id, { id: c.id, rotulo: c.rotulo, faltas: 0, ocorrencias: [] }]));
  let entradasComFalta = 0;
  for (const l of lotes) {
    const rq = l.rqExecucao!;
    const campos = rq.campos as unknown as CampoRq[];
    const respostas = rq.respostas as unknown as Respostas;
    const chaves = new Set<string>();
    for (const c of campos) {
      if (respostas[c.id]?.conforme !== false) continue;
      const id = MESMA_CARACTERISTICA[c.id] ?? c.id;
      chaves.add(id);
      if (!itens.has(id)) itens.set(id, { id, rotulo: c.rotulo, faltas: 0, ocorrencias: [] });
    }
    if (chaves.size) entradasComFalta++;
    for (const id of chaves) {
      const item = itens.get(id)!;
      item.faltas++;
      item.ocorrencias.push({ lote: l.codigoLoteInterno, data: dataBr(l.dataRecebimento), produto: l.materiaPrima.nomeComercial, rq: `${rq.codigoRq} nº ${String(rq.numero).padStart(4, "0")}` });
    }
  }
  const lista = [...itens.values()];
  const motivos = lista.filter((i) => i.faltas >= LIMITE_FALTAS).map((i) => i.rotulo);
  return { fornecedorId, ano, entradas: lotes.length, entradasComFalta, itens: lista, reprovado: motivos.length > 0, motivos };
}

/**
 * Depois de uma entrada com NÃO: se o fornecedor chegou a 3 faltas na mesma característica no ano,
 * fica reprovado (a Entrada de MP deixa de aceitar cargas dele até o RT homologar de novo).
 */
export async function reprovarSeAtingiuLimite(ctx: Ctx, fornecedorId: string, recebidoEm: Date) {
  const ano = anoBrt(recebidoEm);
  const resumo = await resumoDoAno(prisma, ctx.tenantId, fornecedorId, ano);
  if (!resumo.reprovado) return null;
  const f = await prisma.fornecedor.findFirst({ where: { id: fornecedorId, tenantId: ctx.tenantId } });
  if (!f || f.statusQualificacao === "REPROVADO") return null;
  const depois = await prisma.$transaction(async (tx) => {
    const d = await tx.fornecedor.update({ where: { id: f.id }, data: { statusQualificacao: "REPROVADO", dataQualificacao: new Date() } });
    await registrarAuditoria(tx, ctx, {
      tabela: "fornecedor",
      registroId: f.id,
      acao: "REPROVACAO_AUTOMATICA",
      antes: { statusQualificacao: f.statusQualificacao },
      depois: { statusQualificacao: "REPROVADO", ano, motivos: resumo.motivos, regra: `${LIMITE_FALTAS} faltas da mesma característica no ano (RQ 1.3)` },
    });
    return d;
  });
  return { fornecedor: depois.razaoSocial, ano, motivos: resumo.motivos };
}

/** Registra a avaliação anual (assinatura do Monitorado por). O resultado sai das faltas do ano. */
export async function registrarAvaliacao(
  ctx: Ctx,
  input: {
    fornecedorId: string;
    ano: number;
    observacoes?: string | null;
    registroMapa: RegistroMapa;
    criterios: Record<IdCriterio, Nota>;
    /** O Monitor pode reprovar mesmo sem chegar a 3 faltas; com 3 faltas a reprovação é obrigatória. */
    reprovar?: boolean;
  },
  monitor: { userId: string; nome: string; perfil: Ctx["perfil"]; registroProfissional?: string | null },
  agora = new Date(),
): Promise<AvaliacaoFornecedor> {
  if (!pode(ctx, "operacao:registrar")) throw new ErroNegocio("Seu perfil não registra avaliações.");
  const ano = Number(input.ano);
  if (!Number.isInteger(ano) || ano < 2000 || ano > anoBrt(agora)) throw new ErroNegocio("Ano da avaliação inválido.");
  const f = await prisma.fornecedor.findFirst({ where: { id: input.fornecedorId, tenantId: ctx.tenantId, excluidoEm: null } });
  if (!f) throw new ErroNegocio("Fornecedor não encontrado.");
  const ja = await prisma.avaliacaoFornecedor.findFirst({ where: { tenantId: ctx.tenantId, fornecedorId: f.id, ano, excluidoEm: null } });
  if (ja) throw new ErroNegocio(`Já existe a avaliação de ${ano} deste fornecedor (nº ${String(ja.numero).padStart(4, "0")}). Para refazer, exclua a anterior.`);

  if (!["SIM", "NAO", "NA"].includes(input.registroMapa)) throw new ErroNegocio("Marque se o fornecedor possui registro no MAPA (Sim, Não ou N/A).");
  const criterios = Object.fromEntries(CRITERIOS.map((c) => [c.id, input.criterios?.[c.id]])) as Record<IdCriterio, Nota>;
  const semNota = CRITERIOS.filter((c) => !["OTIMO", "BOM", "REGULAR"].includes(criterios[c.id]));
  if (semNota.length) throw new ErroNegocio(`Marque Ótimo, Bom ou Regular em: ${semNota.map((c) => c.rotulo).join(", ")}.`);

  const resumo = await resumoDoAno(prisma, ctx.tenantId, f.id, ano);
  const resultado = resumo.reprovado || input.reprovar ? "REPROVADO" : "APROVADO";
  const observacoes = input.observacoes?.trim() || null;

  for (let tentativa = 0; ; tentativa++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const ultimo = await tx.avaliacaoFornecedor.aggregate({ where: { tenantId: ctx.tenantId }, _max: { numero: true } });
        const numero = (ultimo._max.numero ?? 0) + 1;
        const conteudo = {
          tenantId: ctx.tenantId,
          rq: "RQ 1.3",
          numero,
          fornecedor: { id: f.id, codigo: f.codigo, razaoSocial: f.razaoSocial, cnpj: f.cnpj },
          ano,
          resultado,
          registroMapa: input.registroMapa,
          criterios,
          entradas: resumo.entradas,
          entradasComFalta: resumo.entradasComFalta,
          itens: resumo.itens,
          observacoes,
          assinante: { id: monitor.userId, nome: monitor.nome, perfil: monitor.perfil },
          dataHora: agora.toISOString(),
        };
        const a = await tx.avaliacaoFornecedor.create({
          data: {
            tenantId: ctx.tenantId,
            numero,
            fornecedorId: f.id,
            ano,
            resultado,
            registroMapa: input.registroMapa,
            criterios,
            entradas: resumo.entradas,
            entradasComFalta: resumo.entradasComFalta,
            itens: resumo.itens as unknown as Prisma.InputJsonValue,
            observacoes,
            dataHora: agora,
            userId: monitor.userId,
            nome: monitor.nome,
            perfil: monitor.perfil,
            registroProfissional: monitor.registroProfissional ?? null,
            hash: hashAssinatura(conteudo),
            ip: ctx.ip,
            sessaoUserId: ctx.userId,
          },
        });
        await registrarAuditoria(tx, ctx, { tabela: "avaliacaoFornecedor", registroId: a.id, acao: "ASSINATURA", depois: a });
        // a avaliação reprovada também reprova o cadastro, se ainda não estiver
        if (resultado === "REPROVADO" && f.statusQualificacao !== "REPROVADO") {
          await tx.fornecedor.update({ where: { id: f.id }, data: { statusQualificacao: "REPROVADO", dataQualificacao: agora } });
          await registrarAuditoria(tx, ctx, { tabela: "fornecedor", registroId: f.id, acao: "REPROVACAO_AVALIACAO", antes: { statusQualificacao: f.statusQualificacao }, depois: { statusQualificacao: "REPROVADO", avaliacao: a.id } });
        }
        return a;
      });
    } catch (e) {
      const conflito = e instanceof Error && "code" in e && (e as { code?: string }).code === "P2002";
      if (conflito && tentativa < 3) continue;
      throw e;
    }
  }
}

export const arquivadaAte = (d: Date) => {
  const x = new Date(d);
  x.setFullYear(x.getFullYear() + ANOS_GUARDA_AVALIACAO);
  return x;
};

/** Prazo de guarda: depois de 2 anos a avaliação sai do arquivo sozinha (fica a marca de exclusão). */
export async function excluirAvaliacoesVencidas(agora = new Date(), somenteEmpresa?: string) {
  const limite = new Date(agora);
  limite.setFullYear(limite.getFullYear() - ANOS_GUARDA_AVALIACAO);
  const vencidas = await prisma.avaliacaoFornecedor.findMany({
    where: { ...(somenteEmpresa ? { tenantId: somenteEmpresa } : {}), excluidoEm: null, dataHora: { lt: limite } },
    include: { fornecedor: { select: { razaoSocial: true } } },
  });
  for (const a of vencidas) {
    const verificado = !!(await prisma.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo: "AVALIACAO_FORNECEDOR", registroId: a.id } } }));
    const descricao = `Avaliação de fornecedor nº ${String(a.numero).padStart(4, "0")} (${a.fornecedor.razaoSocial}, ${a.ano})`;
    const motivo = `Prazo de guarda de ${ANOS_GUARDA_AVALIACAO} anos encerrado. Exclusão automática.`;
    const conteudo = { tipo: "AVALIACAO_FORNECEDOR", registroId: a.id, descricao, motivo, estavaAssinado: verificado, por: "sistema", dataHora: agora.toISOString() };
    await prisma.$transaction(async (tx) => {
      await tx.avaliacaoFornecedor.update({ where: { id: a.id }, data: { excluidoEm: agora } });
      await tx.controleExclusao.create({
        data: { tenantId: a.tenantId, tipo: "AVALIACAO_FORNECEDOR", registroId: a.id, descricao, motivo, estavaAssinado: verificado, userId: "sistema", nome: "Sistema (prazo de guarda)", perfil: null, dataHora: agora, hash: hashAssinatura(conteudo) },
      });
      await tx.auditLog.create({ data: { tenantId: a.tenantId, userNome: "Sistema", tabelaAfetada: "AVALIACAO_FORNECEDOR", registroId: a.id, acao: "EXCLUSAO_PRAZO_GUARDA", dadosNovos: conteudo } });
    });
  }
  return vencidas.length;
}
