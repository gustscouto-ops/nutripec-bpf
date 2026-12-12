"use client";
import { useState } from "react";

export type PessoaParticipante = { nome: string; detalhe?: string | null };

/**
 * Escolha dos participantes do treinamento (RQ 3.3): colaboradores do cadastro, monitores da qualidade
 * e pessoas incluídas na hora (ex.: visitante, terceirizado). O valor é um nome por linha.
 */
export function Participantes({
  valor,
  onChange,
  colaboradores,
  monitores,
  erro,
}: {
  valor: string;
  onChange: (v: string) => void;
  colaboradores: PessoaParticipante[];
  monitores: PessoaParticipante[];
  erro?: string;
}) {
  const nomes = valor.split("\n").map((n) => n.trim()).filter(Boolean);
  const tem = (n: string) => nomes.some((x) => x.toLowerCase() === n.toLowerCase());
  const [novo, setNovo] = useState("");
  const muda = (lista: string[]) => onChange(lista.join("\n"));
  const alterna = (n: string) => muda(tem(n) ? nomes.filter((x) => x.toLowerCase() !== n.toLowerCase()) : [...nomes, n]);
  const cadastrados = new Set([...colaboradores, ...monitores].map((p) => p.nome.toLowerCase()));
  const avulsos = nomes.filter((n) => !cadastrados.has(n.toLowerCase()));
  const incluir = () => {
    const n = novo.trim().replace(/\s+/g, " ");
    if (n.length >= 3 && !tem(n)) muda([...nomes, n]);
    setNovo("");
  };
  const grupo = (titulo: string, pessoas: PessoaParticipante[]) =>
    pessoas.length > 0 && (
      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="text-xs font-bold tracking-wide text-slate-500 uppercase">{titulo}</span>
          <button type="button" className="text-xs font-medium text-marca-700" onClick={() => muda([...nomes, ...pessoas.map((p) => p.nome).filter((n) => !tem(n))])}>
            Marcar todos
          </button>
        </div>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {pessoas.map((p) => (
            <label key={p.nome} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${tem(p.nome) ? "border-marca-500 bg-marca-50" : "border-slate-200"}`}>
              <input type="checkbox" checked={tem(p.nome)} onChange={() => alterna(p.nome)} />
              <span className="font-medium">{p.nome}</span>
              {p.detalhe && <span className="text-xs text-slate-500">{p.detalhe}</span>}
            </label>
          ))}
        </div>
      </div>
    );
  return (
    <section className={`cartao space-y-4 ${erro ? "ring-2 ring-red-300" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Participantes *</h2>
        <span className="text-sm text-slate-500">{nomes.length} selecionado(s)</span>
      </div>
      {grupo("Colaboradores do cadastro", colaboradores)}
      {grupo("Monitores e equipe da qualidade", monitores)}
      <div>
        <div className="mb-1 text-xs font-bold tracking-wide text-slate-500 uppercase">Incluir outra pessoa</div>
        <div className="flex gap-2">
          <input
            value={novo}
            onChange={(e) => setNovo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                incluir();
              }
            }}
            placeholder="Nome completo (ex.: visitante, terceirizado)"
            className="campo"
          />
          <button type="button" onClick={incluir} className="btn-secundario whitespace-nowrap">+ Incluir</button>
        </div>
        {avulsos.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {avulsos.map((n) => (
              <span key={n} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-sm">
                {n}
                <button type="button" onClick={() => alterna(n)} className="font-bold text-red-600" aria-label={`Tirar ${n}`}>×</button>
              </span>
            ))}
          </div>
        )}
        <a href="/colaboradores" target="_blank" className="mt-1 inline-block text-sm font-medium text-marca-700">Cadastrar colaborador</a>
      </div>
      {erro && <p className="text-sm text-red-600">Escolha pelo menos um participante.</p>}
    </section>
  );
}
