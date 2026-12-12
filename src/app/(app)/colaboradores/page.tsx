import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { Alerta, Cabecalho, Vazio } from "@/components/ui";
import { data } from "@/lib/formato";
import { fichaArquivadaAte } from "@/lib/servicos/epi";
import { ExcluirColaborador, FormColaborador } from "./cadastro";

export const metadata = { title: "Cadastro de Colaboradores" };

/** POP 03 · Cadastro de colaboradores: usado na Ficha de Controle de EPI e Uniformes (RQ 3.2). */
export default async function Colaboradores({ searchParams }: { searchParams: Promise<{ editar?: string }> }) {
  const { editar } = await searchParams;
  const ctx = await exigirCtx();
  if (!pode(ctx, "operacao:registrar")) return <Alerta tipo="aviso">Seu perfil não cadastra colaboradores.</Alerta>;
  const todos = await prisma.colaborador.findMany({
    where: { tenantId: ctx.tenantId },
    include: { _count: { select: { fichas: { where: { excluidoEm: null } } } } },
    orderBy: { nome: "asc" },
  });
  const ativos = todos.filter((c) => !c.excluidoEm);
  const excluidos = todos.filter((c) => c.excluidoEm);
  const emEdicao = editar ? ativos.find((c) => c.id === editar) : null;
  const setores = [...new Set(ativos.map((c) => c.setor).filter((s): s is string => !!s))].sort();
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Cabecalho
        titulo="Cadastro de Colaboradores"
        subtitulo="POP 03 · Higiene e Saúde do Pessoal. O nome, o registro, o setor e a função entram sozinhos na Ficha de Controle de EPI e Uniformes (RQ 3.2)."
        acoes={<a href="/epi" className="btn-secundario">Ficha de EPI e Uniformes (RQ 3.2)</a>}
      />
      <FormColaborador key={emEdicao?.id ?? "novo"} editar={emEdicao} setores={setores} />
      <section className="cartao overflow-x-auto p-0 sm:p-0">
        <h2 className="p-4 font-semibold sm:p-5">Colaboradores da equipe ({ativos.length})</h2>
        {ativos.length === 0 ? (
          <div className="p-4"><Vazio>Nenhum colaborador cadastrado.</Vazio></div>
        ) : (
          <table className="tabela">
            <thead>
              <tr>
                <th>Nome</th>
                <th>Registro</th>
                <th>Setor</th>
                <th>Função</th>
                <th>Admissão</th>
                <th>Fichas</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {ativos.map((c) => (
                <tr key={c.id}>
                  <td className="font-medium">{c.nome}</td>
                  <td>{c.registro ?? "—"}</td>
                  <td>{c.setor ?? "—"}</td>
                  <td>{c.funcao ?? "—"}</td>
                  <td>{c.admissao ? c.admissao.split("-").reverse().join("/") : "—"}</td>
                  <td>{c._count.fichas}</td>
                  <td className="text-right whitespace-nowrap">
                    <div className="flex flex-wrap justify-end gap-3">
                      <a href={`/epi?colaborador=${c.id}`} className="text-sm font-medium text-marca-700">Nova ficha</a>
                      <a href={`/colaboradores?editar=${c.id}`} className="text-sm font-medium text-marca-700">Editar</a>
                      <ExcluirColaborador id={c.id} nome={c.nome} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {excluidos.length > 0 && (
        <details className="cartao">
          <summary className="cursor-pointer font-semibold">Colaboradores excluídos ({excluidos.length})</summary>
          <ul className="mt-3 space-y-1 text-sm text-slate-700">
            {excluidos.map((c) => (
              <li key={c.id}>
                <b>{c.nome}</b> · excluído em {data(c.excluidoEm!)} · {c.motivoExclusao} · {c._count.fichas} ficha(s) guardada(s) até {data(fichaArquivadaAte(c.excluidoEm)!)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
