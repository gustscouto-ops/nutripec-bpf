"use server";

import { revalidatePath } from "next/cache";
import { exigirCtx, validarAssinatura } from "@/lib/auth";
import { executar } from "@/lib/erros";
import { exigirFuncionalidade } from "@/lib/servicos/funcionalidades";
import { anexarManual, assinarManualAnexo, excluirManualAnexo, type PapelManual } from "@/lib/servicos/manual-anexo";

export async function acaoAnexarManual(_: unknown, form: FormData) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("empresa:configurar");
    await exigirFuncionalidade(ctx, "manual-bpf");
    const arquivo = form.get("arquivo");
    if (!(arquivo instanceof File) || !arquivo.size) throw new Error("Escolha o arquivo PDF do manual.");
    const a = await anexarManual(ctx, { titulo: String(form.get("titulo") ?? ""), nomeArquivo: arquivo.name, conteudo: Buffer.from(await arquivo.arrayBuffer()) });
    return { id: a.id };
  }, "Manual anexado. Agora o RT e o Proprietário podem assinar.");
  if (r.ok) revalidatePath("/manual-bpf");
  return r;
}

export async function acaoAssinarManual(anexoId: string, papel: PapelManual, senha: string) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("manual:ver");
    await validarAssinatura(ctx, senha);
    await assinarManualAnexo(ctx, anexoId, papel);
  }, "Manual assinado.");
  if (r.ok) {
    revalidatePath("/manual-bpf");
    revalidatePath(`/manual-bpf/anexo/${anexoId}`);
  }
  return r;
}

export async function acaoExcluirManual(anexoId: string, senha: string, motivo: string) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("manual:ver");
    await validarAssinatura(ctx, senha);
    await excluirManualAnexo(ctx, anexoId, motivo);
  }, "Manual excluído. O motivo ficou registrado.");
  if (r.ok) revalidatePath("/manual-bpf", "layout");
  return r;
}
