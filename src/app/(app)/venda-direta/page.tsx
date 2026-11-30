import Link from "next/link";
import { exigirCtx } from "@/lib/auth";
import { prisma, num } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { lotesDisponiveis } from "@/lib/servicos/producao";
import { Cabecalho, Selo, Vazio } from "@/components/ui";
import { dataHora, kg } from "@/lib/formato";
import { FormVendaDireta } from "./form";

export const metadata = { title: "Venda Direta de MP (POP 01)" };

/** POP 01 — Venda Direta de Matéria-Prima: saída de um lote de MP sem transformação, até o cliente. */
export default async function VendasDiretas() {
  const ctx = await exigirCtx();
  const verTudo = pode(ctx, "controles:ver");
  const [lotes, vendas] = await Promise.all([
    pode(ctx, "operacao:registrar") ? lotesDisponiveis(ctx.tenantId) : Promise.resolve([]),
    verTudo
      ? prisma.vendaDiretaMp.findMany({
          where: { tenantId: ctx.tenantId, excluidoEm: null },
          include: { lote: { select: { id: true, codigoLoteInterno: true, materiaPrima: { select: { nomeComercial: true } } } } },
          orderBy: { dataHora: "desc" },
          take: 200,
        })
      : Promise.resolve([]),
  ]);
  const conferidas = new Set(
    (await prisma.controleVerificacao.findMany({ where: { tenantId: ctx.tenantId, tipo: "VENDA_DIRETA", registroId: { in: vendas.map((v) => v.id) } }, select: { registroId: true } })).map((v) => v.registroId),
  );
  return (
    <div className="mx-auto max-w-7xl">
      <Cabecalho
        titulo="Venda Direta de Matéria-Prima"
        subtitulo="POP 01 — Saída de um lote de MP vendido sem transformação: baixa o saldo do lote e liga o fornecedor/NF de entrada ao cliente."
      />
      <div className="grid gap-6 lg:grid-cols-[24rem_1fr]">
        {pode(ctx, "operacao:registrar") && <FormVendaDireta lotes={lotes} usuario={ctx.nome} verTudo={verTudo} />}
        <div className="cartao overflow-x-auto p-0 sm:p-0 lg:col-start-2">
          {!verTudo ? (
            <p className="p-4 text-sm text-slate-600">As vendas já lançadas só são vistas pelo Administrador/RT da fábrica.</p>
          ) : vendas.length ? (
            <table className="tabela">
              <thead><tr><th>Nº / data</th><th>Cliente</th><th>NF / placa</th><th>Lote de MP</th><th className="text-right">Quantidade</th><th>Conferência</th></tr></thead>
              <tbody>
                {vendas.map((v) => (
                  <tr key={v.id}>
                    <td className="whitespace-nowrap"><Link href={`/venda-direta/${v.id}`} className="link font-mono">{String(v.numero).padStart(4, "0")}</Link><div className="text-xs text-slate-500">{dataHora(v.dataHora)} · {v.userNome}</div></td>
                    <td>{v.clienteNome}<div className="text-xs text-slate-500">{[v.clienteDocumento, v.clienteCidadeUf].filter(Boolean).join(" · ")}</div></td>
                    <td>NF {v.numeroNf}<div className="text-xs text-slate-500">{v.placaVeiculo}</div></td>
                    <td className="font-mono"><Link href={`/rastreabilidade/lote-mp/${v.lote.id}`} className="link">{v.lote.codigoLoteInterno}</Link><div className="font-sans text-xs text-slate-500">{v.lote.materiaPrima.nomeComercial}</div></td>
                    <td className="text-right tabular-nums">{kg(num(v.quantidadeKg))}</td>
                    <td><Selo cor={conferidas.has(v.id) ? "verde" : "amarelo"}>{conferidas.has(v.id) ? "Conferida" : "A conferir"}</Selo></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Vazio>Nenhuma venda direta registrada.</Vazio>
          )}
        </div>
      </div>
    </div>
  );
}
