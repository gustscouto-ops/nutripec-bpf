import { exigirCtx } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { pdfAvaliacaoFornecedor } from "@/lib/pdf/avaliacao-fornecedor";

/** PDF da avaliação anual do fornecedor (RQ 1.3). Admin/RT, ou quem lançou ou assinou o Monitorado por. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  if (!pode(ctx, "controles:ver")) {
    const proprio = await prisma.avaliacaoFornecedor.findFirst({ where: { id, tenantId: ctx.tenantId, excluidoEm: null, OR: [{ userId: ctx.userId }, { sessaoUserId: ctx.userId }] }, select: { id: true } });
    if (!proprio) return new Response("Acesso restrito ao Administrador/RT da fábrica.", { status: 403 });
  }
  const pdf = await pdfAvaliacaoFornecedor(ctx.tenantId, id);
  if (!pdf) return new Response("Não encontrado", { status: 404 });
  await registrarAuditoria(prisma, ctx, { tabela: "avaliacaoFornecedor", registroId: id, acao: "EMISSAO_PDF" });
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="RQ-03-avaliacao-${id}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
