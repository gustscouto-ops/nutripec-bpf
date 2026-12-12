"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoDefinirAbastecimento } from "./actions";

type Opcao = { tipo: string; rotulo: string; descricao: string };

/** POP 04: o RT escolhe o tipo de abastecimento de água; os RQs 4.1 a 4.3 se ajustam. */
export function Abastecimento({ atual, opcoes, podeMudar }: { atual: string; opcoes: Opcao[]; podeMudar: boolean }) {
  const router = useRouter();
  const [tipo, setTipo] = useState(atual);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [pendente, iniciar] = useTransition();
  return (
    <div className="mt-4 rounded-lg border border-sky-200 bg-sky-50 p-3">
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-sky-900 uppercase">Tipo de abastecimento de água da fábrica</h3>
      <div className="grid gap-2 sm:grid-cols-3">
        {opcoes.map((o) => (
          <label key={o.tipo} className={`flex cursor-pointer gap-2 rounded-lg border bg-white p-3 text-sm ${tipo === o.tipo ? "border-marca-600 ring-1 ring-marca-600" : "border-slate-200"} ${podeMudar ? "" : "cursor-default"}`}>
            <input type="radio" name="abastecimento" className="mt-1" checked={tipo === o.tipo} disabled={!podeMudar || pendente} onChange={() => setTipo(o.tipo)} />
            <span>
              <span className="block font-medium">{o.rotulo}</span>
              <span className="text-xs text-slate-600">{o.descricao}</span>
            </span>
          </label>
        ))}
      </div>
      {podeMudar && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn-primario min-h-9 py-1"
            disabled={pendente || tipo === atual}
            onClick={() =>
              iniciar(async () => {
                const r = await acaoDefinirAbastecimento(tipo);
                setMsg(r.ok ? { ok: true, texto: r.mensagem ?? "Salvo." } : { ok: false, texto: r.erro });
                router.refresh();
              })
            }
          >
            {pendente ? "Salvando…" : "Salvar tipo de abastecimento"}
          </button>
          <span className="text-xs text-slate-600">A troca gera uma nova revisão dos RQs do POP 04; registros já assinados não mudam.</span>
        </div>
      )}
      {!podeMudar && <p className="mt-2 text-xs text-slate-600">Somente o Responsável Técnico escolhe o tipo de captação.</p>}
      {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-marca-700" : "text-red-600"}`}>{msg.texto}</p>}
    </div>
  );
}
