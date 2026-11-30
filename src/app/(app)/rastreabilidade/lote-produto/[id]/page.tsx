import { SoAdminRt } from "@/components/so-admin-rt";
import Link from "next/link";
import { exigirCtx } from "@/lib/auth";
import { pode } from "@/lib/permissions";
import { Cabecalho } from "@/components/ui";
import { BotaoImprimir } from "@/components/imprimir";
import { RastreioProduto } from "@/components/rastreio-produto";

export const metadata = { title: "Rastreabilidade do produto" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  if (!pode(ctx, "controles:ver")) return <SoAdminRt titulo="Rastreabilidade" />;
  return (
    <div className="mx-auto max-w-6xl">
      <Cabecalho titulo="Rastreabilidade para trás" subtitulo={`${ctx.tenantNome} · do produto acabado ao fornecedor`} acoes={
          <>
            <BotaoImprimir />
            {pode(ctx, "recall:registrar") && (
              <Link href={`/recall/novo?op=${id}&inicio=${Date.now()}`} className="btn-primario">
                Simular recall deste lote
              </Link>
            )}
          </>
        } />
      <RastreioProduto tenantId={ctx.tenantId} ordemId={id} />
    </div>
  );
}
