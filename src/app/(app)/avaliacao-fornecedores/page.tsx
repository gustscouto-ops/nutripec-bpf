import Link from "next/link";
import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { Alerta, Cabecalho, Vazio } from "@/components/ui";
import { data } from "@/lib/formato";
import { assinantesDaEmpresa, codigoFicha } from "@/lib/servicos/fornecedor";
import { ANOS_GUARDA_AVALIACAO, LIMITE_FALTAS, anoBrt, arquivadaAte, resumoDoAno, sugerirCriterios, type RegistroMapa } from "@/lib/servicos/avaliacao-fornecedor";
import { modeloEfetivo } from "@/lib/servicos/rq";
import { CODIGO_RQ_AVALIACAO_FORNECEDOR } from "@/lib/rq/codigos";
import { TabelaFaltas, TabelaPenalidades } from "./tabela-faltas";
import { FormAvaliacao } from "./form";

export const metadata = { title: "Qualificação e Avaliação dos Fornecedores (RQ 1.3)" };

const SITUACAO: Record<string, { rotulo: string; cls: string }> = {
  APROVADO: { rotulo: "Homologado", cls: "bg-emerald-100 text-emerald-800" },
  EM_AVALIACAO: { rotulo: "Em avaliação", cls: "bg-amber-100 text-amber-900" },
  REPROVADO: { rotulo: "Reprovado", cls: "bg-red-100 text-red-800" },
};
const pad = (n: number) => String(n).padStart(4, "0");

/** Registro no MAPA sugerido: NÃO se houve falta no item do RQ 1.2; SIM se a ficha tem número de registro; senão N/A. */
function registroSugerido(f: { registroMapa: string | null; materiasPrimas: { registroMapa: string | null }[] }, r: { itens: { id: string; faltas: number }[] }): RegistroMapa {
  if ((r.itens.find((i) => i.id === "registro_mapa")?.faltas ?? 0) > 0) return "NAO";
  return f.registroMapa || f.materiasPrimas.some((m) => m.registroMapa) ? "SIM" : "NA";
}

