"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoAnexarListaPresenca } from "./actions";

/** Botão para anexar a lista de presença assinada (RQ 3.3) ou o laudo (RQ 4.2): PDF ou foto. */
export function AnexarLista({ id, trocar, compacto, nome = "lista", rotulo = "lista assinada", artigo = "a" }: { id: string; trocar?: boolean; compacto?: boolean; nome?: string; rotulo?: string; artigo?: string }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  return (
    <span className="inline-flex flex-col gap-1">
      <input
        ref={ref}
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const arquivo = e.target.files?.[0];
          if (!arquivo) return;
          const fd = new FormData();
          fd.set("id", id);
          fd.set("arquivo", arquivo);
          setErro(null);
          iniciar(async () => {
            const r = await acaoAnexarListaPresenca(fd);
            if (!r.ok) setErro(r.erro);
            router.refresh();
          });
          e.target.value = "";
        }}
      />
      <button type="button" onClick={() => ref.current?.click()} disabled={pendente} className={trocar || compacto ? `${compacto ? "text-xs" : "text-sm"} font-medium text-marca-700` : "btn-primario px-3 py-1.5 text-sm"}>
        {pendente ? "Enviando…" : trocar ? `Trocar ${nome} anexad${artigo}` : `Anexar ${rotulo}`}
      </button>
      {erro && <span className="text-xs text-red-600">{erro}</span>}
    </span>
  );
}
