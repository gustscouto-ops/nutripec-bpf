import Link from "next/link";
import { exigirCtx } from "@/lib/auth";
import { prisma, num } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { chaveDia } from "@/lib/agenda";
import { lotesComSaldo } from "@/lib/servicos/venda-direta";
import { podeExcluir, saldosMp } from "@/lib/servicos/controles";
import { Cabecalho, Selo, Vazio } from "@/components/ui";
import { FormVendaDireta } from "./form";
import { EstornarVenda } from "./estornar";

export const metadata = { title: "Vendas Diretas de Matéria-Prima (POP 01)" };

const fmtKg = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtKg1 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 3 });

/** POP 01 — Venda Direta de Matéria-Prima: baixa por FIFO automático ou lote específico, com comprovante e estorno. */
export default async function VendasDiretas() {
  const ctx = await exigirCtx();
  const verTudo = pode(ctx, "controles:ver");
  const [lotes, vendas] = await Promise.all([
    lotesComSaldo(prisma, ctx.tenantId),
    verTudo
      ? prisma.vendaDiretaMp.findMany({
          where: { tenantId: ctx.tenantId, excluidoEm: null },
          include: {
            materiaPrima: { select: { nomeComercial: true } },
            lotes: { include: { lote: { select: { id: true, codigoLoteInterno: true, fornecedor: { select: { razaoSocial: true, nomeFantasia: true } } } } } },
          },
          orderBy: [{ data: "desc" }, { numero: "desc" }],
          take: 300,
        })
      : Promise.resolve([]),
  ]);
  // Quando todos os lotes de uma venda zeram, ela sai do histórico ativo (fica guardada em "lotes encerrados")
  const loteIds = [...new Set(vendas.flatMap((v) => v.lotes.map((l) => l.loteMateriaPrimaId)))];
  const lotesInfo = await prisma.loteMateriaPrima.findMany({ where: { id: { in: loteIds } }, select: { id: true, quantidadeKg: true } });
  const saidas = await saldosMp(prisma, ctx.tenantId, loteIds);
  const zerado = new Set(
    lotesInfo.filter((l) => { const s = saidas.get(l.id); return num(l.quantidadeKg) - (s ? s.producao + s.venda : 0) <= 0.0005; }).map((l) => l.id),
  );
  const encerrada = (v: (typeof vendas)[number]) => v.lotes.every((l) => zerado.has(l.loteMateriaPrimaId));
  const ativas = vendas.filter((v) => !encerrada(v));
  const encerradas = vendas.filter(encerrada);
  const conferidas = new Set(
    (await prisma.controleVerificacao.findMany({ where: { tenantId: ctx.tenantId, tipo: "VENDA_DIRETA", registroId: { in: vendas.map((v) => v.id) } }, select: { registroId: true } })).map((v) => v.registroId),
  );
  const TabelaVendas = ({ lista }: { lista: typeof vendas }) => (
          <table className="tabela">
            <thead>
              <tr><th>Data</th><th>Cliente</th><th>Matéria-Prima</th><th>Lotes &amp; Fornecedores</th><th className="text-right">Qtd (kg)</th><th className="text-center">Ações</th></tr>
            </thead>
            <tbody>
              {lista.map((v) => {
                const conferida = conferidas.has(v.id);
                return (
                  <tr key={v.id}>
                    <td className="whitespace-nowrap">{v.data.split("-").reverse().join("/")}<div className="text-xs text-slate-500">nº {String(v.numero).padStart(4, "0")}</div></td>
                    <td className="font-semibold">{v.clienteNome}{v.numeroNf && <div className="text-xs font-normal text-slate-500">NF/Pedido {v.numeroNf}</div>}</td>
                    <td className="uppercase">{v.materiaPrima.nomeComercial}</td>
                    <td>
                      {v.lotes.map((l) => (
                        <div key={l.id}>
                          <Link href={`/rastreabilidade/lote-mp/${l.lote.id}`} className="link font-mono">{l.lote.codigoLoteInterno}</Link>{" "}
                          ({l.lote.fornecedor.nomeFantasia || l.lote.fornecedor.razaoSocial}: {fmtKg1(num(l.quantidadeKg))}kg)
                        </div>
                      ))}
                    </td>
                    <td className="text-right font-semibold whitespace-nowrap tabular-nums">{fmtKg(num(v.quantidadeKg))} kg</td>
                    <td>
                      <div className="flex flex-wrap items-start justify-center gap-2">
                        <Link href={`/venda-direta/${v.id}`} className="btn-primario inline-flex items-center gap-1 px-3 py-1.5 text-sm">
                          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden><path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M6 14h12v7H6z" /></svg>
                          Comprovante
                        </Link>
                        {podeExcluir(ctx, { autorId: v.userId, verificado: conferida, excluido: false }) && <EstornarVenda id={v.id} conferida={conferida} />}
                      </div>
                      <div className="mt-1 text-center"><Selo cor={conferida ? "verde" : "amarelo"}>{conferida ? "Conferida pelo RT" : "A conferir"}</Selo></div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
  );
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Cabecalho
        titulo="Vendas Diretas de Matéria-Prima"
        subtitulo="Saída direta de grãos e ingredientes por FIFO automático ou lote específico, com rastreabilidade de fornecedor e estorno seguro."
      />
      {pode(ctx, "operacao:registrar") && <FormVendaDireta lotes={lotes} hoje={chaveDia(new Date())} verTudo={verTudo} />}

      <section className="cartao overflow-x-auto p-0 sm:p-0">
        <h2 className="border-b border-slate-200 px-5 py-4 font-semibold">Histórico de Vendas Diretas ({ativas.length})</h2>
        {!verTudo ? (
          <p className="p-5 text-sm text-slate-600">As vendas já lançadas só são vistas pelo Administrador/RT da fábrica.</p>
        ) : ativas.length ? (
          <TabelaVendas lista={ativas} />
        ) : (
          <Vazio>Nenhuma venda direta registrada.</Vazio>
        )}
      </section>

      {verTudo && encerradas.length > 0 && (
        <details className="cartao overflow-x-auto p-0 sm:p-0">
          <summary className="cursor-pointer px-5 py-4 font-semibold">Vendas de lotes encerrados ({encerradas.length})</summary>
          <p className="px-5 pb-3 text-sm text-slate-600">O lote destas vendas zerou, por isso elas saíram do histórico. Ficam guardadas aqui para consulta e auditoria.</p>
          <TabelaVendas lista={encerradas} />
        </details>
      )}
    </div>
  );
}
