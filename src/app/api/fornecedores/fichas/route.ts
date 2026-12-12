import { exigirCtx } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { pdfFichasFornecedor } from "@/lib/pdf/fornecedor";

/** Fichas de fornecedor (RQ 1.1): ?id=… uma ficha; sem nada, todas as fichas arquivadas. */
export async function GET(req: Request) {
  const ctx = await exigirCtx();
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  const pdf = await pdfFichasFornecedor(ctx.tenantId, id ? [id] : null);
  if (!pdf) return new Response("Não encontrado", { status: 404 });
  await registrarAuditoria(prisma, ctx, { tabela: "fornecedor", registroId: id ?? "todas", acao: "EMISSAO_PDF" });
  const nome = id ? "RQ-01-fornecedor" : "RQ-01-todas-as-fichas";
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${nome}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
