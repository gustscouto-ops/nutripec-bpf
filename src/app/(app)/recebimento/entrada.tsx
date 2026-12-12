"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Checklist } from "@/components/checklist";
import { Fotos, anexarFotos, type Foto } from "@/components/fotos";
import { Alerta, Campo } from "@/components/ui";
import { respostaNaoConforme, type CampoRq, type Respostas } from "@/lib/rq/campos";
import { acaoRegistrarRecebimento } from "./actions";

type Opcao = {
  fornecedorId: string;
  fornecedor: string;
  codigo: string;
  materiaPrimaId: string;
  materiaPrima: string;
  umidadeMaxPct: number | null;
  temperaturaMaxC: number | null;
};
type Pessoa = { id: string; nome: string; perfil: string };

type Carga = {
  materiaPrimaId: string;
  fornecedorId: string;
  dataRecebimento: string;
  numeroNf: string;
  loteFornecedor: string;
  quantidadeKg: string;
  dataFabricacao: string;
  dataValidade: string;
  tipo: "" | "ENSACADO" | "A_GRANEL";
  umidade: string;
  placaVeiculo: string;
  motorista: string;
};

const hoje = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const vazia = (): Carga => ({
  materiaPrimaId: "",
  fornecedorId: "",
  dataRecebimento: hoje(),
  numeroNf: "",
  loteFornecedor: "",
  quantidadeKg: "",
  dataFabricacao: "",
  dataValidade: "",
  tipo: "",
  umidade: "",
  placaVeiculo: "",
  motorista: "",
});

