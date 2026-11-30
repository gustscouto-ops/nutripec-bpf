"use server";

import { revalidatePath } from "next/cache";
import { exigirCtx } from "@/lib/auth";
import { alterarFuncionalidade } from "@/lib/servicos/funcionalidades";

export async function definirFuncionalidade(chave: string, ativa: boolean) {
  const ctx = await exigirCtx("funcionalidades:liberar");
  await alterarFuncionalidade(ctx, chave, ativa);
  revalidatePath("/", "layout");
}
