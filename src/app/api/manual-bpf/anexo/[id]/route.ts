import { pode } from "@/lib/permissions";
import { exigirCtx } from "@/lib/auth";
import { pdfManualAnexo } from "@/lib/servicos/manual-anexo";
import { exigirFuncionalidade } from "@/lib/servicos/funcionalidades";

/** Manual de BPF anexado, para ver no próprio app ou imprimir: com a folha de assinaturas quando já assinado. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await exigirCtx();
  if (!pode(ctx, "manual:ver")) return new Response("Seu perfil não consulta o Manual de BPF.", { status: 403 });
  await exigirFuncionalidade(ctx, "manual-bpf");
  const r = await pdfManualAnexo(ctx.tenantId, (await params).id);
  if (!r) return new Response("Manual não encontrado", { status: 404 });
  const baixar = new URL(req.url).searchParams.get("baixar") === "1";
  const nome = encodeURIComponent(r.nome);
  return new Response(new Blob([r.pdf as BlobPart], { type: "application/pdf" }), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${baixar ? "attachment" : "inline"}; filename*=UTF-8''${nome}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
