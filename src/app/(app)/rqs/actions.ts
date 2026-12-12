"use server";

import { revalidatePath } from "next/cache";
import { exigirCtx, validarAssinatura } from "@/lib/auth";
import { ErroNegocio, executar } from "@/lib/erros";
import { registrarExecucaoRq } from "@/lib/servicos/rq";
import { verificarRq } from "@/lib/servicos/verificacao";
import type { Respostas } from "@/lib/rq/campos";
import { conferirAssinante } from "@/lib/servicos/fornecedor";
import { anexarListaPresenca } from "@/lib/servicos/treinamento";
import { corrigirRq, liberarParaCorrecao, corrigirAvaliacao, type TipoCorrigivel } from "@/lib/servicos/correcao";

/** Monitorado por: a pessoa escolhida digita a própria senha (sem escolha, assina quem está logado). */
async function monitorDoForm(ctx: Awaited<ReturnType<typeof exigirCtx>>, form: FormData) {
  const userId = String(form.get("monitorUserId") ?? "") || ctx.userId;
  return conferirAssinante(ctx, { papel: "MONITORADO", userId, senha: String(form.get("senha") ?? "") });
}

export async function acaoRegistrarRq(form: FormData) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("operacao:registrar");
    const monitor = await monitorDoForm(ctx, form);
    let dados: { modeloId: string; referencia?: string | null; respostas: Respostas; observacoes?: string };
    try {
      dados = JSON.parse(String(form.get("dados")));
    } catch {
      throw new ErroNegocio("Dados do formulário inválidos.");
    }
    const arquivos = form.getAll("fotos").filter((f): f is File => f instanceof File && f.size > 0);
    const descricoes = form.getAll("descricoes").map(String);
    const fotos = await Promise.all(arquivos.map(async (f, i) => ({ conteudo: Buffer.from(await f.arrayBuffer()), mimeType: f.type, descricao: descricoes[i] })));
    const { execucao, ncs } = await registrarExecucaoRq(ctx, {
      modeloId: dados.modeloId,
      referencia: dados.referencia,
      respostas: dados.respostas,
      observacoes: dados.observacoes,
      fotos,
    }, { monitor });
    return { id: execucao.id, ncs: ncs.length };
  });
  if (r.ok) {
    revalidatePath("/tarefas");
    revalidatePath("/rqs");
  }
  return r;
}

export async function acaoVerificarRq(rqId: string, senha: string, parecer: string) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("rq:verificar");
    await validarAssinatura(ctx, senha);
    const v = await verificarRq(ctx, rqId, parecer);
    return { id: v.id };
  }, "Verificação assinada.");
  if (r.ok) {
    revalidatePath("/rqs");
    revalidatePath(`/rqs/${rqId}`);
    revalidatePath(`/recebimento/${rqId}`);
  }
  return r;
}

/** Alteração de um RQ (ou da Entrada de MP) pelo monitor, enquanto o verificador não assinou. */
export async function acaoCorrigirRq(form: FormData) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("operacao:registrar");
    const monitor = await monitorDoForm(ctx, form);
    let dados: { id: string; respostas: Respostas; observacoes?: string; motivo: string; carga?: { numeroNf?: string; placaVeiculo?: string; motorista?: string }; fotosRemover?: string[] };
    try {
      dados = JSON.parse(String(form.get("dados")));
    } catch {
      throw new ErroNegocio("Dados do formulário inválidos.");
    }
    const arquivos = form.getAll("fotos").filter((f): f is File => f instanceof File && f.size > 0);
    const descricoes = form.getAll("descricoes").map(String);
    const fotosNovas = await Promise.all(arquivos.map(async (f, i) => ({ conteudo: Buffer.from(await f.arrayBuffer()), mimeType: f.type, descricao: descricoes[i] })));
    const fotosRemover = Array.isArray(dados.fotosRemover) ? dados.fotosRemover.map(String) : [];
    const { execucao } = await corrigirRq(
      ctx,
      dados.id,
      { respostas: dados.respostas, observacoes: dados.observacoes, motivo: dados.motivo, carga: dados.carga, fotosNovas, fotosRemover },
      monitor,
    );
    return { id: execucao.id };
  }, "Registro alterado.");
  if (r.ok) {
    revalidatePath("/rqs");
    revalidatePath("/recebimento");
    revalidatePath("/lancamentos");
  }
  return r;
}

/** Alteração da avaliação anual do fornecedor (RQ 1.3). */
export async function acaoCorrigirAvaliacao(form: FormData) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("operacao:registrar");
    const monitor = await monitorDoForm(ctx, form);
    let criterios;
    try {
      criterios = JSON.parse(String(form.get("criterios") ?? "{}"));
    } catch {
      throw new ErroNegocio("Notas inválidas.");
    }
    const a = await corrigirAvaliacao(
      ctx,
      String(form.get("id")),
      { registroMapa: String(form.get("registroMapa")) as never, criterios, observacoes: String(form.get("observacoes") ?? ""), reprovar: form.get("reprovar") === "1", motivo: String(form.get("motivo") ?? "") },
      monitor,
    );
    return { id: a.id };
  }, "Avaliação alterada.");
  if (r.ok) {
    revalidatePath("/avaliacao-fornecedores");
    revalidatePath("/lancamentos");
  }
  return r;
}

/** O verificador (RT) libera o registro já assinado para o monitor corrigir. */
export async function acaoLiberarCorrecao(tipo: TipoCorrigivel, id: string, motivo: string, senha: string) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("rq:verificar");
    await validarAssinatura(ctx, senha);
    await liberarParaCorrecao(ctx, tipo, id, motivo);
    return { id };
  }, "Registro liberado para correção.");
  if (r.ok) {
    revalidatePath("/rqs");
    revalidatePath("/recebimento");
    revalidatePath("/avaliacao-fornecedores");
    revalidatePath("/epi");
    revalidatePath("/conferencia");
    revalidatePath("/lancamentos");
  }
  return r;
}

export async function acaoAnexarListaPresenca(form: FormData) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("operacao:registrar");
    const arquivo = form.get("arquivo");
    if (!(arquivo instanceof File) || !arquivo.size) throw new ErroNegocio("Escolha o arquivo da lista de presença assinada (PDF ou foto).");
    const a = await anexarListaPresenca(ctx, String(form.get("id") ?? ""), { conteudo: Buffer.from(await arquivo.arrayBuffer()), mimeType: arquivo.type, nome: arquivo.name });
    return { id: a.id };
  }, "Lista de presença anexada e arquivada.");
  if (r.ok) {
    revalidatePath("/rqs");
    revalidatePath("/lancamentos");
    revalidatePath("/conferencia");
  }
  return r;
}
