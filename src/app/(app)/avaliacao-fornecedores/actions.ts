"use server";

import { revalidatePath } from "next/cache";
import { exigirCtx } from "@/lib/auth";
import { ErroNegocio, executar } from "@/lib/erros";
import { conferirAssinante } from "@/lib/servicos/fornecedor";
import { registrarAvaliacao, type IdCriterio, type Nota, type RegistroMapa } from "@/lib/servicos/avaliacao-fornecedor";

/** Registra a avaliação anual do fornecedor: assina o Monitorado por (a pessoa escolhida digita a própria senha). */
export async function acaoRegistrarAvaliacao(form: FormData) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("operacao:registrar");
    const monitor = await conferirAssinante(ctx, {
      papel: "MONITORADO",
      userId: String(form.get("monitorUserId") ?? "") || ctx.userId,
      senha: String(form.get("senha") ?? ""),
    });
    let criterios: Record<IdCriterio, Nota>;
    try {
      criterios = JSON.parse(String(form.get("criterios") ?? "{}"));
    } catch {
      throw new ErroNegocio("Notas da avaliação inválidas.");
    }
    const a = await registrarAvaliacao(
      ctx,
      {
        fornecedorId: String(form.get("fornecedorId") ?? ""),
        ano: Number(form.get("ano")),
        observacoes: String(form.get("observacoes") ?? ""),
        registroMapa: String(form.get("registroMapa") ?? "") as RegistroMapa,
        criterios,
        reprovar: form.get("reprovar") === "1",
      },
      monitor,
    );
    return { id: a.id, resultado: a.resultado };
  });
  if (r.ok) {
    revalidatePath("/avaliacao-fornecedores");
    revalidatePath("/fornecedores");
    revalidatePath("/conferencia");
  }
  return r;
}
