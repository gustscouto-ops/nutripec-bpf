import Link from "next/link";
import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { Cabecalho, Vazio } from "@/components/ui";
import { dataHora } from "@/lib/formato";
import { FormExpedicao } from "./form";

export const metadata = { title: "Expedição" };

export default async function Expedicao({ searchParams }: { searchParams: Promise<{ lote?: string }> }) {
  const ctx = await exigirCtx();
  const { lote } = await searchParams;
  const verControles = pode(ctx, "controles:ver");
  const [envios, ordens] = await Promise.all([
    prisma.expedicaoEnvio.findMany({
      where: { tenantId: ctx.tenantId, excluidoEm: null, ...(verControles ? {} : { id: "" }) },
      include: { ordem: { select: { id: true, codigoLoteProduzido: true, produto: { select: { codigo: true, nome: true } } } } },
      orderBy: { dataHora: "desc" },
      take: 200,
    }),
    prisma.producaoOrdem.findMany({
      where: { tenantId: ctx.tenantId, excluidoEm: null },
      include: { produto: { select: { codigo: true, nome: true } }, expedicoes: { where: { excluidoEm: null }, select: { quantidadeSacas: true } } },
      orderBy: { dataHoraInicio: "desc" },
      take: 300,
    }),
  ]);
  const disponiveis = ordens
    .map((o) => ({
      id: o.id,
      rotulo: `${o.codigoLoteProduzido} · ${o.produto.codigo} ${o.produto.nome}`,
      saldo: o.quantidadeSacasProduzidas - o.expedicoes.reduce((s, e) => s + e.quantidadeSacas, 0),
    }))
    .filter((o) => o.saldo > 0);

  return (
    <div className="mx-auto max-w-7xl">
      <Cabecalho titulo="Expedição / venda" subtitulo="Saída do produto acabado: fecha a rastreabilidade até o cliente." />
      <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
        {pode(ctx, "operacao:registrar") && <FormExpedicao lotes={disponiveis} loteInicial={lote} />}
        <div className="cartao overflow-x-auto p-0 sm:p-0 lg:col-start-2">
          {!verControles ? (
            <p className="p-4 text-sm text-slate-600">As expedições já lançadas só são vistas pelo Administrador/RT da fábrica.</p>
          ) : envios.length ? (
            <table className="tabela">
              <thead><tr><th>Data</th><th>Cliente</th><th>NF / placa</th><th>Lote</th><th className="text-right">Sacas</th></tr></thead>
              <tbody>
                {envios.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap"><Link href={`/expedicao/${e.id}`} className="link">{dataHora(e.dataHora)}</Link><div className="text-xs text-slate-500">{e.userNome}</div></td>
                    <td>{e.clienteNome}<div className="text-xs text-slate-500">{[e.clienteDocumento, e.clienteCidadeUf].filter(Boolean).join(" · ")}</div></td>
                    <td>NF {e.numeroNf}<div className="text-xs text-slate-500">{e.placaVeiculo}</div></td>
                    <td className="font-mono"><Link href={`/rastreabilidade/lote-produto/${e.ordem.id}`} className="link">{e.ordem.codigoLoteProduzido}</Link><div className="font-sans text-xs text-slate-500">{e.ordem.produto.nome}</div></td>
                    <td className="text-right tabular-nums">{e.quantidadeSacas}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Vazio>Nenhuma expedição registrada.</Vazio>
          )}
        </div>
      </div>
    </div>
  );
}
