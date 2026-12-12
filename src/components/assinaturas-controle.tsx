"use client";
import { useState } from "react";

export type Pessoa = { id: string; nome: string; perfil: string };

/**
 * Quadro "Assinaturas Eletrônicas Obrigatórias" igual ao dos demais controles: o Monitorado por escolhe quem assina
 * e digita a senha; o Verificado por (sempre o RT) assina depois, na conferência. Botões Registrar e Registrar e Gerar PDF.
 */
export function AssinaturasControle({
  codigo,
  monitores,
  usuarioId,
  pendente,
  onRegistrar,
  rotulos = ["Registrar", "Registrar e Gerar PDF"],
  cancelar,
}: {
  codigo: string;
  monitores: Pessoa[];
  usuarioId: string;
  pendente?: boolean;
  onRegistrar: (monitorId: string, senha: string, gerarPdf: boolean) => void;
  rotulos?: [string, string];
  cancelar?: string;
}) {
  const [monitorId, setMonitorId] = useState(monitores.find((m) => m.id === usuarioId)?.id ?? monitores[0]?.id ?? usuarioId);
  const [senha, setSenha] = useState("");
  return (
    <div className="space-y-3">
      <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-amber-900">Assinaturas Eletrônicas Obrigatórias — {codigo}</h3>
          <span className="rounded-md bg-amber-200/70 px-2 py-1 text-xs font-semibold text-amber-900">Sem as 2 assinaturas: salvo com marca d&apos;água &quot;AGUARDANDO ASSINATURA&quot;</span>
        </div>
        <div className="rounded-lg border border-amber-200 bg-white p-3">
          <div className="text-xs font-bold tracking-wide text-slate-600 uppercase">1. Monitorado por</div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <select value={monitorId} onChange={(e) => setMonitorId(e.target.value)} className="campo" aria-label="Monitorado por: quem assina">
              {monitores.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
            <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="Senha de quem assina" className="campo" aria-label="Monitorado por: senha" autoComplete="off" />
          </div>
        </div>
        <div className="rounded-lg border border-amber-200 bg-white p-3">
          <div className="text-xs font-bold tracking-wide text-slate-600 uppercase">2. Verificado por (sempre RT)</div>
          <p className="mt-2 text-sm text-slate-600">A conferência e a assinatura do RT ficam liberadas depois que o Monitor assinar e registrar.</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onRegistrar(monitorId, senha, false)} className="btn-primario" disabled={pendente}>
          {pendente ? "Salvando…" : rotulos[0]}
        </button>
        <button type="button" onClick={() => onRegistrar(monitorId, senha, true)} className="btn-secundario" disabled={pendente}>
          {rotulos[1]}
        </button>
        {cancelar && (
          <a href={cancelar} className="btn-secundario">
            Cancelar
          </a>
        )}
      </div>
    </div>
  );
}
