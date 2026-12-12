import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { GRUPOS_MATRIZ, celulaVermelha, matrizDaEmpresa, podeEditarMatriz } from "@/lib/servicos/matriz";
import { Cabecalho } from "@/components/ui";
import { dataHora } from "@/lib/formato";
import { EditorMatriz } from "./editor";

export const metadata = { title: "PL 01 · Matriz de Sensibilidade" };

/** PL 01 / POP 05 — Matriz de Sensibilidade: todos consultam; só o Responsável Técnico altera. */
export default async function MatrizSensibilidade() {
  const ctx = await exigirCtx();
  const editar = podeEditarMatriz(ctx);
  const [{ itens, revisao, tipos }, produtos] = await Promise.all([
    matrizDaEmpresa(ctx.tenantId),
    editar ? prisma.produto.findMany({ where: { tenantId: ctx.tenantId, ativo: true }, select: { id: true, codigo: true, nome: true }, orderBy: { nome: "asc" } }) : [],
  ]);
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Cabecalho
        titulo="PL 01 · Matriz de Sensibilidade"
        subtitulo={`POP 05 · Sentido fixo da ordem de produção. ${revisao ? `Revisão ${String(revisao.revisao).padStart(2, "0")} de ${dataHora(revisao.dataHora)} por ${revisao.userNome}.` : "Ainda sem revisão salva."}`}
        acoes={<a href="/api/matriz/pdf" target="_blank" className="btn-primario">Imprimir PL 01 (PDF)</a>}
      />
      <section className="cartao overflow-x-auto">
        <table className="border-collapse text-xs">
          <thead>
            <tr>
              <th className="border border-slate-400 bg-lime-300 px-2 py-1 text-left">Sentido fixo da ordem de produção</th>
              <th className="border border-slate-400 bg-lime-300 px-1">Ordem</th>
              {itens.map((c, j) => (
                <th key={c.produtoId} className="w-7 border border-slate-400 px-1" style={{ background: GRUPOS_MATRIZ[c.grupo - 1].cor }}>{j + 1}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {itens.map((l, i) => (
              <tr key={l.produtoId}>
                <td className="border border-slate-400 px-2 py-1 font-semibold whitespace-nowrap" style={{ background: GRUPOS_MATRIZ[l.grupo - 1].cor }}>
                  G{l.grupo} · {l.nome}
                  {l.flushing && <span className="ml-1 font-normal text-slate-700">· {l.flushing}</span>}
                </td>
                <td className="border border-slate-400 px-1 text-center" style={{ background: GRUPOS_MATRIZ[l.grupo - 1].cor }}>{i + 1}º</td>
                {itens.map((c) => (
                  <td key={c.produtoId} className="border border-slate-500" style={{ background: celulaVermelha(l.grupo, c.grupo) ? "#E8413A" : "#00B050" }} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!itens.length && <p className="text-sm text-slate-500">Nenhum produto na matriz.</p>}
        <div className="mt-3 space-y-1 text-xs text-slate-700">
          <p><span className="mr-1 inline-block h-3 w-6 align-middle" style={{ background: "#00B050" }} /> Verde: na sequência fixa não precisa de limpeza prévia ao mudar de grupo.</p>
          <p><span className="mr-1 inline-block h-3 w-6 align-middle" style={{ background: "#E8413A" }} /> Vermelho: se inverter a sequência (de um grupo maior para um menor), precisa da limpeza prévia (flushing).</p>
          {GRUPOS_MATRIZ.map((g) => (
            <p key={g.grupo}><span className="mr-1 inline-block w-16 text-center align-middle font-semibold" style={{ background: g.cor }}>GRUPO {g.grupo}</span> {g.descricao}</p>
          ))}
        </div>
      </section>
      {editar && (
        <EditorMatriz
          inicial={itens.map((i) => ({ produtoId: i.produtoId, nome: `${i.codigo} · ${i.nome}`, grupo: i.grupo, tipoFlushingId: i.tipoFlushingId }))}
          produtos={produtos.map((p) => ({ id: p.id, nome: `${p.codigo} · ${p.nome}` }))}
          tipos={tipos.map((t) => ({ id: t.id, nome: t.nome, codigo: t.codigo, ativo: t.ativo }))}
        />
      )}
    </div>
  );
}
