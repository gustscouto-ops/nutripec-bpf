import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import type { Ctx } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/audit";
import { ErroNegocio } from "@/lib/erros";
import { buscarFuncionalidade, estadoEfetivo, FUNCIONALIDADES } from "@/lib/funcionalidades";

async function escolhas(tenantId: string) {
  const linhas = await prisma.funcionalidadeEmpresa.findMany({ where: { tenantId } });
  return { linhas, mapa: new Map(linhas.map((l) => [l.chave, l.ativa])) };
}

export async function funcionalidadeAtiva(tenantId: string, chave: string) {
  return estadoEfetivo(chave, (await escolhas(tenantId)).mapa);
}

/** Chaves desligadas na fábrica (para esconder itens do menu). */
export async function funcionalidadesDesligadas(tenantId: string) {
  const { mapa } = await escolhas(tenantId);
  return new Set(FUNCIONALIDADES.filter((f) => !estadoEfetivo(f.chave, mapa)).map((f) => f.chave));
}

/** Tela, download ou ação de uma funcionalidade desligada: leva para o aviso de "não liberada". */
export async function exigirFuncionalidade(ctx: Pick<Ctx, "tenantId">, chave: string) {
  if (!(await funcionalidadeAtiva(ctx.tenantId, chave))) redirect(`/funcionalidade-desligada?f=${encodeURIComponent(chave)}`);
}

export async function painelFuncionalidades(tenantId: string) {
  const { linhas, mapa } = await escolhas(tenantId);
  return FUNCIONALIDADES.map((f) => {
    const escolha = linhas.find((l) => l.chave === f.chave);
    return { ...f, ativa: estadoEfetivo(f.chave, mapa), escolha: escolha ? { por: escolha.alteradoPorNome, em: escolha.updatedAt } : null };
  });
}

/** Liga ou desliga uma funcionalidade na fábrica (a ação já exige o Administrador). */
export async function alterarFuncionalidade(ctx: Ctx, chave: string, ativa: boolean) {
  if (!buscarFuncionalidade(chave)) throw new ErroNegocio("Funcionalidade desconhecida.");
  await prisma.$transaction(async (tx) => {
    const antes = await tx.funcionalidadeEmpresa.findUnique({ where: { tenantId_chave: { tenantId: ctx.tenantId, chave } } });
    const depois = await tx.funcionalidadeEmpresa.upsert({
      where: { tenantId_chave: { tenantId: ctx.tenantId, chave } },
      create: { tenantId: ctx.tenantId, chave, ativa, alteradoPorId: ctx.userId, alteradoPorNome: ctx.nome },
      update: { ativa, alteradoPorId: ctx.userId, alteradoPorNome: ctx.nome },
    });
    await registrarAuditoria(tx, ctx, {
      tabela: "funcionalidadeEmpresa",
      registroId: depois.id,
      acao: ativa ? "FUNCIONALIDADE_ATIVADA" : "FUNCIONALIDADE_DESATIVADA",
      antes: antes ?? undefined,
      depois,
    });
  });
}
