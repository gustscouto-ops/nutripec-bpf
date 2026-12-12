import { exigirCtx } from "@/lib/auth";
import { lerArquivo } from "@/lib/storage";
import { listaPresencaAtual, podeAbrirListaPresenca } from "@/lib/servicos/treinamento";

/** Lista de presença assinada (arquivo anexado ao RQ 3.3). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  if (!(await podeAbrirListaPresenca(ctx, id))) return new Response("Acesso restrito ao Administrador/RT da fábrica.", { status: 403 });
  const a = await listaPresencaAtual(id);
  if (!a || a.tenantId !== ctx.tenantId) return new Response("Não encontrado", { status: 404 });
  const arquivo = await lerArquivo(a.url);
  return new Response(new Uint8Array(arquivo), { headers: { "Content-Type": a.mimeType, "Content-Disposition": `inline; filename="RQ-3.3-lista-assinada-${id}"`, "Cache-Control": "private, no-store" } });
}
