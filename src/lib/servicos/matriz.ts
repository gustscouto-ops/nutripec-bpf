import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { registrarAuditoria } from "../audit";
import { ErroNegocio } from "../erros";
import type { Ctx } from "../auth";

/**
 * PL 01 / POP 05 — Matriz de Sensibilidade (documento informativo da fábrica).
 * Produtos no sentido fixo da ordem de produção, divididos em grupos; voltar de um grupo maior para um menor
 * exige limpeza prévia (flushing). Só o Responsável Técnico altera; cada alteração gera uma revisão.
 */

export const GRUPOS_MATRIZ = [
  { grupo: 1, cor: "#00B0F0", descricao: "Produtos fabricados sem aditivos antimicrobianos ou anticoccidianos e sem ureia" },
  { grupo: 2, cor: "#FFFF00", descricao: "Produtos fabricados com aditivos antimicrobianos ou anticoccidianos e sem ureia" },
  { grupo: 3, cor: "#FF6600", descricao: "Produtos fabricados com aditivos antimicrobianos ou anticoccidianos e com ureia" },
] as const;

/** Tipos de flushing que toda fábrica recebe (o RT pode incluir outros). */
export const TIPOS_FLUSHING_PADRAO = [
  { nome: "Flushing Bovinos", codigo: "FLBO" },
  { nome: "Flushing Frangos", codigo: "FLFR" },
  { nome: "Flushing Bezerros", codigo: "FLBZ" },
];

export const podeEditarMatriz = (ctx: Pick<Ctx, "perfil">) => ctx.perfil === "RT";

function exigirRt(ctx: Ctx) {
  if (!podeEditarMatriz(ctx)) throw new ErroNegocio("Somente o Responsável Técnico altera o PL 01 e os tipos de flushing.");
}

export async function tiposFlushing(tenantId: string) {
  const existentes = await prisma.tipoFlushing.findMany({ where: { tenantId }, orderBy: { nome: "asc" } });
  if (existentes.length) return existentes;
  await prisma.tipoFlushing.createMany({ data: TIPOS_FLUSHING_PADRAO.map((t) => ({ ...t, tenantId })), skipDuplicates: true });
  return prisma.tipoFlushing.findMany({ where: { tenantId }, orderBy: { nome: "asc" } });
}

export async function salvarTipoFlushing(ctx: Ctx, input: { id?: string | null; nome: string; codigo: string; ativo?: boolean }) {
  exigirRt(ctx);
  const nome = input.nome?.trim().replace(/\s+/g, " ");
  const codigo = input.codigo?.trim().toUpperCase();
  if (!nome) throw new ErroNegocio("Informe o nome do flushing (ex.: Flushing Bovinos).");
  if (!/^[A-Z]{2,6}$/.test(codigo ?? "")) throw new ErroNegocio("O código do flushing tem de 2 a 6 letras (ex.: FLBO).");
  await tiposFlushing(ctx.tenantId);
  const repetido = await prisma.tipoFlushing.findFirst({ where: { tenantId: ctx.tenantId, codigo, ...(input.id ? { id: { not: input.id } } : {}) } });
  if (repetido) throw new ErroNegocio(`O código ${codigo} já é do ${repetido.nome}.`);
  const t = input.id
    ? await prisma.tipoFlushing.update({ where: { id: (await prisma.tipoFlushing.findFirstOrThrow({ where: { id: input.id, tenantId: ctx.tenantId } })).id }, data: { nome, codigo, ativo: input.ativo ?? true } })
    : await prisma.tipoFlushing.create({ data: { tenantId: ctx.tenantId, nome, codigo } });
  await registrarAuditoria(prisma, ctx, { tabela: "tipoFlushing", registroId: t.id, acao: input.id ? "ALTERACAO" : "CRIACAO", depois: t });
  return t;
}

export type ItemMatriz = { produtoId: string; codigo: string; nome: string; grupo: number; ordem: number; tipoFlushingId: string | null; flushing: string | null };

