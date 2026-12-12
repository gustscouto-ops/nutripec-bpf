import { pode } from "@/lib/permissions";
import { exigirCtx } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { pdfRq } from "@/lib/pdf/rq";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  if (!pode(ctx, "controles:ver")) {
    // quem lançou (ou assinou o Monitorado por) pode abrir o PDF do próprio registro
    const proprio = await prisma.rqExecucao.findFirst({
      where: { id, tenantId: ctx.tenantId, excluidoEm: null, OR: [{ userIdAssinatura: ctx.userId }] },
      select: { id: true },
    });
    const lancou = proprio ?? (await prisma.auditLog.findFirst({ where: { tenantId: ctx.tenantId, tabelaAfetada: "rqExecucao", registroId: id, acao: "ASSINATURA", userId: ctx.userId }, select: { id: true } }));
    if (!lancou) return new Response("Acesso restrito ao Administrador/RT da fábrica.", { status: 403 });
  }
  const pdf = await pdfRq(ctx.tenantId, id);
  if (!pdf) return new Response("Não encontrado", { status: 404 });
  await registrarAuditoria(prisma, ctx, { tabela: "rqExecucao", registroId: id, acao: "EMISSAO_PDF" });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="RQ-${id}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
