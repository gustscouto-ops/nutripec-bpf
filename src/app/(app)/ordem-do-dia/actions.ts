"use server";

import { revalidatePath } from "next/cache";
import { exigirCtx, validarAssinatura } from "@/lib/auth";
import { executar } from "@/lib/erros";
import { criarOrdemDia, type OrdemDiaInput } from "@/lib/servicos/ordem-dia";

export async function acaoCriarOrdemDia(input: OrdemDiaInput, senha: string) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("operacao:registrar");
    await validarAssinatura(ctx, senha);
    const o = await criarOrdemDia(ctx, input);
    return { id: o.id };
  });
  if (r.ok) {
    revalidatePath("/ordem-do-dia");
    revalidatePath("/producao/nova");
  }
  return r;
}
