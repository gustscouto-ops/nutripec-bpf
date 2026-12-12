import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { exigirCtx } from "@/lib/auth";
import { prisma, num } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { ANOS_GUARDA, CODIGO_RQ_RECEBIMENTO, arquivadoAte, paresHomologados, saldosLotes } from "@/lib/servicos/recebimento";
import { codigosEquivalentes } from "@/lib/rq/codigos";
import { assinantesDaEmpresa, codigoFicha } from "@/lib/servicos/fornecedor";
import { modeloEfetivo } from "@/lib/servicos/rq";
import type { CampoRq } from "@/lib/rq/campos";
import { Alerta, Cabecalho, Selo, Vazio } from "@/components/ui";
import { COR_STATUS_LOTE, ROTULO_STATUS_LOTE, data, kg } from "@/lib/formato";
import { FormEntrada } from "./entrada";

export const metadata = { title: "Entrada de Matéria-Prima (Registro 02)" };

export default async function Recebimentos({ searchParams }: { searchParams: Promise<{ q?: string; salvo?: string; pdf?: string; reprovado?: string }> }) {
  const ctx = await exigirCtx();
  const { q, salvo, pdf, reprovado } = await searchParams;
  const podeLancar = pode(ctx, "operacao:registrar");
  const veArquivo = pode(ctx, "controles:ver");
  const podeVerificar = pode(ctx, "rq:verificar");
  const busca = q?.trim() ?? "";

  const filtro: Prisma.LoteMateriaPrimaWhereInput = busca
    ? {
        OR: [
          { codigoLoteInterno: { contains: busca, mode: "insensitive" } },
          { loteFornecedor: { contains: busca, mode: "insensitive" } },
          { numeroNf: { contains: busca } },
          { materiaPrima: { nomeComercial: { contains: busca, mode: "insensitive" } } },
          { fornecedor: { razaoSocial: { contains: busca, mode: "insensitive" } } },
        ],
      }
    : {};
  const [modelo, pares, pessoas, lotes, salvoRq] = await Promise.all([
    modeloEfetivo(ctx.tenantId, CODIGO_RQ_RECEBIMENTO),
    podeLancar ? paresHomologados(ctx.tenantId) : Promise.resolve([]),
    assinantesDaEmpresa(ctx.tenantId),
    veArquivo
      ? prisma.loteMateriaPrima.findMany({
          where: { tenantId: ctx.tenantId, excluidoEm: null, ...filtro },
          include: {
            materiaPrima: { select: { nomeComercial: true } },
            fornecedor: { select: { razaoSocial: true, codigo: true } },
            rqExecucao: { select: { id: true, numero: true, status: true, observacoes: true, nomeAssinatura: true, verificacao: { select: { nome: true } } } },
          },
          orderBy: { dataRecebimento: "desc" },
          take: 300,
        })
      : Promise.resolve([]),
    salvo
      ? prisma.rqExecucao.findFirst({
          where: { id: salvo, tenantId: ctx.tenantId, codigoRq: { in: codigosEquivalentes(CODIGO_RQ_RECEBIMENTO) } },
          select: { id: true, status: true, loteMp: { select: { codigoLoteInterno: true } } },
        })
      : null,
  ]);
  const saldos = await saldosLotes(ctx.tenantId, lotes.map((l) => l.id));
  const opcoes = pares.map((p) => ({
    fornecedorId: p.fornecedorId,
    fornecedor: p.fornecedor.razaoSocial,
    codigo: codigoFicha(p.fornecedor.codigo),
    materiaPrimaId: p.materiaPrimaId,
    materiaPrima: p.materiaPrima.nomeComercial,
    umidadeMaxPct: p.materiaPrima.umidadeMaxPct === null ? null : num(p.materiaPrima.umidadeMaxPct),
    temperaturaMaxC: p.materiaPrima.temperaturaMaxC === null ? null : num(p.materiaPrima.temperaturaMaxC),
  }));

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Cabecalho
        titulo="Controle de Entrada de Matéria-Prima (Registro 02)"
        subtitulo="POP 01 · RQ 1.2 — cada carga entra no estoque pelo Número de Lote informado."
      />

      {salvoRq && (
        <Alerta tipo={salvoRq.status === "CONFORME" ? "sucesso" : "aviso"}>
          Entrada registrada e assinada (Monitorado por). Número de Lote <b className="font-mono">{salvoRq.loteMp?.codigoLoteInterno}</b>{" "}
          {salvoRq.status === "CONFORME" ? "liberado para produção." : "em quarentena aguardando a decisão do RT."} Falta a assinatura do Verificado por (RT).{" "}
          <a href={`/api/rq/${salvoRq.id}/pdf`} target="_blank" className="font-semibold underline">{pdf ? "Abrir o PDF do RQ 1.2" : "PDF"}</a>
        </Alerta>
      )}

      {salvoRq && reprovado && (
        <Alerta>
          <b>Fornecedor reprovado automaticamente</b>: chegou a 3 faltas da mesma característica neste ano (RQ 1.3). A Entrada de MP não aceita mais cargas dele até o RT
          homologar de novo. <Link href="/avaliacao-fornecedores" className="font-semibold underline">Ver a avaliação dos fornecedores</Link>
        </Alerta>
      )}

      {!modelo?.ativo ? (
        <Alerta>O RQ 1.2 está desativado para esta empresa.</Alerta>
      ) : podeLancar ? (
        <FormEntrada
          opcoes={opcoes}
          campos={modelo.campos as unknown as CampoRq[]}
          monitores={pessoas.monitores}
          usuarioId={ctx.userId}
          chaveRascunho={`rascunho-rq02-${ctx.tenantId}-${ctx.userId}`}
        />
      ) : null}

      {veArquivo ? (
        <section className="cartao overflow-x-auto p-0 sm:p-0">
          <div className="flex flex-wrap items-end justify-between gap-3 p-4 sm:p-5">
            <div>
              <h2 className="text-lg font-semibold">Arquivo de Entradas &amp; PDFs Registrados ({lotes.length})</h2>
              <p className="text-sm text-slate-600">
                Mantidos por {ANOS_GUARDA} anos para consulta e reimpressão (IN MAPA 04/2007). Após {ANOS_GUARDA} anos, sem saldo, são excluídos automaticamente.
              </p>
            </div>
            <form className="flex gap-2" action="/recebimento">
              <input name="q" defaultValue={busca} placeholder="Buscar produto, lote, fornecedor, NF…" className="campo w-64" aria-label="Buscar entrada" />
              {busca && <a href="/recebimento" className="btn-secundario">Limpar</a>}
            </form>
          </div>
          {lotes.length ? (
            <table className="tabela">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Produto</th>
                  <th>Número de Lote</th>
                  <th>Fornecedor</th>
                  <th className="text-right">Qtd / Saldo</th>
                  <th>Observações</th>
                  <th>Assinaturas</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {lotes.map((l) => {
                  const rq = l.rqExecucao;
                  const saldo = num(l.quantidadeKg) - (saldos.get(l.id) ?? 0);
                  return (
                    <tr key={l.id}>
                      <td className="whitespace-nowrap">
                        {data(l.dataRecebimento)}
                        <div className="text-xs text-slate-500">Arq. até {data(arquivadoAte(l.dataRecebimento))}</div>
                      </td>
                      <td>
                        <div className="font-medium">{l.materiaPrima.nomeComercial}</div>
                        <span className="mt-1 inline-block"><Selo cor={COR_STATUS_LOTE[l.status]}>{ROTULO_STATUS_LOTE[l.status]}</Selo></span>
                      </td>
                      <td className="font-mono font-semibold whitespace-nowrap">{l.codigoLoteInterno}</td>
                      <td>
                        {l.fornecedor.razaoSocial}
                        <div className="text-xs text-slate-500">{codigoFicha(l.fornecedor.codigo)}{l.numeroNf ? ` · NF ${l.numeroNf}` : ""}</div>
                      </td>
                      <td className="text-right tabular-nums whitespace-nowrap">
                        {kg(num(l.quantidadeKg))}
                        <div className="text-xs text-slate-500">saldo {kg(saldo)}</div>
                      </td>
                      <td className="max-w-56 text-sm text-slate-700">{rq?.observacoes || "—"}</td>
                      <td>
                        {rq?.verificacao ? (
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-emerald-800">✓ Assinado</span>
                        ) : (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-amber-900">Falta RT</span>
                        )}
                        {rq && <div className="mt-1 text-xs text-slate-500">Monitor: {rq.nomeAssinatura}</div>}
                      </td>
                      <td>
                        {rq && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link href={`/recebimento/${rq.id}`} className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm hover:bg-slate-50">Obs.</Link>
                            {!rq.verificacao && podeVerificar && (
                              <Link href={`/recebimento/${rq.id}#conferencia`} className="rounded-lg bg-amber-500 px-2.5 py-1 text-sm font-semibold text-white hover:bg-amber-600">Assinar</Link>
                            )}
                            <a href={`/api/rq/${rq.id}/pdf`} target="_blank" className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm hover:bg-slate-50">PDF</a>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <Vazio>{busca ? "Nenhuma entrada encontrada." : "Nenhuma entrada registrada."}</Vazio>
          )}
        </section>
      ) : (
        <Alerta tipo="info">As entradas já registradas só são vistas pelo Administrador/RT da fábrica, que confere e assina o Verificado por.</Alerta>
      )}
    </div>
  );
}
