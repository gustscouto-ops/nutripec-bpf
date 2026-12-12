import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { lerArquivo } from "@/lib/storage";

/** Cópia da ficha assinada pelo colaborador (arquivo anexado). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  const f = await prisma.fichaEpi.findFirst({ where: { id, tenantId: ctx.tenantId } });
  if (!f?.anexoUrl) return new Response("Não encontrado", { status: 404 });
  if (!pode(ctx, "controles:ver")) {
    const conferida = await prisma.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo: "FICHA_EPI", registroId: id } }, select: { id: true } });
    if (!pode(ctx, "operacao:registrar") || conferida || f.excluidoEm) return new Response("Acesso restrito ao Administrador/RT da fábrica.", { status: 403 });
  }
  const arquivo = await lerArquivo(f.anexoUrl);
  return new Response(new Uint8Array(arquivo), { headers: { "Content-Type": f.anexoMime ?? "application/octet-stream", "Content-Disposition": `inline; filename="RQ-3.2-assinada-${f.numero}"`, "Cache-Control": "private, no-store" } });
}
