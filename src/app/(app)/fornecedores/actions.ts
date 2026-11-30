"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { StatusQualificacao } from "@prisma/client";
import { exigirCtx, validarAssinatura } from "@/lib/auth";
import { pode } from "@/lib/permissions";
import { executar } from "@/lib/erros";
import { excluirFicha, salvarFicha, type LinhaProduto, type PedidoAssinatura } from "@/lib/servicos/fornecedor";

const texto = (f: FormData, k: string) => String(f.get(k) ?? "");

/** Salva a ficha REGISTRO 3 e grava as assinaturas cuja senha foi digitada. */
export async function acaoSalvarFicha(id: string | null, _: unknown, form: FormData) {
  const gerarPdf = form.get("intencao") === "pdf";
  const resultado = await executar(async () => {
    const ctx = await exigirCtx();
    let produtos: LinhaProduto[] = [];
    try {
      produtos = JSON.parse(texto(form, "produtos") || "[]");
    } catch {
      produtos = [];
    }
    const pedidos: PedidoAssinatura[] = [];
    if (texto(form, "monitorSenha")) pedidos.push({ papel: "MONITORADO", userId: texto(form, "monitorUserId"), senha: texto(form, "monitorSenha") });
    if (texto(form, "rtSenha")) pedidos.push({ papel: "VERIFICADO", userId: texto(form, "rtUserId"), senha: texto(form, "rtSenha") });
    const input = pode(ctx, "cadastros:editar")
      ? {
          razaoSocial: texto(form, "razaoSocial"),
          cnpj: texto(form, "cnpj"),
          endereco: texto(form, "endereco"),
          numero: texto(form, "numero"),
          cidadeUf: texto(form, "cidadeUf"),
          cep: texto(form, "cep"),
          email: texto(form, "email"),
          telefone: texto(form, "telefone"),
          produtos,
          situacao: (texto(form, "situacao") || "EM_AVALIACAO") as StatusQualificacao,
          observacoes: texto(form, "observacoes"),
        }
      : null;
    const f = await salvarFicha(ctx, id, input, pedidos);
    return f.id;
  });
  if (!resultado.ok) return resultado;
  revalidatePath("/fornecedores");
  revalidatePath("/recebimento/novo");
  redirect(`/fornecedores?salvo=${resultado.dados}${gerarPdf ? "&pdf=1" : ""}`);
}

export async function acaoExcluirFicha(id: string, senha: string, motivo: string) {
  const r = await executar(async () => {
    const ctx = await exigirCtx();
    await validarAssinatura(ctx, senha);
    await excluirFicha(ctx, id, motivo);
    return true;
  });
  if (r.ok) {
    revalidatePath("/fornecedores");
    revalidatePath("/recebimento/novo");
  }
  return r;
}
