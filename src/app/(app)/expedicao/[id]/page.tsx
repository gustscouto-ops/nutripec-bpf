import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { exclusaoDe, verificacaoDe } from "@/lib/servicos/controles";
import { SoAdminRt } from "@/components/so-admin-rt";
import { Cabecalho, Dl } from "@/components/ui";
import { BotaoImprimir } from "@/components/imprimir";
import { AvisoExcluido, BlocoControle } from "@/components/bloco-controle";
import { dataHora } from "@/lib/formato";

export const metadata = { title: "Expedição" };

export default async function ExpedicaoDetalhe({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  if (!pode(ctx, "controles:ver")) return <SoAdminRt titulo="Expedição" lancar={{ href: "/expedicao", rotulo: "+ Registrar expedição" }} />;
  const e = await prisma.expedicaoEnvio.findFirst({
    where: { id, tenantId: ctx.tenantId },
    include: { ordem: { select: { id: true, codigoLoteProduzido: true, produto: { select: { codigo: true, nome: true } } } } },
  });
  if (!e) notFound();
  const [verificacao, exclusao] = await Promise.all([verificacaoDe("EXPEDICAO", id), exclusaoDe("EXPEDICAO", id)]);
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Cabecalho titulo={`Expedição · NF ${e.numeroNf}`} subtitulo="POP 09 — Saída do produto acabado até o cliente" acoes={<BotaoImprimir />} />
      <AvisoExcluido exclusao={exclusao} />
      <section className="cartao space-y-3">
        <Dl
          itens={[
            ["Lote de produto", <Link key="l" href={`/rastreabilidade/lote-produto/${e.ordem.id}`} className="link font-mono">{e.ordem.codigoLoteProduzido}</Link>],
            ["Produto", `${e.ordem.produto.codigo} · ${e.ordem.produto.nome}`],
            ["Cliente", e.clienteNome],
            ["CPF/CNPJ", e.clienteDocumento ?? "—"],
            ["Cidade/UF", e.clienteCidadeUf ?? "—"],
            ["NF", e.numeroNf],
            ["Placa", e.placaVeiculo ?? "—"],
            ["Sacas", String(e.quantidadeSacas)],
            ["Data/hora", dataHora(e.dataHora)],
          ]}
        />
        <p className="text-sm">Registrada por <b>{e.userNome}</b>.</p>
        {verificacao && <p className="text-sm">Conferida por <b>{verificacao.nome}</b> em {dataHora(verificacao.dataHora)}.</p>}
      </section>
      <BlocoControle ctx={ctx} tipo="EXPEDICAO" id={e.id} autorId={e.userId} verificacao={verificacao} excluido={!!e.excluidoEm} voltarPara="/expedicao" />
    </div>
  );
}
