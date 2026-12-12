"use client";
import { useActionState, useState } from "react";
import { acaoSalvarFicha } from "./actions";
import { Alerta, Campo } from "@/components/ui";

type Pessoa = { id: string; nome: string; perfil: string };
type AssinaturaFeita = { nome: string; dataHora: string } | null;
export type FichaInicial = {
  id: string;
  codigo: string;
  razaoSocial: string;
  cnpj: string;
  endereco: string;
  numero: string;
  cidadeUf: string;
  cep: string;
  email: string;
  telefone: string;
  situacao: string;
  observacoes: string;
  produtos: { materiaPrimaId: string; registroMapa: string }[];
  monitorado: AssinaturaFeita;
  verificado: AssinaturaFeita;
};

const MAX = 11;

export function FichaFornecedor({
  inicial,
  proximoCodigo,
  mps,
  monitores,
  rts,
  usuarioId,
  podeEditar,
  registro,
}: {
  inicial: FichaInicial | null;
  proximoCodigo: string;
  mps: { id: string; nome: string }[];
  monitores: Pessoa[];
  rts: Pessoa[];
  usuarioId: string;
  podeEditar: boolean;
  registro: string;
}) {
  const [estado, acao, pendente] = useActionState(acaoSalvarFicha.bind(null, inicial?.id ?? null), null);
  const [linhas, setLinhas] = useState(() => (inicial?.produtos.length ? inicial.produtos : [{ materiaPrimaId: "", registroMapa: "" }]));
  const somenteLeitura = !podeEditar;
  const mudar = (i: number, k: "materiaPrimaId" | "registroMapa", v: string) => setLinhas(linhas.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const v = (k: keyof FichaInicial) => (inicial?.[k] as string) ?? "";
  const padraoMonitor = monitores.find((m) => m.id === usuarioId)?.id ?? monitores.find((m) => m.perfil === "MONITOR")?.id ?? "";
  const padraoRt = rts.find((r) => r.id === usuarioId)?.id ?? rts[0]?.id ?? "";
  const dataHora = (s: string) => new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

  const quadroAssinatura = (n: string, titulo: string, papel: "monitor" | "rt", feita: AssinaturaFeita, pessoas: Pessoa[], padrao: string, botao: string, bloqueio?: string) => (
    <div className="rounded-lg border border-amber-200 bg-white p-3">
      <div className="text-xs font-bold tracking-wide text-slate-600 uppercase">{n}. {titulo}</div>
      {feita ? (
        <div className="mt-2 flex items-center gap-2 text-sm text-emerald-800">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-100 font-bold">✓</span>
          Assinado por <b>{feita.nome}</b> em {dataHora(feita.dataHora)}
        </div>
      ) : bloqueio ? (
        <p className="mt-2 text-sm text-slate-600">{bloqueio}</p>
      ) : pessoas.length ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <select name={`${papel}UserId`} defaultValue={padrao} className="campo" aria-label={`${titulo}: quem assina`}>
            {pessoas.map((p) => (
              <option key={p.id} value={p.id}>{p.nome}</option>
            ))}
          </select>
          <input type="password" name={`${papel}Senha`} placeholder="Senha de quem assina" className="campo" aria-label={`${titulo}: senha`} autoComplete="off" />
          <button name="intencao" value="assinar" className="btn-secundario whitespace-nowrap" disabled={pendente}>{botao}</button>
        </div>
      ) : (
        <p className="mt-2 text-sm text-red-700">Nenhum usuário com perfil Responsável Técnico ativo nesta empresa.</p>
      )}
    </div>
  );

  return (
    <form action={acao} className="cartao space-y-5" id="ficha">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 pb-3">
        <h2 className="text-lg font-semibold">{inicial ? `Editar Ficha ${inicial.codigo} — ${inicial.razaoSocial}` : "Nova Ficha de Cadastro de Fornecedor (RQ 1.1)"}</h2>
        <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600">{registro}</span>
      </div>

      {somenteLeitura && <input type="hidden" name="somenteAssinar" value="1" />}
      <fieldset disabled={somenteLeitura} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-[3fr_1fr]">
          <Campo rotulo="Nome da empresa *"><input name="razaoSocial" defaultValue={v("razaoSocial")} required className="campo" /></Campo>
          <Campo rotulo="Código" ajuda="Gerado pelo sistema"><input value={inicial?.codigo ?? proximoCodigo} readOnly className="campo bg-slate-50" aria-label="Código" /></Campo>
        </div>
        <div className="grid gap-4 sm:grid-cols-[2fr_3fr_1fr]">
          <Campo rotulo="CNPJ/CPF"><input name="cnpj" defaultValue={v("cnpj")} className="campo" placeholder="00.000.000/0000-00" /></Campo>
          <Campo rotulo="Endereço"><input name="endereco" defaultValue={v("endereco")} className="campo" /></Campo>
          <Campo rotulo="Nº"><input name="numero" defaultValue={v("numero")} className="campo" /></Campo>
        </div>
        <div className="grid gap-4 sm:grid-cols-[3fr_1fr]">
          <Campo rotulo="Cidade"><input name="cidadeUf" defaultValue={v("cidadeUf")} className="campo" placeholder="Ex: Raul Soares - MG" /></Campo>
          <Campo rotulo="CEP"><input name="cep" defaultValue={v("cep")} className="campo" placeholder="00000-000" /></Campo>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="e-mail"><input name="email" type="email" defaultValue={v("email")} className="campo" /></Campo>
          <Campo rotulo="Telefones"><input name="telefone" defaultValue={v("telefone")} className="campo" /></Campo>
        </div>

        <div className="rounded-lg border border-slate-200 p-3">
          <div className="mb-2 text-xs font-bold tracking-wide text-slate-600 uppercase">
            Produtos fornecidos &amp; número do registro no MAPA ({linhas.length}/{MAX} linhas)
          </div>
          <input type="hidden" name="produtos" value={JSON.stringify(linhas)} />
          <div className="space-y-2">
            {linhas.map((l, i) => (
              <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[3fr_2fr_auto]">
                <select value={l.materiaPrimaId} onChange={(e) => mudar(i, "materiaPrimaId", e.target.value)} className="campo col-span-2 sm:col-span-1" aria-label={`Produto da linha ${i + 1}`}>
                  <option value="">Produto fornecido…</option>
                  {mps.map((m) => (
                    <option key={m.id} value={m.id} disabled={linhas.some((o, j) => j !== i && o.materiaPrimaId === m.id)}>{m.nome}</option>
                  ))}
                </select>
                <input value={l.registroMapa} onChange={(e) => mudar(i, "registroMapa", e.target.value)} placeholder="Número do REGISTRO NO MAPA" className="campo" aria-label={`Registro no MAPA da linha ${i + 1}`} />
                <button
                  type="button"
                  onClick={() => setLinhas(linhas.length > 1 ? linhas.filter((_, j) => j !== i) : [{ materiaPrimaId: "", registroMapa: "" }])}
                  className="rounded-lg border border-red-200 px-3 text-red-700 hover:bg-red-50"
                  aria-label={`Remover linha ${i + 1}`}
                  title="Remover linha"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
                </button>
              </div>
            ))}
          </div>
          {linhas.length < MAX && (
            <button type="button" onClick={() => setLinhas([...linhas, { materiaPrimaId: "", registroMapa: "" }])} className="mt-2 text-sm font-semibold text-marca-700 hover:underline">
              + Adicionar Linha de Produto
            </button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
          <Campo rotulo="Situação Cadastral">
            <select name="situacao" defaultValue={inicial?.situacao ?? "APROVADO"} className="campo">
              <option value="APROVADO">HOMOLOGADO</option>
              <option value="EM_AVALIACAO">EM AVALIAÇÃO</option>
              <option value="REPROVADO">REPROVADO</option>
            </select>
          </Campo>
          <Campo rotulo="Observações Internas (Opcional)"><input name="observacoes" defaultValue={v("observacoes")} className="campo" /></Campo>
        </div>
      </fieldset>

      <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 sm:p-4" id="assinaturas">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-amber-900">Assinaturas Eletrônicas Obrigatórias — RQ 1.1 (Monitorado por &amp; Verificado por RT)</h3>
          <span className="rounded-md bg-amber-200/70 px-2 py-1 text-xs font-semibold text-amber-900">Sem as 2 assinaturas: salvo com marca d&apos;água &quot;AGUARDANDO ASSINATURA&quot;</span>
        </div>
        {quadroAssinatura("1", "Monitorado por (Supervisor / Qualidade)", "monitor", inicial?.monitorado ?? null, monitores, padraoMonitor, "Assinar Monitorado por")}
        {quadroAssinatura("2", "Verificado por (Sempre Responsável Técnico)", "rt", inicial?.verificado ?? null, rts, padraoRt, "Assinar Verificado por (RT)", inicial?.monitorado ? undefined : "A conferência e a assinatura do RT ficam liberadas depois que o Monitor assinar e salvar a ficha.")}
        <p className="text-xs text-amber-900">
          Cada pessoa escolhe o próprio nome e digita a própria senha. Alterar os dados de uma ficha já assinada abre uma nova revisão, que precisa ser assinada de novo.
        </p>
      </div>

      {estado && !estado.ok && <Alerta>{estado.erro}</Alerta>}
      <div className="flex flex-wrap gap-2">
        <button name="intencao" value="salvar" className="btn-primario" disabled={pendente}>{pendente ? "Salvando…" : podeEditar ? "Salvar Fornecedor" : "Salvar assinatura"}</button>
        <button name="intencao" value="pdf" className="btn-secundario" disabled={pendente}>{podeEditar ? "Salvar e Gerar PDF (RQ 1.1)" : "Assinar e Gerar PDF"}</button>
        {inicial && <a href="/fornecedores" className="btn-secundario">Cancelar edição</a>}
      </div>
    </form>
  );
}
