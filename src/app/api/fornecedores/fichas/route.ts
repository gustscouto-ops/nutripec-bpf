import { exigirCtx } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { pdfFichasFornecedor } from "@/lib/pdf/fornecedor";

/** Fichas de fornecedor (REGISTRO 3): ?id=… uma ficha; ?modelo=1 ficha em branco; sem nada, todas as fichas arquivadas. */
export async function GET(req: Request) {
  const ctx = await exigirCtx();
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  const modelo = url.searchParams.get("modelo") === "1";
  const pdf = await pdfFichasFornecedor(ctx.tenantId, modelo ? [] : id ? [id] : null);
  if (!pdf) return new Response("Não encontrado", { status: 404 });
  await registrarAuditoria(prisma, ctx, { tabela: "fornecedor", registroId: id ?? (modelo ? "modelo" : "todas"), acao: "EMISSAO_PDF" });
  const nome = modelo ? "REGISTRO-3-em-branco" : id ? "REGISTRO-3-fornecedor" : "REGISTRO-3-todas-as-fichas";
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${nome}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