export default async function AvaliacaoFornecedores({ searchParams }: { searchParams: Promise<{ ano?: string; avaliar?: string; salvo?: string }> }) {
  const ctx = await exigirCtx();
  const { ano: anoQ, avaliar, salvo } = await searchParams;
  const atual = anoBrt();
  const ano = Number(anoQ) >= 2000 && Number(anoQ) <= atual ? Number(anoQ) : atual;
  const podeLancar = pode(ctx, "operacao:registrar");
  const veArquivo = pode(ctx, "controles:ver");
  const podeVerificar = pode(ctx, "rq:verificar");

  const [fornecedores, avaliacoes, pessoas, modelo] = await Promise.all([
    prisma.fornecedor.findMany({ where: { tenantId: ctx.tenantId, excluidoEm: null }, include: { materiasPrimas: { select: { registroMapa: true } } }, orderBy: { codigo: "asc" } }),
    prisma.avaliacaoFornecedor.findMany({
      where: { tenantId: ctx.tenantId, excluidoEm: null },
      include: { fornecedor: { select: { razaoSocial: true, codigo: true } } },
      orderBy: { numero: "desc" },
    }),
    assinantesDaEmpresa(ctx.tenantId),
    modeloEfetivo(ctx.tenantId, CODIGO_RQ_AVALIACAO_FORNECEDOR),
  ]);
  const conferidas = new Set(
    (await prisma.controleVerificacao.findMany({ where: { tenantId: ctx.tenantId, tipo: "AVALIACAO_FORNECEDOR", registroId: { in: avaliacoes.map((a) => a.id) } }, select: { registroId: true } })).map((v) => v.registroId),
  );
  const resumos = await Promise.all(fornecedores.map((f) => resumoDoAno(prisma, ctx.tenantId, f.id, ano)));
  const doAno = new Map(avaliacoes.filter((a) => a.ano === ano).map((a) => [a.fornecedorId, a]));
  const emAvaliacao = avaliar ? fornecedores.find((f) => f.id === avaliar) : null;
  const resumoAvaliar = emAvaliacao ? resumos[fornecedores.indexOf(emAvaliacao)] : null;
  const salvoA = salvo ? avaliacoes.find((a) => a.id === salvo) : null;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Cabecalho
        titulo="Qualificação e Avaliação dos Fornecedores (RQ 1.3)"
        subtitulo={`Avaliação anual pelas faltas registradas na Entrada de MP (RQ 1.2): cada NÃO é uma falta. ${LIMITE_FALTAS} faltas da mesma característica no ano reprovam o fornecedor automaticamente.`}
        acoes={
          <div className="flex flex-wrap gap-2">
            {[atual, atual - 1, atual - 2].map((a) => (
              <Link key={a} href={`/avaliacao-fornecedores?ano=${a}`} className={`rounded-full px-3 py-1.5 text-sm font-medium ${a === ano ? "bg-marca-600 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}>
                {a}
              </Link>
            ))}
            {podeLancar && modelo?.ativo && <Link href={`/rqs/novo?modelo=${modelo.id}`} className="btn-secundario">Qualificação inicial (checklist)</Link>}
          </div>
        }
      />

      {salvoA && (
        <Alerta tipo={salvoA.resultado === "APROVADO" ? "sucesso" : "aviso"}>
          Avaliação nº {pad(salvoA.numero)} ({salvoA.fornecedor.razaoSocial}, {salvoA.ano}) registrada: <b>{salvoA.resultado === "APROVADO" ? "APROVADO" : "REPROVADO"}</b>. Falta a assinatura do
          Verificado por (RT).{" "}
          <a href={`/api/avaliacao-fornecedores/${salvoA.id}/pdf`} target="_blank" className="font-semibold underline">Abrir o PDF</a>
        </Alerta>
      )}

      {emAvaliacao && resumoAvaliar && podeLancar && (
        <section className="cartao space-y-4" id="avaliar">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-lg font-semibold">
                Avaliação {ano} — {codigoFicha(emAvaliacao.codigo)} {emAvaliacao.razaoSocial}
              </h2>
              <p className="text-sm text-slate-600">
                {resumoAvaliar.entradas} entrada(s) no ano, {resumoAvaliar.entradasComFalta} com falta. Resultado pelo critério:{" "}
                <b className={resumoAvaliar.reprovado ? "text-red-700" : "text-emerald-700"}>{resumoAvaliar.reprovado ? "REPROVADO" : "APROVADO"}</b>
              </p>
            </div>
          </div>
          {doAno.has(emAvaliacao.id) ? (
            <Alerta tipo="info">Este fornecedor já tem a avaliação de {ano} registrada. Para refazer, exclua a anterior no arquivo abaixo.</Alerta>
          ) : (
            <>
              <FormAvaliacao
                fornecedorId={emAvaliacao.id}
                ano={ano}
                reprovado={resumoAvaliar.reprovado}
                monitores={pessoas.monitores}
                usuarioId={ctx.userId}
                sugestao={sugerirCriterios(resumoAvaliar)}
                registroSugerido={registroSugerido(emAvaliacao, resumoAvaliar)}
              >
                <TabelaPenalidades itens={resumoAvaliar.itens} />
                <details className="rounded-xl border border-slate-200">
                  <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">Faltas por característica do RQ 1.2</summary>
                  <div className="overflow-x-auto">
                    <TabelaFaltas itens={resumoAvaliar.itens} />
                  </div>
                </details>
              </FormAvaliacao>
            </>
          )}
        </section>
      )}

      <section className="cartao overflow-x-auto p-0 sm:p-0">
        <div className="p-4 sm:p-5">
          <h2 className="text-lg font-semibold">Faltas dos fornecedores em {ano}</h2>
          <p className="text-sm text-slate-600">Contadas sozinhas a cada Entrada de MP. Ao chegar a {LIMITE_FALTAS} faltas na mesma característica, o fornecedor fica reprovado e a Entrada de MP deixa de aceitar cargas dele.</p>
        </div>
        {fornecedores.length ? (
          <table className="tabela">
            <thead>
              <tr>
                <th>Código</th>
                <th>Fornecedor</th>
                <th className="text-right">Entradas</th>
                <th className="text-right">Com falta</th>
                <th>Maior número de faltas</th>
                <th>Avaliação {ano}</th>
              </tr>
            </thead>
            <tbody>
              {fornecedores.map((f, i) => {
                const r = resumos[i];
                const pior = [...r.itens].sort((a, b) => b.faltas - a.faltas)[0];
                const s = SITUACAO[f.statusQualificacao];
                const av = doAno.get(f.id);
                return (
                  <tr key={f.id} className={r.reprovado ? "bg-red-50/60" : undefined}>
                    <td className="font-mono font-semibold">{codigoFicha(f.codigo)}</td>
                    <td>
                      <div className="font-medium">{f.razaoSocial}</div>
                      <span className={`mt-1 inline-block rounded px-1.5 py-0.5 text-xs font-semibold ${s.cls}`}>{s.rotulo}</span>
                    </td>
                    <td className="text-right">{r.entradas}</td>
                    <td className="text-right">{r.entradasComFalta}</td>
                    <td className="text-sm">
                      {pior && pior.faltas ? (
                        <>
                          <b className={pior.faltas >= LIMITE_FALTAS ? "text-red-700" : "text-amber-800"}>
                            {pior.faltas} de {LIMITE_FALTAS}
                          </b>{" "}
                          · {pior.rotulo}
                        </>
                      ) : (
                        <span className="text-slate-500">Nenhuma falta</span>
                      )}
                    </td>
                    <td>
                      {av ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${av.resultado === "APROVADO" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
                            nº {pad(av.numero)} · {av.resultado === "APROVADO" ? "Aprovado" : "Reprovado"}
                          </span>
                          {veArquivo && <Link href={`/avaliacao-fornecedores/${av.id}`} className="link text-sm">Ver</Link>}
                        </div>
                      ) : podeLancar ? (
                        <Link href={`/avaliacao-fornecedores?ano=${ano}&avaliar=${f.id}#avaliar`} className="rounded-lg bg-amber-500 px-2.5 py-1 text-sm font-semibold text-white hover:bg-amber-600">
                          Avaliar {ano}
                        </Link>
                      ) : (
                        <span className="text-sm text-slate-500">Não avaliado</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <Vazio>Nenhum fornecedor cadastrado.</Vazio>
        )}
      </section>

      {veArquivo ? (
        <section className="cartao overflow-x-auto p-0 sm:p-0">
          <div className="p-4 sm:p-5">
            <h2 className="text-lg font-semibold">Arquivo de Avaliações &amp; PDFs Registrados ({avaliacoes.length})</h2>
            <p className="text-sm text-slate-600">Mantidas por {ANOS_GUARDA_AVALIACAO} anos para consulta e reimpressão. Depois disso, são excluídas automaticamente.</p>
          </div>
          {avaliacoes.length ? (
            <table className="tabela">
              <thead>
                <tr>
                  <th>Nº</th>
                  <th>Data</th>
                  <th>Ano</th>
                  <th>Fornecedor</th>
                  <th>Resultado</th>
                  <th>Assinaturas</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {avaliacoes.map((a) => {
                  const ok = conferidas.has(a.id);
                  return (
                    <tr key={a.id}>
                      <td className="font-mono font-semibold">{pad(a.numero)}</td>
                      <td className="whitespace-nowrap">
                        {data(a.dataHora)}
                        <div className="text-xs text-slate-500">Arq. até {data(arquivadaAte(a.dataHora))}</div>
                      </td>
                      <td>{a.ano}</td>
                      <td>
                        {a.fornecedor.razaoSocial}
                        <div className="text-xs text-slate-500">{codigoFicha(a.fornecedor.codigo)}</div>
                      </td>
                      <td>
                        <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${a.resultado === "APROVADO" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
                          {a.resultado === "APROVADO" ? "Aprovado" : "Reprovado"}
                        </span>
                      </td>
                      <td>
                        {ok ? (
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-emerald-800">✓ Assinado</span>
                        ) : (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-amber-900">Falta RT</span>
                        )}
                        <div className="mt-1 text-xs text-slate-500">Monitor: {a.nome}</div>
                      </td>
                      <td>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link href={`/avaliacao-fornecedores/${a.id}`} className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm hover:bg-slate-50">Ver</Link>
                          {!ok && podeVerificar && (
                            <Link href={`/avaliacao-fornecedores/${a.id}#conferencia`} className="rounded-lg bg-amber-500 px-2.5 py-1 text-sm font-semibold text-white hover:bg-amber-600">Assinar</Link>
                          )}
                          <a href={`/api/avaliacao-fornecedores/${a.id}/pdf`} target="_blank" className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm hover:bg-slate-50">PDF</a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <Vazio>Nenhuma avaliação registrada.</Vazio>
          )}
        </section>
      ) : (
        <Alerta tipo="info">As avaliações já registradas só são vistas pelo Administrador/RT da fábrica, que confere e assina o Verificado por.</Alerta>
      )}
    </div>
  );
}
