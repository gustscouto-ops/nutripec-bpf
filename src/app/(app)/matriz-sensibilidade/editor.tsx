"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alerta, Campo } from "@/components/ui";
import { acaoSalvarMatriz, acaoSalvarTipoFlushing } from "./actions";

type Linha = { produtoId: string; nome: string; grupo: number; tipoFlushingId: string | null };
type Tipo = { id: string; nome: string; codigo: string; ativo: boolean };

/** Editor do PL 01 (só o RT): produtos, grupos, ordem e flushing; tipos de flushing com código do lote. */
export function EditorMatriz({ inicial, produtos, tipos }: { inicial: Linha[]; produtos: { id: string; nome: string }[]; tipos: Tipo[] }) {
  const router = useRouter();
  const [linhas, setLinhas] = useState<Linha[]>(inicial);
  const [novo, setNovo] = useState({ produtoId: "", grupo: 1 });
  const [motivo, setMotivo] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [pendente, iniciar] = useTransition();
  const fora = produtos.filter((p) => !linhas.some((l) => l.produtoId === p.id));
  const ordenadas = linhas.map((l, i) => ({ l, i })).sort((a, b) => a.l.grupo - b.l.grupo || a.i - b.i).map(({ l }) => l);

  const mudar = (id: string, c: Partial<Linha>) => setLinhas(linhas.map((l) => (l.produtoId === id ? { ...l, ...c } : l)));
  const mover = (id: string, d: number) => {
    const lista = [...ordenadas];
    const i = lista.findIndex((l) => l.produtoId === id);
    const j = i + d;
    if (j < 0 || j >= lista.length || lista[j].grupo !== lista[i].grupo) return;
    [lista[i], lista[j]] = [lista[j], lista[i]];
    setLinhas(lista);
  };

  return (
    <>
      <section className="cartao space-y-3">
        <h2 className="font-semibold">Alterar o PL 01 (somente o Responsável Técnico)</h2>
        <p className="text-sm text-slate-600">A ordem segue os grupos (1 → 3). Dentro do grupo, use ▲ ▼. O flushing é o tipo de limpeza feita depois do produto quando a sequência volta para um grupo menor; o código entra no lote do flushing.</p>
        <div className="overflow-x-auto">
          <table className="tabela">
            <thead>
              <tr><th>Ordem</th><th>Produto</th><th>Grupo</th><th>Flushing depois dele</th><th></th></tr>
            </thead>
            <tbody>
              {ordenadas.map((l, i) => (
                <tr key={l.produtoId}>
                  <td className="font-semibold">{i + 1}º</td>
                  <td>{l.nome}</td>
                  <td>
                    <select value={l.grupo} onChange={(e) => mudar(l.produtoId, { grupo: Number(e.target.value) })} className="campo w-32">
                      {[1, 2, 3].map((g) => <option key={g} value={g}>Grupo {g}</option>)}
                    </select>
                  </td>
                  <td>
                    <select value={l.tipoFlushingId ?? ""} onChange={(e) => mudar(l.produtoId, { tipoFlushingId: e.target.value || null })} className="campo">
                      <option value="">—</option>
                      {tipos.filter((t) => t.ativo || t.id === l.tipoFlushingId).map((t) => <option key={t.id} value={t.id}>{t.nome} ({t.codigo})</option>)}
                    </select>
                  </td>
                  <td className="whitespace-nowrap">
                    <button type="button" onClick={() => mover(l.produtoId, -1)} className="px-1 text-slate-500" aria-label="Subir">▲</button>
                    <button type="button" onClick={() => mover(l.produtoId, 1)} className="px-1 text-slate-500" aria-label="Descer">▼</button>
                    <button type="button" onClick={() => setLinhas(linhas.filter((x) => x.produtoId !== l.produtoId))} className="px-1 text-red-600" aria-label="Retirar">✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Campo rotulo="Incluir produto">
            <select value={novo.produtoId} onChange={(e) => setNovo({ ...novo, produtoId: e.target.value })} className="campo min-w-64">
              <option value="">Selecione um produto cadastrado…</option>
              {fora.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select>
          </Campo>
          <Campo rotulo="Grupo">
            <select value={novo.grupo} onChange={(e) => setNovo({ ...novo, grupo: Number(e.target.value) })} className="campo w-32">
              {[1, 2, 3].map((g) => <option key={g} value={g}>Grupo {g}</option>)}
            </select>
          </Campo>
          <button
            type="button"
            className="btn-secundario"
            disabled={!novo.produtoId}
            onClick={() => {
              const p = produtos.find((x) => x.id === novo.produtoId)!;
              setLinhas([...linhas, { produtoId: p.id, nome: p.nome, grupo: novo.grupo, tipoFlushingId: null }]);
              setNovo({ produtoId: "", grupo: novo.grupo });
            }}
          >
            + Incluir
          </button>
        </div>
        <Campo rotulo="Motivo da alteração (vai para o histórico de revisões)">
          <input value={motivo} onChange={(e) => setMotivo(e.target.value)} className="campo" placeholder="Ex.: inclusão da Ração TopLac 24 AE" />
        </Campo>
        {msg && <Alerta tipo={msg.ok ? "sucesso" : "erro"}>{msg.texto}</Alerta>}
        <button
          type="button"
          className="btn-primario"
          disabled={pendente}
          onClick={() =>
            iniciar(async () => {
              const r = await acaoSalvarMatriz(ordenadas.map((l) => ({ produtoId: l.produtoId, grupo: l.grupo, tipoFlushingId: l.tipoFlushingId })), motivo);
              setMsg(r.ok ? { ok: true, texto: r.mensagem ?? "Salvo." } : { ok: false, texto: r.erro });
              if (r.ok) {
                setMotivo("");
                router.refresh();
              }
            })
          }
        >
          {pendente ? "Salvando…" : "Salvar nova revisão do PL 01"}
        </button>
      </section>
      <TiposFlushing tipos={tipos} />
    </>
  );
}

function TiposFlushing({ tipos }: { tipos: Tipo[] }) {
  const router = useRouter();
  const [novo, setNovo] = useState({ nome: "", codigo: "" });
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const salvar = (input: { id?: string; nome: string; codigo: string; ativo?: boolean }, limpar = false) =>
    iniciar(async () => {
      setErro(null);
      const r = await acaoSalvarTipoFlushing(input);
      if (!r.ok) return setErro(r.erro);
      if (limpar) setNovo({ nome: "", codigo: "" });
      router.refresh();
    });
  return (
    <section className="cartao space-y-3">
      <h2 className="font-semibold">Tipos de flushing</h2>
      <p className="text-sm text-slate-600">O lote do flushing é formado automaticamente: código + nº da ordem + data de fabricação (ex.: FLBO-03-191126).</p>
      <ul className="divide-y divide-slate-100 text-sm">
        {tipos.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className={t.ativo ? "" : "text-slate-400 line-through"}>
              <b className="font-mono">{t.codigo}</b> · {t.nome}
            </span>
            <button type="button" className="text-xs font-medium text-marca-700" disabled={pendente} onClick={() => salvar({ id: t.id, nome: t.nome, codigo: t.codigo, ativo: !t.ativo })}>
              {t.ativo ? "Desativar" : "Reativar"}
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-2">
        <Campo rotulo="Nome"><input value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} className="campo" placeholder="Ex.: Flushing Suínos" /></Campo>
        <Campo rotulo="Código"><input value={novo.codigo} onChange={(e) => setNovo({ ...novo, codigo: e.target.value.toUpperCase() })} className="campo w-28 font-mono" placeholder="FLSU" maxLength={6} /></Campo>
        <button type="button" className="btn-secundario" disabled={pendente || !novo.nome || !novo.codigo} onClick={() => salvar(novo, true)}>+ Cadastrar flushing</button>
      </div>
      {erro && <Alerta tipo="erro">{erro}</Alerta>}
    </section>
  );
}
