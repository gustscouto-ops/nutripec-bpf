import { exigirCtx } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { pdfFichaEpi } from "@/lib/pdf/ficha-epi";

/** Ficha de EPI e Uniformes (RQ 3.2) para impressão e assinatura do colaborador. Admin/RT, ou quem lança (antes da conferência). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  if (!pode(ctx, "controles:ver")) {
    const conferida = await prisma.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo: "FICHA_EPI", registroId: id } }, select: { id: true } });
    const f = await prisma.fichaEpi.findFirst({ where: { id, tenantId: ctx.tenantId, excluidoEm: null }, select: { id: true } });
    if (!pode(ctx, "operacao:registrar") || !f || conferida) return new Response("Acesso restrito ao Administrador/RT da fábrica.", { status: 403 });
  }
  const pdf = await pdfFichaEpi(ctx.tenantId, id);
  if (!pdf) return new Response("Não encontrado", { status: 404 });
  await registrarAuditoria(prisma, ctx, { tabela: "fichaEpi", registroId: id, acao: "EMISSAO_PDF" });
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="RQ-3.2-ficha-epi-${id}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
