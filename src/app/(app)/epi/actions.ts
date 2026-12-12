"use server";

import { revalidatePath } from "next/cache";
import { exigirCtx } from "@/lib/auth";
import { ErroNegocio, executar } from "@/lib/erros";
import { conferirAssinante } from "@/lib/servicos/fornecedor";
import { anexarFichaAssinada, corrigirFichaEpi, excluirColaborador, registrarFichaEpi, salvarColaborador, type ColaboradorInput } from "@/lib/servicos/epi";

function revalidar() {
  revalidatePath("/epi");
  revalidatePath("/colaboradores");
  revalidatePath("/conferencia");
  revalidatePath("/lancamentos");
}

export async function acaoSalvarColaborador(id: string | null, dados: ColaboradorInput) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("operacao:registrar");
    const c = await salvarColaborador(ctx, dados, id);
    return { id: c.id };
  }, id ? "Colaborador atualizado." : "Colaborador cadastrado.");
  if (r.ok) revalidar();
  return r;
}

export async function acaoExcluirColaborador(id: string, motivo: string) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("operacao:registrar");
    await excluirColaborador(ctx, id, motivo);
    return { id };
  }, "Colaborador excluído do cadastro.");
  if (r.ok) revalidar();
  return r;
}

async function monitorDoForm(form: FormData) {
  const ctx = await exigirCtx("operacao:registrar");
  const monitor = await conferirAssinante(ctx, { papel: "MONITORADO", userId: String(form.get("monitorUserId") ?? "") || ctx.userId, senha: String(form.get("senha") ?? "") });
  let dados: Record<string, unknown>;
  try {
    dados = JSON.parse(String(form.get("dados") ?? "{}"));
  } catch {
    throw new ErroNegocio("Dados da ficha inválidos.");
  }
  return { ctx, monitor, dados };
}

/** Registra a ficha: assina o Monitorado por (a pessoa escolhida digita a própria senha). */
export async function acaoRegistrarFichaEpi(form: FormData) {
  const r = await executar(async () => {
    const { ctx, monitor, dados } = await monitorDoForm(form);
    const f = await registrarFichaEpi(ctx, { colaboradorId: String(dados.colaboradorId ?? ""), data: dados.data as string, itens: dados.itens, observacoes: dados.observacoes as string }, monitor);
    return { id: f.id };
  }, "Ficha registrada. Imprima para o colaborador assinar e anexe a ficha assinada.");
  if (r.ok) revalidar();
  return r;
}

export async function acaoCorrigirFichaEpi(form: FormData) {
  const r = await executar(async () => {
    const { ctx, monitor, dados } = await monitorDoForm(form);
    const f = await corrigirFichaEpi(ctx, String(dados.id ?? ""), { data: dados.data as string, itens: dados.itens, observacoes: dados.observacoes as string, motivo: String(dados.motivo ?? "") }, monitor);
    return { id: f.id, semAnexo: !f.anexoUrl };
  }, "Ficha alterada.");
  if (r.ok) revalidar();
  return r;
}

/** Arquiva a ficha: anexa a cópia assinada pelo colaborador. */
export async function acaoAnexarFichaEpi(form: FormData) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("operacao:registrar");
    const arquivo = form.get("arquivo");
    if (!(arquivo instanceof File) || !arquivo.size) throw new ErroNegocio("Escolha o arquivo da ficha assinada (PDF ou foto).");
    const f = await anexarFichaAssinada(ctx, String(form.get("id") ?? ""), { conteudo: Buffer.from(await arquivo.arrayBuffer()), mimeType: arquivo.type, nome: arquivo.name });
    return { id: f.id };
  }, "Ficha assinada anexada e arquivada.");
  if (r.ok) revalidar();
  return r;
}
