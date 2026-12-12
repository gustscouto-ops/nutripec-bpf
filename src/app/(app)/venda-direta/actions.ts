"use server";

import { revalidatePath } from "next/cache";
import { exigirCtx, validarAssinatura } from "@/lib/auth";
import { executar } from "@/lib/erros";
import { registrarVendaDireta, type VendaDiretaInput } from "@/lib/servicos/venda-direta";

export async function acaoRegistrarVendaDireta(input: VendaDiretaInput, senha: string) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("operacao:registrar");
    await validarAssinatura(ctx, senha);
    const v = await registrarVendaDireta(ctx, input);
    return { id: v.id };
  });
  if (r.ok) {
    revalidatePath("/venda-direta");
    revalidatePath("/recebimento");
    revalidatePath("/producao/nova");
  }
  return r;
}
