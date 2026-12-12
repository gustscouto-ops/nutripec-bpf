import { exigirCtx } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { pdfOrdemDia } from "@/lib/pdf/ordem-dia";

/** RQ 5.1 — Ordem de Produção do Dia em PDF. Admin/RT, ou quem lança enquanto o RT não conferiu. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  if (!pode(ctx, "controles:ver")) {
    const o = await prisma.ordemDia.findFirst({ where: { id, tenantId: ctx.tenantId, excluidoEm: null }, select: { id: true } });
    const conferida = await prisma.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo: "ORDEM_DIA", registroId: id } }, select: { id: true } });
    if (!pode(ctx, "operacao:registrar") || !o || conferida) return new Response("Acesso restrito ao Administrador/RT da fábrica.", { status: 403 });
  }
  const pdf = await pdfOrdemDia(ctx.tenantId, id);
  if (!pdf) return new Response("Não encontrado", { status: 404 });
  await registrarAuditoria(prisma, ctx, { tabela: "ordemDia", registroId: id, acao: "EMISSAO_PDF" });
  return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="RQ-5.1-ordem-producao-${id}.pdf"`, "Cache-Control": "private, no-store" } });
}
