import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ehAdminRt, pode } from "@/lib/permissions";
import { Alerta, Cabecalho, Vazio } from "@/components/ui";
import { assinaturasVigentes, assinantesDaEmpresa, codigoFicha, FICHA_RQ01 } from "@/lib/servicos/fornecedor";
import { FichaFornecedor, type FichaInicial } from "./ficha";
import { ExcluirFicha } from "./excluir";

export const metadata = { title: "Cadastro de Fornecedores" };

const SITUACAO: Record<string, { rotulo: string; cls: string }> = {
  APROVADO: { rotulo: "Homologado", cls: "bg-emerald-100 text-emerald-800" },
  EM_AVALIACAO: { rotulo: "Em avaliação", cls: "bg-amber-100 text-amber-900" },
  REPROVADO: { rotulo: "Reprovado", cls: "bg-red-100 text-red-800" },
};

export default async function Fornecedores({ searchParams }: { searchParams: Promise<{ editar?: string; salvo?: string; pdf?: string; q?: string }> }) {
  const { editar, salvo, pdf, q } = await searchParams;
  const ctx = await exigirCtx();
  // o Monitor preenche e assina a ficha; depois da assinatura do RT, só o RT altera
  const podeEditar = pode(ctx, "operacao:registrar");
  const podeAssinar = podeEditar;
  const busca = q?.trim() ?? "";
  const filtro: Prisma.FornecedorWhereInput = busca
    ? {
        OR: [
          { razaoSocial: { contains: busca, mode: "insensitive" } },
          { cnpj: { contains: busca } },
          { cidadeUf: { contains: busca, mode: "insensitive" } },
          { cep: { contains: busca } },
          ...(/^\d+$/.test(busca) ? [{ codigo: Number(busca) }] : []),
        ],
      }
    : {};
  const incluir = {
    materiasPrimas: { include: { materiaPrima: { select: { nomeComercial: true } } }, orderBy: { ordem: "asc" as const } },
    assinaturas: true,
    _count: { select: { lotes: { where: { excluidoEm: null } } } },
  };
  const [fornecedores, excluidos, total, mps, pessoas, ultimo, emEdicao] = await Promise.all([
    prisma.fornecedor.findMany({ where: { tenantId: ctx.tenantId, excluidoEm: null, ...filtro }, include: incluir, orderBy: { codigo: "asc" } }),
    prisma.fornecedor.findMany({ where: { tenantId: ctx.tenantId, excluidoEm: { not: null } }, include: incluir, orderBy: { codigo: "asc" } }),
    prisma.fornecedor.count({ where: { tenantId: ctx.tenantId, excluidoEm: null } }),
    prisma.materiaPrima.findMany({ where: { tenantId: ctx.tenantId, ativo: true }, orderBy: { nomeComercial: "asc" }, select: { id: true, nomeComercial: true } }),
    assinantesDaEmpresa(ctx.tenantId),
    prisma.fornecedor.aggregate({ where: { tenantId: ctx.tenantId }, _max: { codigo: true } }),
    editar
      ? prisma.fornecedor.findFirst({ where: { id: editar, tenantId: ctx.tenantId, excluidoEm: null }, include: { materiasPrimas: { orderBy: { ordem: "asc" } }, assinaturas: true } })
      : null,
  ]);

  let inicial: FichaInicial | null = null;
  if (emEdicao) {
    const v = assinaturasVigentes(emEdicao, emEdicao.assinaturas);
    const feita = (a: typeof v.monitorado) => (a ? { nome: a.nome, dataHora: a.dataHora.toISOString() } : null);
    inicial = {
      id: emEdicao.id,
      codigo: codigoFicha(emEdicao.codigo),
      razaoSocial: emEdicao.razaoSocial,
      cnpj: emEdicao.cnpj ?? "",
      endereco: emEdicao.endereco ?? "",
      numero: emEdicao.numero ?? "",
      cidadeUf: emEdicao.cidadeUf ?? "",
      cep: emEdicao.cep ?? "",
      email: emEdicao.email ?? "",
      telefone: emEdicao.telefone ?? "",
      situacao: emEdicao.statusQualificacao,
      observacoes: emEdicao.observacoes ?? "",
      produtos: emEdicao.materiasPrimas.map((m) => ({ materiaPrimaId: m.materiaPrimaId, registroMapa: m.registroMapa ?? "" })),
      monitorado: feita(v.monitorado),
      verificado: feita(v.verificado),
    };
  }
  const salvoF = salvo ? [...fornecedores, ...excluidos].find((f) => f.id === salvo) : null;
  const dataPop = FICHA_RQ01.dataPop.split("-").reverse().join("/");
  const mostrarForm = inicial ? podeAssinar : podeEditar;

  const tabela = (lista: typeof fornecedores, arquivo: boolean) => (
    <table className="tabela">
      <thead>
        <tr>
          <th>Código</th>
          <th>Nome da empresa</th>
          <th>CNPJ/CPF</th>
          <th>Cidade / CEP</th>
          <th>Produtos / Reg. MAPA</th>
          <th className="text-right">Entradas</th>
          <th>Assinaturas</th>
          {!arquivo && <th>Ações</th>}
        </tr>
      </thead>
      <tbody>
        {lista.map((f) => {
          const v = assinaturasVigentes(f, f.assinaturas);
          const completa = !!(v.monitorado && v.verificado);
          const s = SITUACAO[f.statusQualificacao];
          return (
            <tr key={f.id}>
              <td className="font-mono font-semibold">{codigoFicha(f.codigo)}</td>
              <td>
                <div className="font-medium">{f.razaoSocial}</div>
                <span className={`mt-1 inline-block rounded px-1.5 py-0.5 text-xs font-semibold ${s.cls}`}>{s.rotulo}</span>
              </td>
              <td className="whitespace-nowrap">{f.cnpj ?? "—"}</td>
              <td>
                {f.cidadeUf ?? "—"}
                {f.cep && <div className="text-xs text-slate-500">CEP {f.cep}</div>}
              </td>
              <td className="text-sm">
                {f.materiasPrimas.length
                  ? f.materiasPrimas.map((m) => (
                      <div key={m.materiaPrimaId}>
                        {m.materiaPrima.nomeComercial} <span className="text-xs text-slate-500">· {m.registroMapa ?? "sem registro"}</span>
                      </div>
                    ))
                  : "—"}
              </td>
              <td className="text-right">{f._count.lotes}</td>
              <td>
                {completa ? (
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-emerald-800">✓ Assinado</span>
                ) : (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-amber-900">
                    Falta {[!v.monitorado && "Monitor", !v.verificado && "RT"].filter(Boolean).join(" e ")}
                  </span>
                )}
              </td>
              {!arquivo && (
                <td>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!completa && podeAssinar && (
                      <Link href={`/fornecedores?editar=${f.id}#assinaturas`} className="rounded-lg bg-amber-500 px-2.5 py-1 text-sm font-semibold text-white hover:bg-amber-600">Assinar</Link>
                    )}
                    <a href={`/api/fornecedores/fichas?id=${f.id}`} target="_blank" className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm hover:bg-slate-50">PDF</a>
                    {podeEditar && (!v.verificado || ehAdminRt(ctx)) && <Link href={`/fornecedores?editar=${f.id}#ficha`} className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm hover:bg-slate-50">Editar</Link>}
                    {(v.verificado ? ehAdminRt(ctx) : podeEditar) && <ExcluirFicha id={f.id} assinadaRt={!!v.verificado} />}
                  </div>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Cabecalho
        titulo="Cadastro de Fornecedores (RQ 01)"
        subtitulo="Ficha cadastral oficial conforme modelo POP (Código, Endereço, Cidade/CEP, Contatos, Produtos e Nº Registro no MAPA), assinatura eletrônica dupla e arquivo permanente."
        acoes={
          <div className="flex flex-wrap gap-2">
            <a href={inicial ? `/api/fornecedores/fichas?id=${inicial.id}` : "/api/fornecedores/fichas?modelo=1"} target="_blank" className="btn-secundario">Pré-visualizar Ficha PDF</a>
            <a href="/api/fornecedores/fichas" target="_blank" className="btn-primario">Imprimir Todas as Fichas ({total})</a>
          </div>
        }
      />

      {salvoF && (
        <Alerta tipo="sucesso">
          Ficha {codigoFicha(salvoF.codigo)} ({salvoF.razaoSocial}) salva.{" "}
          {pdf && (
            <a href={`/api/fornecedores/fichas?id=${salvoF.id}`} target="_blank" className="font-semibold underline">Abrir o PDF do RQ 01</a>
          )}
        </Alerta>
      )}
      {editar && !emEdicao && <Alerta>Fornecedor não encontrado ou já excluído.</Alerta>}

      {mostrarForm && (
        <FichaFornecedor
          key={inicial?.id ?? "nova"}
          inicial={inicial}
          proximoCodigo={codigoFicha((ultimo._max.codigo ?? 0) + 1)}
          mps={mps.map((m) => ({ id: m.id, nome: m.nomeComercial }))}
          monitores={pessoas.monitores}
          rts={pessoas.rts}
          usuarioId={ctx.userId}
          podeEditar={podeEditar && (!inicial?.verificado || ehAdminRt(ctx))}
          registro={`${FICHA_RQ01.codigo} • Rev. ${String(FICHA_RQ01.revisao).padStart(2, "0")} • Data POP: ${dataPop}`}
        />
      )}

      <section className="cartao overflow-x-auto p-0 sm:p-0">
        <div className="flex flex-wrap items-end justify-between gap-3 p-4 sm:p-5">
          <div>
            <h2 className="text-lg font-semibold">Fornecedores Arquivados ({fornecedores.length})</h2>
            <p className="text-sm text-slate-600">
              Permanecem arquivados permanentemente no sistema — a exclusão é permitida somente de forma manual quando não utilizar mais o fornecedor.
            </p>
          </div>
          <form className="flex gap-2" action="/fornecedores">
            <input name="q" defaultValue={busca} placeholder="Buscar código, empresa, CNPJ, cidade…" className="campo w-64" aria-label="Buscar fornecedor" />
            {busca && <a href="/fornecedores" className="btn-secundario">Limpar</a>}
          </form>
        </div>
        {fornecedores.length ? tabela(fornecedores, false) : <Vazio>{busca ? "Nenhum fornecedor encontrado." : "Nenhum fornecedor cadastrado."}</Vazio>}
      </section>

      {excluidos.length > 0 && (
        <details className="cartao overflow-x-auto">
          <summary className="cursor-pointer font-semibold">Fornecedores excluídos ({excluidos.length})</summary>
          <p className="my-2 text-sm text-slate-600">Continuam guardados para consulta e auditoria. As entradas já lançadas deles seguem na rastreabilidade.</p>
          {tabela(excluidos, true)}
        </details>
      )}
    </div>
  );
}
