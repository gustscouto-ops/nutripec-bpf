"use server";

import { revalidatePath } from "next/cache";
import { exigirCtx, validarAssinatura } from "@/lib/auth";
import { executar } from "@/lib/erros";
import { conferirControle, excluirControle, type TipoControle } from "@/lib/servicos/controles";

const TELAS = ["/", "/conferencia", "/rqs", "/recebimento", "/producao", "/ordem-do-dia", "/venda-direta", "/expedicao", "/rastreabilidade", "/materias-primas", "/tarefas", "/avaliacao-fornecedores", "/fornecedores"];

function revalidar() {
  for (const t of TELAS) revalidatePath(t, "layout");
}

/** Assinatura do verificador (RT) em qualquer controle lançado. */
export async function acaoConferirControle(tipo: TipoControle, id: string, senha: string, parecer: string) {
  const r = await executar(async () => {
    const ctx = await exigirCtx("rq:verificar");
    await validarAssinatura(ctx, senha);
    const v = await conferirControle(ctx, tipo, id, parecer);
    return { id: v.id };
  }, "Conferência assinada.");
  if (r.ok) revalidar();
  return r;
}

/** Exclusão de um controle com motivo e senha. Depois da assinatura do verificador, só o RT exclui. */
export async function acaoExcluirControle(tipo: TipoControle, id: string, senha: string, motivo: string) {
  const r = await executar(async () => {
    const ctx = await exigirCtx();
    await validarAssinatura(ctx, senha);
    const e = await excluirControle(ctx, tipo, id, motivo);
    return { id: e.id };
  }, "Controle excluído. O motivo ficou registrado na trilha de auditoria.");
  if (r.ok) revalidar();
  return r;
}