export function FormEntrada({
  opcoes,
  campos,
  monitores,
  usuarioId,
  chaveRascunho,
}: {
  opcoes: Opcao[];
  campos: CampoRq[];
  monitores: Pessoa[];
  usuarioId: string;
  chaveRascunho: string;
}) {
  const router = useRouter();
  const [carga, setCarga] = useState<Carga>(vazia);
  const [respostas, setRespostas] = useState<Respostas>({});
  const [observacoes, setObservacoes] = useState("");
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [monitorId, setMonitorId] = useState(monitores.find((m) => m.id === usuarioId)?.id ?? monitores[0]?.id ?? "");
  const [senha, setSenha] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState(false);
  const [pendente, iniciar] = useTransition();

  // Rascunho no aparelho: protege o preenchimento contra queda de Wi-Fi ou fechamento do app
  useEffect(() => {
    try {
      const salvo = localStorage.getItem(chaveRascunho);
      if (salvo) {
        const r = JSON.parse(salvo);
        setCarga({ ...vazia(), ...r.carga });
        setRespostas(r.respostas ?? {});
        setObservacoes(r.observacoes ?? "");
        setRascunho(true);
      }
    } catch {}
  }, [chaveRascunho]);
  useEffect(() => {
    try {
      if (carga.materiaPrimaId || Object.keys(respostas).length) localStorage.setItem(chaveRascunho, JSON.stringify({ carga, respostas, observacoes }));
    } catch {}
  }, [carga, respostas, observacoes, chaveRascunho]);

  const itens = campos.filter((c) => c.tipo === "conformidade");
  const campoUmidade = campos.find((c) => c.id === "umidade");
  const produtos = useMemo(() => [...new Map(opcoes.map((o) => [o.materiaPrimaId, o])).values()].sort((a, b) => a.materiaPrima.localeCompare(b.materiaPrima)), [opcoes]);
  const fornecedoresDoProduto = opcoes.filter((o) => o.materiaPrimaId === carga.materiaPrimaId);
  const par = opcoes.find((o) => o.fornecedorId === carga.fornecedorId && o.materiaPrimaId === carga.materiaPrimaId);
  const limites = { umidadeMaxPct: par?.umidadeMaxPct ?? null, temperaturaMaxC: par?.temperaturaMaxC ?? null };
  const todas: Respostas = { ...respostas, ...(campoUmidade && carga.umidade.trim() ? { umidade: { valor: carga.umidade.replace(",", ".") } } : {}) };
  const comNao = campos.filter((c) => todas[c.id] && respostaNaoConforme(c, todas[c.id], limites));
  const temNao = comNao.length > 0;
  const umidadeMax = limites.umidadeMaxPct ?? campoUmidade?.max;

  const set = (k: keyof Carga) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setCarga((c) => ({ ...c, [k]: e.target.value }));
  const marcarTodos = (valor: "C" | "NA") => setRespostas((r) => ({ ...r, ...Object.fromEntries(itens.map((c) => [c.id, { valor }])) }));

  function registrar(gerarPdf: boolean) {
    setErro(null);
    const e: Record<string, string> = {};
    if (!carga.materiaPrimaId) e.materiaPrimaId = "Obrigatório";
    if (!par) e.fornecedorId = "Obrigatório";
    if (!carga.dataRecebimento) e.dataRecebimento = "Obrigatório";
    if (!carga.loteFornecedor.trim()) e.loteFornecedor = "Obrigatório";
    if (!(Number(carga.quantidadeKg.replace(",", ".")) > 0)) e.quantidadeKg = "Informe a quantidade";
    for (const c of itens) if (!respostas[c.id]?.valor) e[c.id] = "Marque SIM, NÃO ou N.A";
    if (temNao && observacoes.trim().length < 5) e.observacoes = "Há item com NÃO: descreva o ocorrido em Observações";
    if (!senha) e.senha = "Digite a senha de quem assina";
    setErros(e);
    if (Object.keys(e).length) {
      setErro(e.observacoes ?? (e.senha && Object.keys(e).length === 1 ? "Digite a senha de quem assina o Monitorado por." : "Preencha os campos obrigatórios (*) e responda os 11 itens."));
      return;
    }
    const fd = new FormData();
    fd.set("senha", senha);
    fd.set("monitorUserId", monitorId);
    fd.set(
      "dados",
      JSON.stringify({
        fornecedorId: carga.fornecedorId,
        materiaPrimaId: carga.materiaPrimaId,
        numeroNf: carga.numeroNf,
        quantidadeKg: Number(carga.quantidadeKg.replace(",", ".")),
        loteFornecedor: carga.loteFornecedor,
        dataRecebimento: carga.dataRecebimento,
        tipo: carga.tipo || null,
        placaVeiculo: carga.placaVeiculo,
        motorista: carga.motorista,
        dataFabricacao: carga.dataFabricacao,
        dataValidade: carga.dataValidade,
        respostas: todas,
        observacoes,
      }),
    );
    anexarFotos(fd, fotos);
    // abre a aba já no clique (o navegador bloqueia janelas abertas depois de uma espera)
    const aba = gerarPdf ? window.open("", "_blank") : null;
    iniciar(async () => {
      const r = await acaoRegistrarRecebimento(fd);
      if (!r.ok) {
        aba?.close();
        setErro(r.erro);
        if (r.campos) setErros(r.campos);
        setSenha("");
        return;
      }
      try {
        localStorage.removeItem(chaveRascunho);
      } catch {}
      if (aba) aba.location.href = `/api/rq/${r.dados!.id}/pdf`;
      setCarga(vazia());
      setRespostas({});
      setObservacoes("");
      setFotos([]);
      setSenha("");
      setRascunho(false);
      router.push(`/recebimento?salvo=${r.dados!.id}${gerarPdf ? "&pdf=1" : ""}${r.dados!.fornecedorReprovado ? "&reprovado=1" : ""}`);
      router.refresh();
    });
  }

  function descartar() {
    try {
      localStorage.removeItem(chaveRascunho);
    } catch {}
    setCarga(vazia());
    setRespostas({});
    setObservacoes("");
    setRascunho(false);
  }

  return (
    <section className="cartao space-y-5" id="entrada">
      <div className="border-b border-slate-200 pb-3">
        <h2 className="text-lg font-semibold">Nova entrada de matéria-prima</h2>
      </div>
      {rascunho && (
        <Alerta tipo="info">
          Rascunho anterior restaurado neste aparelho.{" "}
          <button type="button" onClick={descartar} className="font-semibold underline">Começar do zero</button>
        </Alerta>
      )}
      {!opcoes.length && <Alerta tipo="aviso">Nenhum fornecedor homologado com produto cadastrado. Cadastre em Cadastro de Fornecedores (RQ 1.1).</Alerta>}

      <div className="grid gap-4 sm:grid-cols-3">
        <Campo rotulo="Produto *" erro={erros.materiaPrimaId}>
          <select value={carga.materiaPrimaId} onChange={(e) => setCarga((c) => ({ ...c, materiaPrimaId: e.target.value, fornecedorId: "" }))} className="campo">
            <option value="">Selecione o produto…</option>
            {produtos.map((p) => <option key={p.materiaPrimaId} value={p.materiaPrimaId}>{p.materiaPrima}</option>)}
          </select>
        </Campo>
        <Campo rotulo="Data Recebimento *" erro={erros.dataRecebimento}>
          <input type="date" value={carga.dataRecebimento} max={hoje()} onChange={set("dataRecebimento")} className="campo" />
        </Campo>
        <Campo rotulo="Nº Nota Fiscal (opcional)">
          <input value={carga.numeroNf} onChange={set("numeroNf")} inputMode="numeric" className="campo" placeholder="Ex: 001234" />
        </Campo>
      </div>

      <div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="rotulo">Fornecedor (Cadastro de Fornecedores) *</span>
          <Link href="/fornecedores" className="text-sm font-semibold text-marca-700 hover:underline">+ Novo Fornecedor</Link>
        </div>
        <select value={carga.fornecedorId} onChange={set("fornecedorId")} className="campo" disabled={!carga.materiaPrimaId}>
          <option value="">{carga.materiaPrimaId ? "Selecione o fornecedor…" : "Escolha primeiro o produto"}</option>
          {fornecedoresDoProduto.map((f) => <option key={f.fornecedorId} value={f.fornecedorId}>{f.codigo} — {f.fornecedor}</option>)}
        </select>
        {erros.fornecedorId && <p className="mt-1 text-sm text-red-600">{erros.fornecedorId}</p>}
        <p className="mt-1 text-xs text-slate-500">Só aparecem os fornecedores homologados para o produto escolhido.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo="Número de Lote *" erro={erros.loteFornecedor} ajuda="É por ele que a produção e a venda direta dão baixa no estoque.">
          <input value={carga.loteFornecedor} onChange={set("loteFornecedor")} className="campo uppercase" />
        </Campo>
        <Campo rotulo="Quantidade (Kg) *" erro={erros.quantidadeKg}>
          <input value={carga.quantidadeKg} onChange={set("quantidadeKg")} inputMode="decimal" className="campo" placeholder="Ex: 1000" />
        </Campo>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Campo rotulo="Fabricação"><input type="date" value={carga.dataFabricacao} onChange={set("dataFabricacao")} className="campo" /></Campo>
        <Campo rotulo="Validade"><input type="date" value={carga.dataValidade} onChange={set("dataValidade")} className="campo" /></Campo>
        <Campo rotulo="Tipo">
          <select value={carga.tipo} onChange={set("tipo")} className="campo">
            <option value="">Selecione…</option>
            <option value="ENSACADO">Ensacado</option>
            <option value="A_GRANEL">A granel</option>
          </select>
        </Campo>
        <Campo rotulo="Umidade (%)" erro={erros.umidade} ajuda={umidadeMax !== undefined && umidadeMax !== null ? `máx. ${String(umidadeMax).replace(".", ",")} %` : undefined}>
          <div className="flex gap-1.5">
            <input
              value={carga.umidade === "NA" ? "N.A" : carga.umidade}
              onChange={set("umidade")}
              disabled={carga.umidade === "NA"}
              inputMode="decimal"
              className="campo min-w-0 disabled:bg-slate-100"
              placeholder="Ex: 12,5"
            />
            {campoUmidade?.aceitaNa && (
              <button
                type="button"
                onClick={() => setCarga((c) => ({ ...c, umidade: c.umidade === "NA" ? "" : "NA" }))}
                className={`shrink-0 rounded-lg border-2 px-2.5 text-sm font-semibold ${carga.umidade === "NA" ? "border-slate-600 bg-slate-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-slate-400"}`}
                title="Produto que não precisa analisar umidade"
                aria-pressed={carga.umidade === "NA"}
              >
                N.A
              </button>
            )}
          </div>
        </Campo>
      </div>

      <div>
        <span className="rotulo">Placa / Motorista</span>
        <div className="grid gap-2 sm:grid-cols-[1fr_2fr]">
          <input value={carga.placaVeiculo} onChange={set("placaVeiculo")} className="campo uppercase" placeholder="Placa do veículo (ex: ABC1D23)" aria-label="Placa do veículo" />
          <input value={carga.motorista} onChange={set("motorista")} className="campo" placeholder="Nome do motorista" aria-label="Motorista" />
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 p-3 sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold tracking-wide text-slate-600 uppercase">Avaliação do recebimento ({itens.length} itens)</h3>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => marcarTodos("C")} className="rounded-lg border border-emerald-300 px-2.5 py-1 text-sm font-semibold text-emerald-800 hover:bg-emerald-50">Marcar Todos SIM</button>
            <button type="button" onClick={() => marcarTodos("NA")} className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm font-semibold text-slate-700 hover:bg-slate-50">Marcar Todos N.A</button>
          </div>
        </div>
        <Checklist
          campos={itens}
          respostas={respostas}
          onChange={setRespostas}
          limites={limites}
          rotulos={["SIM", "NÃO", "N.A"]}
          ncNasObservacoes
          compacto
          erros={Object.fromEntries(Object.entries(erros).filter(([k]) => itens.some((c) => c.id === k)))}
        />
      </div>

      <Campo rotulo={temNao ? "Observações * (descreva o NÃO)" : "Observações"} erro={erros.observacoes}>
        <textarea
          value={observacoes}
          onChange={(e) => setObservacoes(e.target.value)}
          rows={3}
          className="campo"
          placeholder="Descreva qualquer ocorrência, não conformidade ou anotação para constar no PDF"
        />
      </Campo>
      <div>
        <div className="rotulo">Fotos (opcional, até 5): carga, nota, lacre, embalagem ou não conformidade</div>
        <Fotos fotos={fotos} onChange={setFotos} max={5} />
      </div>
      {temNao && (
        <Alerta tipo="aviso">
          {comNao.some((c) => c.id === "umidade") ? "Umidade acima do limite" : `${comNao.length} item(ns) com NÃO`}: o lote entra em <b>quarentena</b> até a decisão do RT.
        </Alerta>
      )}

      <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-amber-900">Assinaturas Eletrônicas Obrigatórias — RQ 1.2</h3>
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
          {erros.senha && <p className="mt-1 text-sm text-red-600">{erros.senha}</p>}
        </div>
        <div className="rounded-lg border border-amber-200 bg-white p-3">
          <div className="text-xs font-bold tracking-wide text-slate-600 uppercase">2. Verificado por (sempre RT)</div>
          <p className="mt-2 text-sm text-slate-600">A conferência e a assinatura do RT ficam liberadas depois que o Monitor assinar e registrar a entrada (botão Assinar no arquivo abaixo).</p>
        </div>
      </div>

      {erro && <Alerta>{erro}</Alerta>}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => registrar(false)} className="btn-primario" disabled={pendente || !opcoes.length}>{pendente ? "Registrando…" : "Registrar Entrada"}</button>
        <button type="button" onClick={() => registrar(true)} className="btn-secundario" disabled={pendente || !opcoes.length}>Registrar e Gerar PDF</button>
      </div>
    </section>
  );
}
