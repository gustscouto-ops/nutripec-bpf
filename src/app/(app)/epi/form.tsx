"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alerta, Campo } from "@/components/ui";
import { AssinaturasControle, type Pessoa } from "@/components/assinaturas-controle";
import { acaoCorrigirFichaEpi, acaoRegistrarFichaEpi } from "./actions";

export type ColaboradorOpcao = { id: string; nome: string; registro: string | null; setor: string | null; funcao: string | null };
type Item = { motivo: string; quantidade: string; data: string; tipo: "EPI" | "UNIFORME"; equipamento: string; ca: string };
export type EdicaoFicha = { id: string; numero: string; data: string; itens: { motivo: string; quantidade: number; data: string; tipo: "EPI" | "UNIFORME"; equipamento: string; ca: string | null }[]; observacoes: string; colaborador: ColaboradorOpcao; liberacao?: { nome: string; motivo: string } | null; temAnexo: boolean };

const novoItem = (data: string, tipo: Item["tipo"] = "EPI"): Item => ({ motivo: "Admissão", quantidade: "1", data, tipo, equipamento: "", ca: "" });

/** Formulário da Ficha de Controle de EPI e Uniformes (RQ 3.2): colaborador do cadastro + linhas de entrega. */
export function FormFichaEpi({
  colaboradores,
  inicial,
  hoje,
  motivos,
  sugestoes,
  monitores,
  usuarioId,
  edicao,
}: {
  colaboradores: ColaboradorOpcao[];
  inicial?: string;
  hoje: string;
  motivos: readonly string[];
  sugestoes: { epi: string[]; uniforme: string[] };
  monitores: Pessoa[];
  usuarioId: string;
  edicao?: EdicaoFicha;
}) {
  const router = useRouter();
  const [colaboradorId, setColaboradorId] = useState(edicao?.colaborador.id ?? inicial ?? "");
  const [data, setData] = useState(edicao?.data ?? hoje);
  const [itens, setItens] = useState<Item[]>(
    edicao ? edicao.itens.map((i) => ({ ...i, quantidade: String(i.quantidade), ca: i.ca ?? "" })) : [novoItem(hoje), novoItem(hoje, "UNIFORME")],
  );
  const [observacoes, setObservacoes] = useState(edicao?.observacoes ?? "");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const col = edicao?.colaborador ?? colaboradores.find((c) => c.id === colaboradorId);
  const muda = (i: number, k: keyof Item, v: string) => setItens(itens.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const totais = useMemo(() => ({ epi: itens.filter((i) => i.tipo === "EPI").length, uniforme: itens.filter((i) => i.tipo === "UNIFORME").length }), [itens]);

  function registrar(monitorId: string, senha: string, gerarPdf: boolean) {
    setErro(null);
    if (!colaboradorId) return setErro("Escolha o colaborador.");
    if (edicao && motivo.trim().length < 5) return setErro("Escreva o motivo da alteração.");
    if (!senha) return setErro("Digite a senha de quem assina o Monitorado por.");
    const fd = new FormData();
    fd.set("senha", senha);
    fd.set("monitorUserId", monitorId);
    const linhas = itens.map((i) => ({ ...i, quantidade: Number(i.quantidade), ca: i.ca.trim() || null }));
    fd.set("dados", JSON.stringify(edicao ? { id: edicao.id, data, itens: linhas, observacoes, motivo } : { colaboradorId, data, itens: linhas, observacoes }));
    const aba = gerarPdf ? window.open("", "_blank") : null;
    iniciar(async () => {
      const r = edicao ? await acaoCorrigirFichaEpi(fd) : await acaoRegistrarFichaEpi(fd);
      if (!r.ok) {
        aba?.close();
        return setErro(r.erro);
      }
      const id = (r.dados as { id: string }).id;
      if (aba) aba.location.href = `/api/epi/${id}/pdf`;
      router.push(edicao ? `/epi?alterado=${id}` : `/epi?salvo=${id}`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {edicao?.liberacao && (
        <Alerta tipo="info">
          Liberado para correção por <b>{edicao.liberacao.nome}</b>: {edicao.liberacao.motivo}
        </Alerta>
      )}
      <section className="cartao space-y-4">
        <div className="grid gap-3 sm:grid-cols-6">
          <div className="sm:col-span-4">
            <Campo rotulo="Colaborador *">
              {edicao ? (
                <div className="campo bg-slate-50">{edicao.colaborador.nome}</div>
              ) : (
                <select value={colaboradorId} onChange={(e) => setColaboradorId(e.target.value)} className="campo">
                  <option value="">Escolha no cadastro…</option>
                  {colaboradores.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                      {c.setor ? ` · ${c.setor}` : ""}
                    </option>
                  ))}
                </select>
              )}
            </Campo>
            {!edicao && (
              <a href="/colaboradores" className="mt-1 inline-block text-sm font-medium text-marca-700">
                + Cadastrar colaborador
              </a>
            )}
          </div>
          <div className="sm:col-span-2">
            <Campo rotulo="Data da ficha">
              <input type="date" value={data} max={hoje} onChange={(e) => setData(e.target.value)} className="campo" />
            </Campo>
          </div>
        </div>
        {col && (
          <div className="grid gap-2 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-3">
            <div><span className="text-slate-500">Registro:</span> {col.registro ?? "—"}</div>
            <div><span className="text-slate-500">Setor:</span> {col.setor ?? "—"}</div>
            <div><span className="text-slate-500">Função:</span> {col.funcao ?? "—"}</div>
          </div>
        )}
      </section>

      <section className="cartao space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Entregas de EPI e uniformes</h2>
          <span className="text-sm text-slate-500">{totais.epi} EPI · {totais.uniforme} uniforme</span>
        </div>
        <datalist id="sug-epi">{sugestoes.epi.map((s) => <option key={s} value={s} />)}</datalist>
        <datalist id="sug-uniforme">{sugestoes.uniforme.map((s) => <option key={s} value={s} />)}</datalist>
        <ol className="space-y-3">
          {itens.map((it, i) => (
            <li key={i} className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-12">
              <div className="flex items-center gap-1 sm:col-span-3">
                {(["EPI", "UNIFORME"] as const).map((tp) => (
                  <button key={tp} type="button" onClick={() => muda(i, "tipo", tp)} className={`rounded-md px-3 py-2 text-sm font-semibold ring-1 ${it.tipo === tp ? "bg-marca-600 text-white ring-marca-600" : "bg-white text-slate-700 ring-slate-300"}`}>
                    {tp === "EPI" ? "EPI" : "Uniforme"}
                  </button>
                ))}
              </div>
              <input value={it.equipamento} onChange={(e) => muda(i, "equipamento", e.target.value)} list={it.tipo === "EPI" ? "sug-epi" : "sug-uniforme"} placeholder={it.tipo === "EPI" ? "Equipamento (ex.: protetor auricular)" : "Peça (ex.: camisa, calça, touca)"} className="campo sm:col-span-5" aria-label="Tipo de equipamento" />
              <input value={it.ca} onChange={(e) => muda(i, "ca", e.target.value)} placeholder={it.tipo === "EPI" ? "CA *" : "CA (não se aplica)"} disabled={it.tipo === "UNIFORME"} className="campo sm:col-span-2" aria-label="CA" />
              <input type="number" min={1} value={it.quantidade} onChange={(e) => muda(i, "quantidade", e.target.value)} className="campo sm:col-span-2" aria-label="Quantidade" />
              <select value={it.motivo} onChange={(e) => muda(i, "motivo", e.target.value)} className="campo sm:col-span-4" aria-label="Motivo">
                {motivos.map((m) => <option key={m}>{m}</option>)}
              </select>
              <input type="date" value={it.data} max={hoje} onChange={(e) => muda(i, "data", e.target.value)} className="campo sm:col-span-3" aria-label="Data da entrega" />
              <div className="flex items-center justify-end sm:col-span-5">
                <button type="button" onClick={() => setItens(itens.filter((_, j) => j !== i))} className="text-sm font-medium text-red-600" disabled={itens.length === 1}>
                  Remover linha
                </button>
              </div>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setItens([...itens, novoItem(data)])} className="btn-secundario">+ EPI</button>
          <button type="button" onClick={() => setItens([...itens, novoItem(data, "UNIFORME")])} className="btn-secundario">+ Uniforme</button>
        </div>
        <Campo rotulo="Observações">
          <textarea value={observacoes} onChange={(e) => setObservacoes(e.target.value)} rows={2} className="campo" />
        </Campo>
        {edicao && (
          <Campo rotulo="Motivo da alteração *">
            <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} className="campo" placeholder="O que foi corrigido e por quê" />
          </Campo>
        )}
        {edicao?.temAnexo && <Alerta tipo="aviso">Se as entregas mudarem, o anexo assinado sai da ficha: imprima de novo, colha a assinatura do colaborador e anexe.</Alerta>}
      </section>

      {erro && <Alerta>{erro}</Alerta>}
      <AssinaturasControle
        codigo="RQ 3.2"
        monitores={monitores}
        usuarioId={usuarioId}
        pendente={pendente}
        onRegistrar={registrar}
        rotulos={edicao ? ["Salvar alteração", "Salvar e imprimir"] : ["Registrar", "Registrar e imprimir para assinatura"]}
        cancelar={edicao ? `/epi/${edicao.id}` : undefined}
      />
    </div>
  );
}
