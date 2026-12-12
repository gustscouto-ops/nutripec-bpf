"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoExcluirFicha } from "./actions";

/** Exclusão manual da ficha (fornecedor que não é mais usado). Pede motivo e senha; a ficha fica arquivada. */
export function ExcluirFicha({ id, assinadaRt }: { id: string; assinadaRt: boolean }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  if (!aberto)
    return (
      <button type="button" onClick={() => setAberto(true)} className="rounded-lg border border-red-200 p-1.5 text-red-700 hover:bg-red-50" title="Excluir fornecedor" aria-label="Excluir fornecedor">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
      </button>
    );
  return (
    <div className="w-72 space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-left text-sm">
      <div className="font-semibold text-red-800">Excluir fornecedor</div>
      <p className="text-xs text-slate-700">
        Use só quando não comprar mais deste fornecedor. A ficha e as entradas já lançadas continuam guardadas para consulta. {assinadaRt ? "Ficha já assinada pelo RT: só o RT exclui." : ""}
      </p>
      <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} placeholder="Motivo da exclusão" className="campo" aria-label="Motivo da exclusão" />
      <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="Sua senha" className="campo" aria-label="Sua senha" />
      {erro && <p className="text-xs text-red-700">{erro}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pendente}
          onClick={() =>
            iniciar(async () => {
              setErro(null);
              const r = await acaoExcluirFicha(id, senha, motivo);
              if (!r.ok) return setErro(r.erro);
              router.refresh();
            })
          }
          className="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white disabled:opacity-60"
        >
          {pendente ? "Excluindo…" : "Confirmar exclusão"}
        </button>
        <button type="button" onClick={() => setAberto(false)} className="px-2 text-slate-600 underline">Cancelar</button>
      </div>
    </div>
  );
}
