"use server";

import { revalidatePath } from "next/cache";
import { exigirCtx } from "@/lib/auth";
import { conferirAssinante } from "@/lib/servicos/fornecedor";
import { executar } from "@/lib/erros";
import { criarOrdemDia, type OrdemDiaInput } from "@/lib/servicos/ordem-dia";

/** RQ 5.1: o Monitorado por escolhe quem assina e digita a senha dela; o RT confere depois. */
export async function acaoCriarOrdemDia(input: OrdemDiaInput, monitorUserId: string, senha: string) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("operacao:registrar");
    const monitor = await conferirAssinante(ctx, { papel: "MONITORADO", userId: monitorUserId || ctx.userId, senha });
    const o = await criarOrdemDia(ctx, input, new Date(), { monitor });
    return { id: o.id };
  }, "Ordem de produção do dia salva no arquivo.");
  if (r.ok) {
    revalidatePath("/ordem-do-dia");
    revalidatePath("/producao/nova");
  }
  return r;
}
