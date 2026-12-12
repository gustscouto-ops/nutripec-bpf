"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alerta, Campo } from "@/components/ui";
import { acaoRegistrarAvaliacao } from "./actions";
import { acaoCorrigirAvaliacao } from "../rqs/actions";
import { CRITERIOS, ROTULO_NOTA, ROTULO_REGISTRO_MAPA, type IdCriterio, type Nota, type RegistroMapa } from "@/lib/servicos/avaliacao-fornecedor-regras";

type Pessoa = { id: string; nome: string; perfil: string };

/** Assinatura do Monitorado por na avaliação anual (o resumo do ano já vem calculado na tela). */
export function FormAvaliacao({
  fornecedorId,
  ano,
  reprovado,
  monitores,
  usuarioId,
  sugestao,
  registroSugerido,
  children,
  edicao,
}: {
  fornecedorId: string;
  ano: number;
  reprovado: boolean;
  monitores: Pessoa[];
  usuarioId: string;
  sugestao: Record<IdCriterio, Nota>;
  registroSugerido: RegistroMapa;
  children?: React.ReactNode;
  /** Alteração da avaliação já registrada (antes da assinatura do RT ou depois da liberação para correção). */
  edicao?: { id: string; observacoes: string; reprovar: boolean; voltar: string; liberacao?: { nome: string; motivo: string } | null };
}) {
  const [criterios, setCriterios] = useState(sugestao);
  const [registroMapa, setRegistroMapa] = useState<RegistroMapa>(registroSugerido);
  const [reprovar, setReprovar] = useState(edicao?.reprovar ?? false);
  const [motivo, setMotivo] = useState("");
  const router = useRouter();
  const [monitorId, setMonitorId] = useState(monitores.find((m) => m.id === usuarioId)?.id ?? monitores[0]?.id ?? "");
  const [senha, setSenha] = useState("");
  const [observacoes, setObservacoes] = useState(edicao?.observacoes ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();

  function registrar(gerarPdf: boolean) {
    setErro(null);
    if (!senha) return setErro("Digite a senha de quem assina o Monitorado por.");
    if (edicao && motivo.trim().length < 5) return setErro("Escreva o motivo da alteração.");
    const fd = new FormData();
    if (edicao) {
      fd.set("id", edicao.id);
      fd.set("motivo", motivo);
    }
    fd.set("fornecedorId", fornecedorId);
    fd.set("ano", String(ano));
    fd.set("observacoes", observacoes);
    fd.set("criterios", JSON.stringify(criterios));
    fd.set("registroMapa", registroMapa);
    if (reprovar) fd.set("reprovar", "1");
    fd.set("monitorUserId", monitorId);
    fd.set("senha", senha);
    const aba = gerarPdf ? window.open("", "_blank") : null;
    iniciar(async () => {
      const r = edicao ? await acaoCorrigirAvaliacao(fd) : await acaoRegistrarAvaliacao(fd);
      if (!r.ok) {
        aba?.close();
        setErro(r.erro);
        setSenha("");
        return;
      }
      if (aba) aba.location.href = `/api/avaliacao-fornecedores/${r.dados!.id}/pdf`;
      router.push(edicao ? `${edicao.voltar}?alterado=1` : `/avaliacao-fornecedores?ano=${ano}&salvo=${r.dados!.id}`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {edicao?.liberacao && (
        <Alerta tipo="aviso">
          Liberado para correção por <b>{edicao.liberacao.nome}</b>: {edicao.liberacao.motivo}
        </Alerta>
      )}
      <div className="overflow-hidden rounded-xl border border-slate-300">
        <div className="grid grid-cols-1 border-b border-slate-300 sm:grid-cols-[1fr_1.2fr]">
          <div className="bg-slate-100 px-3 py-2 text-sm font-semibold italic">Possui Registro no MAPA?</div>
          <Opcoes valor={registroMapa} opcoes={(["SIM", "NAO", "NA"] as RegistroMapa[]).map((v) => [v, ROTULO_REGISTRO_MAPA[v]])} onChange={(v) => setRegistroMapa(v as RegistroMapa)} nome="Registro no MAPA" />
        </div>
        {CRITERIOS.map((c) => (
          <div key={c.id} className="grid grid-cols-1 border-b border-slate-300 last:border-b-0 sm:grid-cols-[1fr_1.2fr]">
            <div className="bg-slate-100 px-3 py-2 text-sm font-semibold italic">{c.rotulo}</div>
            <Opcoes
              valor={criterios[c.id]}
              opcoes={(["OTIMO", "BOM", "REGULAR"] as Nota[]).map((v) => [v, ROTULO_NOTA[v]])}
              onChange={(v) => setCriterios((x) => ({ ...x, [c.id]: v as Nota }))}
              nome={c.rotulo}
            />
          </div>
        ))}
      </div>
      {children}
      <p className="text-xs text-slate-500">As notas vêm sugeridas pelas faltas do ano (sem falta = Ótimo, 1 falta = Bom, 2 ou mais = Regular). Pontualidade não é medida na entrada: confira e ajuste se precisar.</p>
      {!reprovado && (
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={reprovar} onChange={(e) => setReprovar(e.target.checked)} className="h-4 w-4" />
          Reprovar o fornecedor nesta avaliação (mesmo sem 3 faltas da mesma penalidade)
        </label>
      )}
      <Campo rotulo="Observações (opcional)">
        <textarea value={observacoes} onChange={(e) => setObservacoes(e.target.value)} rows={2} className="campo" placeholder="Anotação para constar no PDF da avaliação" />
      </Campo>
      {edicao && (
        <Campo rotulo="Motivo da alteração *">
          <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} className="campo" placeholder="O que foi corrigido e por quê" />
        </Campo>
      )}
      {reprovado && <Alerta>Pelo critério do RQ 1.3, o resultado desta avaliação é <b>REPROVADO</b>. Ao assinar, o cadastro do fornecedor também fica reprovado.</Alerta>}
      <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-amber-900">Assinaturas Eletrônicas Obrigatórias — RQ 1.3</h3>
          <span className="rounded-md bg-amber-200/70 px-2 py-1 text-xs font-semibold text-amber-900">Sem as 2 assinaturas: salvo com marca d&apos;água &quot;AGUARDANDO ASSINATURA&quot;</span>
        </div>
        <div className="rounded-lg border border-amber-200 bg-white p-3">
          <div className="text-xs font-bold tracking-wide text-slate-600 uppercase">1. Monitorado por</div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <select value={monitorId} onChange={(e) => setMonitorId(e.target.value)} className="campo" aria-label="Monitorado por: quem assina">
              {monitores.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select>
            <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="Senha de quem assina" className="campo" aria-label="Monitorado por: senha" autoComplete="off" />
          </div>
        </div>
        <div className="rounded-lg border border-amber-200 bg-white p-3">
          <div className="text-xs font-bold tracking-wide text-slate-600 uppercase">2. Verificado por (sempre RT)</div>
          <p className="mt-2 text-sm text-slate-600">A conferência e a assinatura do RT ficam liberadas depois que o Monitor assinar e registrar a avaliação.</p>
        </div>
      </div>
      {erro && <Alerta>{erro}</Alerta>}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => registrar(false)} className="btn-primario" disabled={pendente}>{pendente ? "Salvando…" : edicao ? "Salvar alteração" : "Registrar Avaliação"}</button>
        <button type="button" onClick={() => registrar(true)} className="btn-secundario" disabled={pendente}>{edicao ? "Salvar e Gerar PDF" : "Registrar e Gerar PDF"}</button>
        <a href={edicao?.voltar ?? `/avaliacao-fornecedores?ano=${ano}`} className="btn-secundario">Cancelar</a>
      </div>
    </div>
  );
}

function Opcoes({ valor, opcoes, onChange, nome }: { valor: string; opcoes: [string, string][]; onChange: (v: string) => void; nome: string }) {
  return (
    <div className="flex items-center justify-around gap-1.5 px-2 py-1.5" role="radiogroup" aria-label={nome}>
      {opcoes.map(([v, rot]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={valor === v}
          onClick={() => onChange(v)}
          className={`h-8 min-w-20 rounded-lg border-2 px-2 text-xs font-semibold ${valor === v ? "border-marca-600 bg-marca-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-slate-400"}`}
        >
          {rot}
        </button>
      ))}
    </div>
  );
}
