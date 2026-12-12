import { exigirCtx } from "@/lib/auth";
import { lerArquivo } from "@/lib/storage";
import { documentoAtual, podeAbrirListaPresenca } from "@/lib/servicos/treinamento";

/** Arquivo anexado ao registro: lista de presença assinada (RQ 3.3) ou laudo (RQ 4.2). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  if (!(await podeAbrirListaPresenca(ctx, id))) return new Response("Acesso restrito ao Administrador/RT da fábrica.", { status: 403 });
  const a = await documentoAtual(id);
  if (!a || a.tenantId !== ctx.tenantId) return new Response("Não encontrado", { status: 404 });
  const arquivo = await lerArquivo(a.url);
  return new Response(new Uint8Array(arquivo), { headers: { "Content-Type": a.mimeType, "Content-Disposition": `inline; filename="anexo-${a.tipo.toLowerCase()}-${id}"`, "Cache-Control": "private, no-store" } });
}
