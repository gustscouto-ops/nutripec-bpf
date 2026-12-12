import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirCtx } from "@/lib/auth";
import { prisma, num } from "@/lib/db";
import { pode, ROTULO_PERFIL } from "@/lib/permissions";
import { chaveDia } from "@/lib/agenda";
import { dadosIdentidade } from "@/lib/servicos/identidade";
import { exclusaoDe, situacaoControle, verificacaoDe } from "@/lib/servicos/controles";
import { Alerta, Cabecalho, Selo } from "@/components/ui";
import { BotaoImprimir } from "@/components/imprimir";
import { AvisoExcluido, BlocoControle } from "@/components/bloco-controle";
import { dataHora, kg, numero } from "@/lib/formato";
import { codigoLoteProduto } from "@/lib/lote";

import { ordemDiaArquivadaAte } from "@/lib/servicos/ordem-dia";
import { FlushingReal } from "./flushing-real";

export const metadata = { title: "Ordem de Produção do Dia (RQ 5.1)" };

export default async function OrdemDiaDetalhe({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ novo?: string }> }) {
  const { id } = await params;
  const { novo } = await searchParams;
  const ctx = await exigirCtx();
  const o = await prisma.ordemDia.findFirst({
    where: { id, tenantId: ctx.tenantId },
    include: {
      itens: {
        orderBy: { sequencia: "asc" },
        include: { produto: { select: { codigo: true, nome: true } }, producao: { select: { id: true, codigoLoteProduzido: true, excluidoEm: true } } },
      },
    },
  });
  if (!o) notFound();
  const verTudo = pode(ctx, "controles:ver");
  if (!verTudo && (o.excluidoEm || o.data < chaveDia(new Date()))) {
    return <Alerta tipo="info">As Ordens do Dia anteriores ficam com o RT. Você vê as de hoje em diante.</Alerta>;
  }
  const [ident, verificacao, exclusao, situacao] = await Promise.all([
    dadosIdentidade(ctx.tenantId),
    verificacaoDe("ORDEM_DIA", id),
    exclusaoDe("ORDEM_DIA", id),
    situacaoControle(prisma, ctx.tenantId, "ORDEM_DIA", id),
  ]);
  const total = o.itens.reduce((s, i) => s + num(i.quantidadeKg), 0);
  const sacos = o.itens.reduce((s, i) => s + num(i.sacos), 0);
  const limpezas = o.itens.filter((i) => i.limpezaPrevia);
  const dataBr = o.data.split("-").reverse().join("/");
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Cabecalho
        titulo={`Ordem de Produção do Dia · ${dataBr}`}
        subtitulo={`Nº ${String(o.numero).padStart(4, "0")} · POP 05 · RQ 5.1 — Montagem da Ordem de Produção do Dia · arquivada até ${ordemDiaArquivadaAte(o.data).split("-").reverse().join("/")}`}
        acoes={
          <div className="flex gap-2">
            <a href={`/api/ordem-dia/${o.id}/pdf`} target="_blank" className="btn-primario">PDF (RQ 5.1)</a>
            <BotaoImprimir />
          </div>
        }
      />
      <AvisoExcluido exclusao={exclusao} />
      {novo && <Alerta tipo="sucesso">Ordem do Dia assinada. O operador já pode lançar a produção de cada ração (POP 09).</Alerta>}

      <section className="cartao">
        <div className="mb-3 hidden text-center print:block">
          <div className="text-lg font-bold">{ident.nomeCabecalho}</div>
          <div className="font-semibold">POP 05 · RQ 5.1: MONTAGEM DA ORDEM DE PRODUÇÃO DO DIA</div>
        </div>
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          <div><div className="rotulo">Data</div><b>{dataBr}</b></div>
          <div><div className="rotulo">Rações</div><b>{o.itens.length}</b></div>
          <div><div className="rotulo">Volume</div><b>{kg(total)}</b></div>
          <div><div className="rotulo">Sacos</div><b>{numero(sacos, 0)}</b></div>
          <div><div className="rotulo">Flushing</div><b>{limpezas.length} · {kg(limpezas.reduce((s, i) => s + num(i.fubaRealKg ?? i.fubaKg), 0))}</b></div>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Última ração do dia anterior: {o.ultimaRacaoAnterior ?? "não informada"}{o.grupoAnterior != null ? ` (grupo ${o.grupoAnterior})` : ""} · Quantidade de cada flushing: {kg(num(o.fubaPorLimpezaKg))}
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="tabela">
            <thead>
              <tr>
                <th>Ordem</th>
                <th>Produto a fabricar</th>
                <th className="text-right">Batidas</th>
                <th className="text-right">Quantidade</th>
                <th className="text-right">Sacos</th>
                <th>Grupo</th>
                <th>Flushing antes</th>
                <th>Lote da ordem</th>
                <th className="hidden print:table-cell">Visto operador</th>
              </tr>
            </thead>
            <tbody>
              {o.itens.map((i) => (
                <tr key={i.id}>
                  <td className="font-semibold">{i.numeroOrdem ?? i.sequencia}º</td>
                  <td>{i.produto.codigo} · {i.produto.nome}</td>
                  <td className="text-right tabular-nums">{i.batidas != null ? numero(num(i.batidas), 2) : "—"}{i.bateladaKg != null && <div className="text-xs text-slate-500">× {kg(num(i.bateladaKg))}</div>}</td>
                  <td className="text-right tabular-nums">{kg(num(i.quantidadeKg))}</td>
                  <td className="text-right tabular-nums">{numero(num(i.sacos), 0)}{i.sacariaKg != null && <div className="text-xs text-slate-500">de {kg(num(i.sacariaKg))}</div>}</td>
                  <td>{i.grupo ?? "—"}</td>
                  <td>
                    {i.limpezaPrevia ? (
                      <div>
                        <Selo cor="amarelo">{i.numeroFlushing ? `${i.numeroFlushing}º · ` : ""}{(i.tipoFlushingNome ?? "Flushing").toUpperCase()} · {i.loteFlushing}</Selo>
                        <div className="mt-1 text-xs text-slate-600">
                          Previsto {kg(num(i.fubaKg))}{i.fubaRealKg != null ? <> · <b>utilizado {kg(num(i.fubaRealKg))}</b></> : " · utilizado: não informado"}
                        </div>
                        {!o.excluidoEm && !verificacao && pode(ctx, "operacao:registrar") && <FlushingReal itemId={i.id} previsto={num(i.fubaKg)} real={i.fubaRealKg != null ? num(i.fubaRealKg) : null} />}
                      </div>
                    ) : (
                      "Não"
                    )}
                  </td>
                  <td>
                    {i.producao && !i.producao.excluidoEm ? (
                      verTudo ? <Link href={`/producao/${i.producao.id}`} className="link font-mono">{i.producao.codigoLoteProduzido}</Link> : <span className="font-mono">{i.producao.codigoLoteProduzido}</span>
                    ) : (
                      <div className="space-y-1">
                        <div className="font-mono text-slate-500" title="Lote previsto: nº da ordem + data da produção">{codigoLoteProduto(i.numeroOrdem ?? i.sequencia, new Date(`${o.data}T12:00:00-03:00`))}</div>
                        {!o.excluidoEm && pode(ctx, "operacao:registrar") && (
                          <Link href={`/producao/nova?item=${i.id}`} className="btn-secundario nao-imprimir">Lançar produção</Link>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="hidden print:table-cell"></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {o.observacoes && <p className="mt-3 text-sm"><b>Observações:</b> {o.observacoes}</p>}
        <p className="mt-3 text-sm">Montada por <b>{o.userNome}</b> ({ROTULO_PERFIL[o.perfil]}) em {dataHora(o.createdAt)}.</p>
        <p className="font-mono text-xs break-all text-slate-500">Assinatura SHA-256: {o.hash}</p>
        {verificacao && <p className="mt-1 text-sm">Conferida por <b>{verificacao.nome}</b> em {dataHora(verificacao.dataHora)}.</p>}
        <p className="mt-3 text-xs text-slate-500">
          A ordem de produção evita resíduos de aditivos prejudiciais a outra espécie. Flushing: passar o material de limpeza no sistema de mistura antes da ração indicada, conforme a matriz de sensibilidade (PL 01).
        </p>
      </section>

      {verTudo && (
        <BlocoControle ctx={ctx} tipo="ORDEM_DIA" id={o.id} autorId={o.userId} verificacao={verificacao} excluido={!!o.excluidoEm} bloqueioExclusao={situacao.bloqueio} voltarPara="/ordem-do-dia" />
      )}
    </div>
  );
}
