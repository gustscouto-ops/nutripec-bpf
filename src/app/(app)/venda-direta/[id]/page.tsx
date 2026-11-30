import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirCtx } from "@/lib/auth";
import { prisma, num } from "@/lib/db";
import { pode, ROTULO_PERFIL } from "@/lib/permissions";
import { exclusaoDe, verificacaoDe } from "@/lib/servicos/controles";
import { SoAdminRt } from "@/components/so-admin-rt";
import { Alerta, Cabecalho, Dl } from "@/components/ui";
import { BotaoImprimir } from "@/components/imprimir";
import { AvisoExcluido, BlocoControle } from "@/components/bloco-controle";
import { data, dataHora, kg } from "@/lib/formato";

export const metadata = { title: "Venda Direta de MP" };

export default async function VendaDiretaDetalhe({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ novo?: string }> }) {
  const { id } = await params;
  const { novo } = await searchParams;
  const ctx = await exigirCtx();
  if (!pode(ctx, "controles:ver")) return <SoAdminRt titulo="Venda Direta de MP" novo={!!novo} lancar={{ href: "/venda-direta", rotulo: "+ Registrar outra venda" }} />;
  const v = await prisma.vendaDiretaMp.findFirst({
    where: { id, tenantId: ctx.tenantId },
    include: { lote: { include: { materiaPrima: { select: { nomeComercial: true } }, fornecedor: { select: { razaoSocial: true, cnpj: true } } } } },
  });
  if (!v) notFound();
  const [verificacao, exclusao] = await Promise.all([verificacaoDe("VENDA_DIRETA", id), exclusaoDe("VENDA_DIRETA", id)]);
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Cabecalho titulo={`Venda Direta nº ${String(v.numero).padStart(4, "0")}`} subtitulo="POP 01 — Venda Direta de Matéria-Prima" acoes={<BotaoImprimir />} />
      <AvisoExcluido exclusao={exclusao} />
      {novo && <Alerta tipo="sucesso">Venda direta assinada. O saldo do lote foi baixado.</Alerta>}
      <section className="cartao space-y-4">
        <div>
          <h2 className="mb-2 font-semibold">Origem (entrada da MP)</h2>
          <Dl
            itens={[
              ["Lote interno", <Link key="l" href={`/rastreabilidade/lote-mp/${v.lote.id}`} className="link font-mono">{v.lote.codigoLoteInterno}</Link>],
              ["Matéria-prima", v.lote.materiaPrima.nomeComercial],
              ["Fornecedor", `${v.lote.fornecedor.razaoSocial}${v.lote.fornecedor.cnpj ? ` · ${v.lote.fornecedor.cnpj}` : ""}`],
              ["NF de entrada", v.lote.numeroNf],
              ["Recebido em", data(v.lote.dataRecebimento)],
            ]}
          />
        </div>
        <div>
          <h2 className="mb-2 font-semibold">Destino (cliente)</h2>
          <Dl
            itens={[
              ["Cliente", v.clienteNome],
              ["CPF/CNPJ", v.clienteDocumento ?? "—"],
              ["Cidade/UF", v.clienteCidadeUf ?? "—"],
              ["NF de saída", v.numeroNf],
              ["Placa", v.placaVeiculo ?? "—"],
              ["Quantidade", kg(num(v.quantidadeKg))],
              ["Data/hora", dataHora(v.dataHora)],
            ]}
          />
        </div>
        {v.observacoes && <p className="text-sm"><b>Observações:</b> {v.observacoes}</p>}
        <p className="text-sm">Registrada por <b>{v.userNome}</b> ({ROTULO_PERFIL[v.perfil]}).</p>
        <p className="font-mono text-xs break-all text-slate-500">Assinatura SHA-256: {v.hash}</p>
        {verificacao && <p className="text-sm">Conferida por <b>{verificacao.nome}</b> em {dataHora(verificacao.dataHora)}.</p>}
      </section>
      <BlocoControle ctx={ctx} tipo="VENDA_DIRETA" id={v.id} autorId={v.userId} verificacao={verificacao} excluido={!!v.excluidoEm} voltarPara="/venda-direta" />
    </div>
  );
}
