import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirCtx } from "@/lib/auth";
import { prisma, num } from "@/lib/db";
import { pode, ROTULO_PERFIL } from "@/lib/permissions";
import { dadosIdentidade } from "@/lib/servicos/identidade";
import { exclusaoDe, verificacaoDe } from "@/lib/servicos/controles";
import { SoAdminRt } from "@/components/so-admin-rt";
import { Alerta, BotaoLink, Cabecalho } from "@/components/ui";
import { BotaoImprimir } from "@/components/imprimir";
import { AvisoExcluido, BlocoControle } from "@/components/bloco-controle";
import { dataHora } from "@/lib/formato";

export const metadata = { title: "Comprovante de Venda Direta" };

const fmtKg = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 3 });

export default async function ComprovanteVendaDireta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  if (!pode(ctx, "controles:ver")) return <SoAdminRt titulo="Venda Direta de MP" lancar={{ href: "/venda-direta", rotulo: "+ Registrar outra venda" }} />;
  const v = await prisma.vendaDiretaMp.findFirst({
    where: { id, tenantId: ctx.tenantId },
    include: {
      materiaPrima: { select: { nomeComercial: true } },
      lotes: { include: { lote: { select: { id: true, codigoLoteInterno: true, numeroNf: true, dataRecebimento: true, fornecedor: { select: { razaoSocial: true, cnpj: true } } } } } },
      tenant: { select: { razaoSocial: true, cnpj: true, endereco: true, cidadeUf: true } },
    },
  });
  if (!v) notFound();
  const [ident, verificacao, exclusao] = await Promise.all([dadosIdentidade(ctx.tenantId), verificacaoDe("VENDA_DIRETA", id), exclusaoDe("VENDA_DIRETA", id)]);
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Cabecalho
        titulo={`Comprovante de Venda Direta nº ${String(v.numero).padStart(4, "0")}`}
        subtitulo="POP 01 — Venda Direta de Matéria-Prima"
        acoes={<div className="flex gap-2"><BotaoImprimir rotulo="Imprimir comprovante" /><BotaoLink href="/venda-direta" variante="secundario">Voltar</BotaoLink></div>}
      />
      <AvisoExcluido exclusao={exclusao ? { ...exclusao, motivo: `${exclusao.motivo} (venda estornada)` } : null} />
      {v.excluidoEm && <Alerta tipo="info">Venda estornada: o saldo voltou para os lotes.</Alerta>}
      <section className="cartao space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <div className="text-lg font-bold">{ident.nomeCabecalho}</div>
            <div className="text-sm text-slate-600">{v.tenant.razaoSocial} · CNPJ {v.tenant.cnpj}</div>
            {(v.tenant.endereco || v.tenant.cidadeUf) && <div className="text-sm text-slate-600">{[v.tenant.endereco, v.tenant.cidadeUf].filter(Boolean).join(" · ")}</div>}
          </div>
          <div className="text-right text-sm">
            <div className="font-semibold">VENDA DIRETA DE MATÉRIA-PRIMA</div>
            <div>Nº {String(v.numero).padStart(4, "0")} · {v.data.split("-").reverse().join("/")}</div>
          </div>
        </div>
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <div><div className="rotulo">Cliente / Destinatário</div><b>{v.clienteNome}</b></div>
          <div><div className="rotulo">Nº NF / Pedido</div><b>{v.numeroNf ?? "—"}</b></div>
          <div><div className="rotulo">Modo de baixa</div><b>{v.modoBaixa === "FIFO" ? "FIFO automático" : "Lote específico"}</b></div>
          <div><div className="rotulo">Matéria-prima</div><b className="uppercase">{v.materiaPrima.nomeComercial}</b></div>
          <div><div className="rotulo">Quantidade</div><b>{fmtKg(num(v.quantidadeKg))} kg</b></div>
        </div>
        <div className="overflow-x-auto">
          <table className="tabela">
            <thead><tr><th>Lote</th><th>Fornecedor</th><th>NF de entrada</th><th>Recebido em</th><th className="text-right">Baixa (kg)</th></tr></thead>
            <tbody>
              {v.lotes.map((l) => (
                <tr key={l.id}>
                  <td className="font-mono"><Link href={`/rastreabilidade/lote-mp/${l.lote.id}`} className="link">{l.lote.codigoLoteInterno}</Link></td>
                  <td>{l.lote.fornecedor.razaoSocial}<div className="text-xs text-slate-500">{l.lote.fornecedor.cnpj}</div></td>
                  <td>{l.lote.numeroNf}</td>
                  <td>{l.lote.dataRecebimento.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</td>
                  <td className="text-right tabular-nums">{fmtKg(num(l.quantidadeKg))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm">Registrada e assinada por <b>{v.userNome}</b> ({ROTULO_PERFIL[v.perfil]}) em {dataHora(v.dataHora)}.</p>
        <p className="font-mono text-xs break-all text-slate-500">Assinatura SHA-256: {v.hash}</p>
        {verificacao && <p className="text-sm">Conferida por <b>{verificacao.nome}</b> em {dataHora(verificacao.dataHora)}.</p>}
        <div className="hidden grid-cols-2 gap-10 pt-12 text-center text-sm print:grid">
          <div className="border-t border-slate-400 pt-1">Expedição</div>
          <div className="border-t border-slate-400 pt-1">Recebido por (cliente)</div>
        </div>
      </section>
      <BlocoControle ctx={ctx} tipo="VENDA_DIRETA" id={v.id} autorId={v.userId} verificacao={verificacao} excluido={!!v.excluidoEm} voltarPara="/venda-direta" />
    </div>
  );
}
