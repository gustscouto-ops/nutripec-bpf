"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoRegistrarFlushingReal } from "../actions";

/** Registro da quantidade real de fubá usada no flushing (costuma passar da prevista pelo arraste). */
export function FlushingReal({ itemId, previsto, real }: { itemId: string; previsto: number; real: number | null }) {
  const router = useRouter();
  const [kg, setKg] = useState(real != null ? String(real) : "");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  return (
    <div className="nao-imprimir mt-1 flex flex-wrap items-center gap-1">
      <input value={kg} onChange={(e) => setKg(e.target.value)} inputMode="decimal" placeholder={`${previsto}`} className="campo h-8 w-24 text-right text-sm" aria-label="Quantidade de flushing utilizada (kg)" />
      <button
        type="button"
        disabled={pendente}
        onClick={() =>
          iniciar(async () => {
            setErro(null);
            const r = await acaoRegistrarFlushingReal(itemId, Number(kg.replace(",", ".")));
            if (!r.ok) return setErro(r.erro);
            router.refresh();
          })
        }
        className="btn-secundario h-8 px-2 text-xs"
      >
        {real != null ? "Corrigir kg usado" : "Registrar kg usado"}
      </button>
      {erro && <span className="text-xs text-red-700">{erro}</span>}
    </div>
  );
}
