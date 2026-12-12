import { exigirCtx } from "@/lib/auth";
import { pdfMatriz } from "@/lib/pdf/matriz";

/** PL 01 / POP 05 — Matriz de Sensibilidade (informativo: todos da fábrica podem consultar). */
export async function GET() {
  const ctx = await exigirCtx();
  const pdf = await pdfMatriz(ctx.tenantId);
  return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="PL-01-POP-05-matriz-de-sensibilidade.pdf"', "Cache-Control": "private, no-store" } });
}
