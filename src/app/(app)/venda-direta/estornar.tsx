"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoExcluirControle } from "../controles/actions";

/** Estorno da venda direta: devolve o saldo aos lotes. Pede motivo e senha; fica registrado. */
export function EstornarVenda({ id, conferida }: { id: string; conferida: boolean }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  if (!aberto)
    return (
      <button type="button" onClick={() => setAberto(true)} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" /></svg>
        Estornar
      </button>
    );
  return (
    <div className="w-72 space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-left text-sm">
      <div className="font-semibold text-red-800">Estornar venda</div>
      <p className="text-xs text-slate-700">O saldo volta para os lotes. {conferida ? "A venda já foi conferida: só o RT estorna." : "O estorno fica registrado com o motivo."}</p>
      <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} placeholder="Motivo do estorno" className="campo" aria-label="Motivo do estorno" />
      <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="Sua senha" className="campo" aria-label="Sua senha" />
      {erro && <p className="text-xs text-red-700">{erro}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pendente}
          onClick={() =>
            iniciar(async () => {
              setErro(null);
              const r = await acaoExcluirControle("VENDA_DIRETA", id, senha, motivo);
              if (!r.ok) return setErro(r.erro);
              router.refresh();
            })
          }
          className="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white disabled:opacity-60"
        >
          {pendente ? "Estornando…" : "Confirmar estorno"}
        </button>
        <button type="button" onClick={() => setAberto(false)} className="px-2 text-slate-600 underline">Cancelar</button>
      </div>
    </div>
  );
}
