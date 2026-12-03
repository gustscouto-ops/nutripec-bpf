"use client";
import { useState, useTransition } from "react";
import { acaoDefinirGrupo } from "./actions";

/** Ajuste rápido do grupo da matriz de sensibilidade (POP 05), sem mexer na fórmula aprovada. */
export function GrupoSensibilidade({ produtoId, grupo, editavel }: { produtoId: string; grupo: number | null; editavel: boolean }) {
  const [valor, setValor] = useState(grupo != null ? String(grupo) : "");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  if (!editavel) return <span>{grupo ?? "—"}</span>;
  return (
    <div>
      <select
        value={valor}
        disabled={pendente}
        aria-label="Grupo da matriz de sensibilidade"
        onChange={(e) => {
          const v = e.target.value;
          setValor(v);
          setErro(null);
          iniciar(async () => {
            const r = await acaoDefinirGrupo(produtoId, v ? Number(v) : null);
            if (!r.ok) setErro(r.erro);
          });
        }}
        className="campo w-20 py-1"
      >
        <option value="">—</option>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((g) => <option key={g} value={g}>{g}</option>)}
      </select>
      {erro && <div className="text-xs text-red-700">{erro}</div>}
    </div>
  );
}
