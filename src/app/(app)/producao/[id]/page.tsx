import { notFound } from "next/navigation";
import { SoAdminRt } from "@/components/so-admin-rt";
import { pode } from "@/lib/permissions";
import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Alerta, Cabecalho, BotaoLink } from "@/components/ui";
import { EtiquetasLote } from "@/components/etiquetas-lote";
import { BotaoImprimir } from "@/components/imprimir";
import { RastreioProduto } from "@/components/rastreio-produto";
import { AvisoExcluido, BlocoControle } from "@/components/bloco-controle";
import { exclusaoDe, situacaoControle, verificacaoDe } from "@/lib/servicos/controles";

export const metadata = { title: "Produção (POP 09)" };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ novo?: string }> }) {
  const { id } = await params;
  const { novo } = await searchParams;
  const ctx = await exigirCtx();
  if (!pode(ctx, "controles:ver")) return <SoAdminRt titulo="Produção" novo={!!novo} lancar={{ href: "/producao/nova", rotulo: "+ Lançar produção" }} />;
  const ordem = await prisma.producaoOrdem.findFirst({ where: { id, tenantId: ctx.tenantId }, select: { id: true, operadorUserId: true, excluidoEm: true } });
  if (!ordem) notFound();
  const [verificacao, exclusao, situacao] = await Promise.all([verificacaoDe("PRODUCAO", id), exclusaoDe("PRODUCAO", id), situacaoControle(prisma, ctx.tenantId, "PRODUCAO", id)]);
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Cabecalho
        titulo="Produção · Autorização para produção (Registro 01 · POP 09)"
        acoes={
          <>
            {!ordem.excluidoEm && <BotaoLink href={`/expedicao?lote=${id}`}>Registrar expedição</BotaoLink>}
            <EtiquetasLote ordemId={id} tenantId={ctx.tenantId} />
            <BotaoImprimir />
          </>
        }
      />
      <AvisoExcluido exclusao={exclusao} />
      {novo && <Alerta tipo="sucesso">Produção assinada. Lotes de matéria-prima e a Ordem do Dia ficaram vinculados para a rastreabilidade.</Alerta>}
      <RastreioProduto tenantId={ctx.tenantId} ordemId={id} />
      <BlocoControle
        ctx={ctx}
        tipo="PRODUCAO"
        id={id}
        autorId={ordem.operadorUserId}
        verificacao={verificacao}
        excluido={!!ordem.excluidoEm}
        bloqueioExclusao={situacao.bloqueio}
        voltarPara="/producao"
      />
    </div>
  );
}
