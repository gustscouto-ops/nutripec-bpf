import { prisma } from "../db";
import { registrarAuditoria } from "../audit";
import { ErroNegocio } from "../erros";
import { pode } from "../permissions";
import type { Ctx } from "../auth";
import { CATALOGO_POPS, RQ41_AGUA_TRATADA, type RqCatalogo } from "../rq/catalogo";
import { modeloEfetivo } from "./rq";
import { normalizarCampos, salvarModelo } from "./modelos";
import { jsonCanonico } from "../hash";
import type { CampoRq } from "../rq/campos";

/**
 * POP 04 — tipo de abastecimento de água da fábrica. Define quais RQs do POP 04 ficam ativos e o conteúdo do RQ 4.1:
 * - PROPRIA: captação própria (poço, mina…): RQ 4.1 cloro e pH semanal, RQ 4.2 análise anual com laudo, RQ 4.3 reservatório.
 * - TRATADA: só água tratada da concessionária, sem reservatório: só o RQ 4.1 mensal (avaliação + foto da conta de água).
 * - TRATADA_RESERVATORIO: água tratada com reservatório: RQ 4.1 mensal, RQ 4.2 análise com laudo e RQ 4.3 reservatório.
 * A troca vira uma revisão dos formulários da empresa (o histórico fica guardado; registros assinados não mudam).
 */
export const TIPOS_ABASTECIMENTO = {
  PROPRIA: {
    rotulo: "Captação própria (poço, mina, rio)",
    descricao: "RQ 4.1 cloro e pH (semanal), RQ 4.2 análise laboratorial (anual, com laudo) e RQ 4.3 higienização do reservatório.",
  },
  TRATADA: {
    rotulo: "Só água tratada, sem reservatório",
    descricao: "Somente o RQ 4.1 mensal: avaliação da água e ocorrências no abastecimento, com a foto da conta de água.",
  },
  TRATADA_RESERVATORIO: {
    rotulo: "Só água tratada, com reservatório",
    descricao: "RQ 4.1 mensal (avaliação + conta de água), RQ 4.2 análise laboratorial (anual, com laudo) e RQ 4.3 higienização do reservatório.",
  },
} as const;
export type TipoAbastecimento = keyof typeof TIPOS_ABASTECIMENTO;
export const ehTipoAbastecimento = (t: string): t is TipoAbastecimento => t in TIPOS_ABASTECIMENTO;

const RQS_POP4 = ["RQ 4.1", "RQ 4.2", "RQ 4.3"] as const;
const doCatalogo = (codigo: string) => CATALOGO_POPS.flatMap((p) => p.rqs).find((r) => r.codigoRq === codigo)!;

/** Conteúdo desejado de cada RQ do POP 04 para o tipo de abastecimento. */
export function rqsDoAbastecimento(tipo: TipoAbastecimento): Record<(typeof RQS_POP4)[number], { def: RqCatalogo; ativo: boolean }> {
  const tratada = tipo !== "PROPRIA";
  return {
    "RQ 4.1": { def: tratada ? { codigoRq: "RQ 4.1", ...RQ41_AGUA_TRATADA } : doCatalogo("RQ 4.1"), ativo: true },
    "RQ 4.2": { def: doCatalogo("RQ 4.2"), ativo: tipo !== "TRATADA" },
    "RQ 4.3": { def: doCatalogo("RQ 4.3"), ativo: tipo !== "TRATADA" },
  };
}

export async function abastecimentoDaEmpresa(tenantId: string): Promise<TipoAbastecimento> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { abastecimentoAgua: true } });
  return t && ehTipoAbastecimento(t.abastecimentoAgua) ? t.abastecimentoAgua : "PROPRIA";
}

/** O RT escolhe o tipo de abastecimento no POP 04; os formulários da empresa são ajustados (nova revisão quando mudam). */
export async function definirAbastecimento(ctx: Ctx, tipo: string) {
  if (!pode(ctx, "formulario:customizar")) throw new ErroNegocio("Somente o RT escolhe o tipo de abastecimento de água.");
  if (!ehTipoAbastecimento(tipo)) throw new ErroNegocio("Tipo de abastecimento inválido.");
  const anterior = await abastecimentoDaEmpresa(ctx.tenantId);
  const desejado = rqsDoAbastecimento(tipo);
  const motivo = `Tipo de abastecimento de água: ${TIPOS_ABASTECIMENTO[tipo].rotulo}`;
  for (const codigo of RQS_POP4) {
    const atual = await modeloEfetivo(ctx.tenantId, codigo);
    if (!atual) continue;
    const { def, ativo } = desejado[codigo];
    // conteúdo da fábrica já igual ao desejado: não gera revisão
    const igual =
      atual.ativo === ativo && atual.titulo === def.titulo && atual.frequencia === def.frequencia && jsonCanonico(normalizarCampos(atual.campos as unknown as CampoRq[])) === jsonCanonico(normalizarCampos(def.campos));
    if (igual) continue;
    await salvarModelo(ctx, atual.id, {
      titulo: def.titulo,
      frequencia: def.frequencia,
      ativo,
      campos: def.campos,
      orientacoes: def.orientacoes ?? null,
      registrosPorFolha: atual.registrosPorFolha,
      motivo,
    });
  }
  await prisma.tenant.update({ where: { id: ctx.tenantId }, data: { abastecimentoAgua: tipo } });
  await registrarAuditoria(prisma, ctx, { tabela: "tenant", registroId: ctx.tenantId, acao: "ALTERACAO", antes: { abastecimentoAgua: anterior }, depois: { abastecimentoAgua: tipo } });
  return tipo;
}
