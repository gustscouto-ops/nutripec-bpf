"use server";

import { revalidatePath } from "next/cache";
import { exigirCtx, validarAssinatura } from "@/lib/auth";
import { executar } from "@/lib/erros";
import { aprovarFormula, definirGrupoSensibilidade, salvarProduto, type ProdutoInput } from "@/lib/servicos/formula";

export async function acaoSalvarProduto(id: string | null, input: ProdutoInput) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("cadastros:editar");
    const p = await salvarProduto(ctx, id, input);
    return p.id;
  });
  if (r.ok) revalidatePath("/produtos");
  return r;
}

export async function acaoAprovarFormula(produtoId: string, senha: string) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("formula:aprovar");
    await validarAssinatura(ctx, senha);
    await aprovarFormula(ctx, produtoId);
  }, "Fórmula aprovada e assinada.");
  if (r.ok) revalidatePath(`/produtos/${produtoId}`);
  return r;
}

export async function acaoDefinirGrupo(produtoId: string, grupo: number | null) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("cadastros:editar");
    await definirGrupoSensibilidade(ctx, produtoId, grupo);
  }, "Grupo atualizado.");
  if (r.ok) {
    revalidatePath("/produtos");
    revalidatePath("/ordem-do-dia/nova");
  }
  return r;
}
