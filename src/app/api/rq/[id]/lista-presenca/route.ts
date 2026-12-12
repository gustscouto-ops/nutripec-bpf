import { exigirCtx } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { pdfListaPresenca } from "@/lib/pdf/lista-presenca";
import { podeAbrirListaPresenca } from "@/lib/servicos/treinamento";

/** Lista de presença do RQ 3.3 para imprimir e colher as assinaturas dos participantes. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  if (!(await podeAbrirListaPresenca(ctx, id))) return new Response("Acesso restrito ao Administrador/RT da fábrica.", { status: 403 });
  const pdf = await pdfListaPresenca(ctx.tenantId, id);
  if (!pdf) return new Response("Não encontrado", { status: 404 });
  await registrarAuditoria(prisma, ctx, { tabela: "rqExecucao", registroId: id, acao: "EMISSAO_PDF" });
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="RQ-3.3-lista-presenca-${id}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
