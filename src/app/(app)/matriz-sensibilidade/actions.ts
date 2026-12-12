"use server";

import { revalidatePath } from "next/cache";
import { exigirCtx } from "@/lib/auth";
import { executar } from "@/lib/erros";
import { salvarMatriz, salvarTipoFlushing } from "@/lib/servicos/matriz";

function revalidar() {
  revalidatePath("/matriz-sensibilidade");
  revalidatePath("/ordem-do-dia");
  revalidatePath("/produtos");
}

export async function acaoSalvarMatriz(itens: { produtoId: string; grupo: number; tipoFlushingId?: string | null }[], motivo: string) {
  const r = await executar(async () => {
    const ctx = await exigirCtx();
    const rev = await salvarMatriz(ctx, itens, motivo);
    return { revisao: rev.revisao };
  }, "PL 01 salvo: nova revisão da matriz de sensibilidade.");
  if (r.ok) revalidar();
  return r;
}

export async function acaoSalvarTipoFlushing(input: { id?: string | null; nome: string; codigo: string; ativo?: boolean }) {
  const r = await executar(async () => {
    const ctx = await exigirCtx();
    return { id: (await salvarTipoFlushing(ctx, input)).id };
  }, "Tipo de flushing salvo.");
  if (r.ok) revalidar();
  return r;
}