/** Produtos da matriz no sentido fixo (grupo, posição). */
export async function matrizDaEmpresa(tenantId: string) {
  const [produtos, revisao, tipos] = await Promise.all([
    prisma.produto.findMany({
      where: { tenantId, ativo: true, grupoSensibilidade: { not: null } },
      include: { tipoFlushing: true },
      orderBy: [{ grupoSensibilidade: "asc" }, { ordemMatriz: { sort: "asc", nulls: "last" } }, { nome: "asc" }],
    }),
    prisma.plMatrizRevisao.findFirst({ where: { tenantId }, orderBy: { revisao: "desc" } }),
    tiposFlushing(tenantId),
  ]);
  const itens: ItemMatriz[] = produtos.map((p, i) => ({
    produtoId: p.id,
    codigo: p.codigo,
    nome: p.nome,
    grupo: p.grupoSensibilidade!,
    ordem: i + 1,
    tipoFlushingId: p.tipoFlushingId,
    flushing: p.tipoFlushing ? `${p.tipoFlushing.nome} (${p.tipoFlushing.codigo})` : null,
  }));
  return { itens, revisao, tipos };
}

/** Célula da matriz: vermelho = o produto da linha (produzido antes) deixa resíduo para o da coluna → limpeza prévia. */
export const celulaVermelha = (grupoLinha: number, grupoColuna: number) => grupoLinha > grupoColuna;

/**
 * O RT salva a matriz: produtos na ordem desejada, com grupo e flushing. Produtos fora da lista saem da matriz.
 * A ordem final segue os grupos (1 → 3), mantendo a ordem informada dentro de cada grupo.
 */
export async function salvarMatriz(ctx: Ctx, entrada: { produtoId: string; grupo: number; tipoFlushingId?: string | null }[], motivo?: string | null) {
  exigirRt(ctx);
  if (!entrada.length) throw new ErroNegocio("Inclua pelo menos um produto na matriz.");
  const ids = entrada.map((e) => e.produtoId);
  if (new Set(ids).size !== ids.length) throw new ErroNegocio("Produto repetido na matriz.");
  for (const e of entrada) if (![1, 2, 3].includes(Number(e.grupo))) throw new ErroNegocio("O grupo deve ser 1, 2 ou 3.");
  const [produtos, tipos] = await Promise.all([
    prisma.produto.findMany({ where: { tenantId: ctx.tenantId, id: { in: ids } } }),
    tiposFlushing(ctx.tenantId),
  ]);
  if (produtos.length !== ids.length) throw new ErroNegocio("Produto não encontrado.");
  const tiposIds = new Set(tipos.map((t) => t.id));
  for (const e of entrada) if (e.tipoFlushingId && !tiposIds.has(e.tipoFlushingId)) throw new ErroNegocio("Tipo de flushing não encontrado.");
  const ordenados = entrada.map((e, i) => ({ ...e, grupo: Number(e.grupo), i })).sort((a, b) => a.grupo - b.grupo || a.i - b.i);
  const nomes = new Map(produtos.map((p) => [p.id, p]));

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.tenantId}|PL_MATRIZ`}))`;
    await tx.produto.updateMany({ where: { tenantId: ctx.tenantId, grupoSensibilidade: { not: null }, id: { notIn: ids } }, data: { grupoSensibilidade: null, ordemMatriz: null, tipoFlushingId: null } });
    for (const [i, e] of ordenados.entries()) {
      await tx.produto.update({ where: { id: e.produtoId }, data: { grupoSensibilidade: e.grupo, ordemMatriz: i + 1, tipoFlushingId: e.tipoFlushingId || null } });
    }
    const ultima = await tx.plMatrizRevisao.aggregate({ where: { tenantId: ctx.tenantId }, _max: { revisao: true } });
    const conteudo = ordenados.map((e, i) => ({
      ordem: i + 1,
      produtoId: e.produtoId,
      codigo: nomes.get(e.produtoId)!.codigo,
      nome: nomes.get(e.produtoId)!.nome,
      grupo: e.grupo,
      flushing: tipos.find((t) => t.id === e.tipoFlushingId)?.codigo ?? null,
    }));
    const rev = await tx.plMatrizRevisao.create({
      data: { tenantId: ctx.tenantId, revisao: (ultima._max.revisao ?? 0) + 1, conteudo: conteudo as unknown as Prisma.InputJsonValue, motivo: motivo?.trim() || null, userId: ctx.userId, userNome: ctx.nome },
    });
    await registrarAuditoria(tx, ctx, { tabela: "plMatrizRevisao", registroId: rev.id, acao: "CRIACAO", depois: rev });
    return rev;
  });
}
