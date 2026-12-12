import { pode } from "@/lib/permissions";
import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { lerArquivo } from "@/lib/storage";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  const foto = await prisma.rqExecucaoFoto.findFirst({ where: { id, execucao: { tenantId: ctx.tenantId } }, include: { execucao: { select: { excluidoEm: true, verificacao: { select: { id: true } } } } } });
  if (!foto) return new Response("Não encontrado", { status: 404 });
  // quem lança vê as fotos só do registro que ainda pode alterar (tela "Alterar registro")
  const alteravel = pode(ctx, "operacao:registrar") && !foto.execucao.verificacao && !foto.execucao.excluidoEm && !foto.removidaEm;
  if (!pode(ctx, "controles:ver") && !alteravel) return new Response("Acesso restrito ao Administrador/RT da fábrica.", { status: 403 });
  const arquivo = await lerArquivo(foto.fotoUrl);
  return new Response(new Uint8Array(arquivo), { headers: { "Content-Type": foto.mimeType, "Cache-Control": "private, max-age=86400" } });
}
