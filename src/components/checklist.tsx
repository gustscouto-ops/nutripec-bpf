"use client";
import { faixaDoCampo, respostaNaoConforme, type CampoRq, type Limites, type Respostas } from "@/lib/rq/campos";

/** Renderiza qualquer RQ a partir da definição de campos (motor de formulários). */
export function Checklist({
  campos,
  respostas,
  onChange,
  limites,
  erros,
  rotulos = ["Conforme", "Não conforme", "N/A"],
  ncNasObservacoes,
  compacto,
}: {
  campos: CampoRq[];
  respostas: Respostas;
  onChange: (r: Respostas) => void;
  limites?: Limites;
  erros?: Record<string, string>;
  /** Texto dos botões C / NC / NA (ex.: SIM / NÃO / N.A na ficha de entrada). */
  rotulos?: [string, string, string];
  /** A não conformidade é descrita uma vez em Observações (ficha de entrada), sem caixas por item. */
  ncNasObservacoes?: boolean;
  /** Botões pequenos na frente de cada pergunta (lista de avaliação da ficha de entrada). */
  compacto?: boolean;
}) {
  const set = (id: string, patch: Partial<Respostas[string]>) => onChange({ ...respostas, [id]: { ...respostas[id], ...patch } });

  return (
    <ol className={compacto ? "divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white" : "space-y-3"}>
      {campos.map((c, i) => {
        const r = respostas[c.id] ?? {};
        const nc = respostaNaoConforme(c, r, limites);
        const faixa = faixaDoCampo(c, limites);
        const erro = erros?.[c.id];
        return (
          <li
            key={c.id}
            className={
              compacto
                ? `flex flex-wrap items-center justify-between gap-2 px-3 py-2 ${nc ? "bg-red-50" : erro ? "bg-amber-50" : ""}`
                : `rounded-xl border bg-white p-3 sm:p-4 ${nc ? "border-red-400 bg-red-50/40" : erro ? "border-amber-400" : "border-slate-200"}`
            }
          >
            <div className={compacto ? "flex min-w-0 flex-1 basis-64 gap-2 text-sm font-medium" : "mb-2 flex gap-2 font-medium"}>
              <span className={compacto ? "w-5 shrink-0 text-slate-400 tabular-nums" : "text-slate-400"}>{compacto ? String(i + 1).padStart(2, "0") : `${i + 1}.`}</span>
              <span>{c.rotulo}</span>
            </div>

            {c.tipo === "conformidade" && (
              <div className={compacto ? "ml-auto flex shrink-0 gap-1.5" : `grid ${c.semNa ? "grid-cols-2" : "grid-cols-3"} gap-2`}>
                {(
                  [
                    ["C", rotulos[0], "bg-emerald-600 text-white border-emerald-600"],
                    ["NC", rotulos[1], "bg-red-600 text-white border-red-600"],
                    ["NA", rotulos[2], "bg-slate-600 text-white border-slate-600"],
                  ] as const
                )
                  .filter(([v]) => !(c.semNa && v === "NA"))
                  .map(([v, rot, ativo]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => set(c.id, { valor: v })}
                    className={`${compacto ? "h-8 w-14 text-xs" : "min-h-12 px-2 text-sm"} rounded-lg border-2 font-semibold transition ${r.valor === v ? ativo : "border-slate-200 bg-white text-slate-700 hover:border-slate-400"}`}
                  >
                    {c.semNa ? { C: "SIM", NC: "NÃO", NA: rot }[v] : rot}
                  </button>
                ))}
              </div>
            )}

            {c.tipo === "numerico" && (
              <div className="flex items-center gap-2">
                <input
                  inputMode="decimal"
                  value={r.valor === undefined || r.valor === null ? "" : String(r.valor)}
                  onChange={(e) => set(c.id, { valor: e.target.value.replace(",", ".") })}
                  className="campo max-w-40 text-lg tabular-nums"
                />
                <span className="text-slate-600">{c.unidade}</span>
                <span className="text-xs text-slate-500">
                  {faixa.min !== undefined && faixa.max !== undefined && faixa.max !== null
                    ? `faixa ${faixa.min} a ${faixa.max}`
                    : faixa.max !== undefined && faixa.max !== null
                      ? `máx. ${faixa.max}`
                      : faixa.min !== undefined
                        ? `mín. ${faixa.min}`
                        : ""}
                </span>
              </div>
            )}

            {c.tipo === "texto" && (
              <textarea value={String(r.valor ?? "")} onChange={(e) => set(c.id, { valor: e.target.value })} rows={2} className="campo" />
            )}

            {c.observacao && (
              <input
                value={r.observacao ?? ""}
                onChange={(e) => set(c.id, { observacao: e.target.value })}
                placeholder="Observação (opcional)"
                aria-label={`Observação do item ${i + 1}`}
                className={`campo ${compacto ? "basis-full py-1.5 text-sm" : "mt-2"}`}
              />
            )}

            {nc && !ncNasObservacoes && (
              <div className={`grid gap-2 sm:grid-cols-2 ${compacto ? "basis-full" : "mt-3"}`}>
                <label>
                  <span className="rotulo text-red-800">Descreva o ocorrido *</span>
                  <textarea value={r.descricaoNc ?? ""} onChange={(e) => set(c.id, { descricaoNc: e.target.value })} rows={2} className="campo" />
                </label>
                <label>
                  <span className="rotulo text-red-800">Ação corretiva imediata *</span>
                  <textarea value={r.acaoCorretiva ?? ""} onChange={(e) => set(c.id, { acaoCorretiva: e.target.value })} rows={2} className="campo" />
                </label>
              </div>
            )}
            {erro && !compacto && <p className="mt-2 text-sm font-medium text-red-600">{erro}</p>}
          </li>
        );
      })}
    </ol>
  );
}
