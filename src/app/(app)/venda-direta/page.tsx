import Link from "next/link";
import { exigirCtx } from "@/lib/auth";
import { prisma, num } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { lotesDisponiveis } from "@/lib/servicos/producao";
import { saldosMp } from "@/lib/servicos/controles";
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
  // Estoque por lote: recebido, baixas (produção e venda direta) e o que sobra para o POP 09
  const lotesEstoque = verTudo
    ? await prisma.loteMateriaPrima.findMany({
        where: { tenantId: ctx.tenantId, excluidoEm: null, status: "LIBERADO" },
        include: { materiaPrima: { select: { nomeComercial: true } } },
        orderBy: [{ materiaPrima: { nomeComercial: "asc" } }, { dataRecebimento: "asc" }],
        take: 300,
      })
    : [];
  const saidas = await saldosMp(prisma, ctx.tenantId, lotesEstoque.map((l) => l.id));
  const estoque = lotesEstoque
    .map((l) => {
      const s = saidas.get(l.id) ?? { producao: 0, venda: 0 };
      return { id: l.id, codigo: l.codigoLoteInterno, mp: l.materiaPrima.nomeComercial, recebido: num(l.quantidadeKg), producao: s.producao, venda: s.venda, saldo: num(l.quantidadeKg) - s.producao - s.venda };
    })
    .filter((l) => l.saldo > 0.0005);
  const conferidas = new Set(
    (await prisma.controleVerificacao.findMany({ where: { tenantId: ctx.tenantId, tipo: "VENDA_DIRETA", registroId: { in: vendas.map((v) => v.id) } }, select: { registroId: true } })).map((v) => v.registroId),
  );
  return (
    <div className="mx-auto max-w-7xl">
      <Cabecalho
        titulo="Venda Direta de Matéria-Prima"
        subtitulo="POP 01 — Saída de matéria-prima vendida sem transformação. Cada venda dá baixa no estoque do lote, para acompanhar quanto sobra para a produção (POP 09)."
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
      {verTudo && (
        <section className="cartao mt-6 overflow-x-auto">
          <h2 className="mb-1 font-semibold">Saldo dos lotes de matéria-prima</h2>
          <p className="mb-3 text-sm text-slate-600">Quanto sobra de cada lote liberado para usar na produção (POP 09), depois das baixas por produção e por venda direta.</p>
          {estoque.length ? (
            <table className="tabela">
              <thead><tr><th>Lote</th><th>Matéria-prima</th><th className="text-right">Recebido</th><th className="text-right">Produção</th><th className="text-right">Venda direta</th><th className="text-right">Saldo</th></tr></thead>
              <tbody>
                {estoque.map((l) => (
                  <tr key={l.id}>
                    <td className="font-mono"><Link href={`/rastreabilidade/lote-mp/${l.id}`} className="link">{l.codigo}</Link></td>
                    <td>{l.mp}</td>
                    <td className="text-right tabular-nums">{kg(l.recebido)}</td>
                    <td className="text-right tabular-nums">{kg(l.producao)}</td>
                    <td className="text-right tabular-nums">{kg(l.venda)}</td>
                    <td className="text-right font-semibold tabular-nums">{kg(l.saldo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Vazio>Nenhum lote com saldo.</Vazio>
          )}
        </section>
      )}
    </div>
  );
}
