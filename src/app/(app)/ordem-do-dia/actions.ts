"use server";

import { revalidatePath } from "next/cache";
import { exigirCtx } from "@/lib/auth";
import { conferirAssinante } from "@/lib/servicos/fornecedor";
import { executar } from "@/lib/erros";
import { criarOrdemDia, registrarFlushingReal, type OrdemDiaInput } from "@/lib/servicos/ordem-dia";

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

/** Quantidade de fubá realmente usada no flushing (registrada depois da limpeza, até o RT verificar). */
export async function acaoRegistrarFlushingReal(itemId: string, kg: number) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("operacao:registrar");
    await registrarFlushingReal(ctx, itemId, kg);
  }, "Quantidade de flushing utilizada registrada.");
  if (r.ok) revalidatePath("/ordem-do-dia");
  return r;
}
