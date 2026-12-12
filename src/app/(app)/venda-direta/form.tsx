"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alerta } from "@/components/ui";
import { acaoRegistrarVendaDireta } from "./actions";

type Lote = { id: string; materiaPrimaId: string; materiaPrima: string; codigo: string; fornecedor: string; saldoKg: number };
const fmtKg = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function FormVendaDireta({ lotes, hoje, verTudo }: { lotes: Lote[]; hoje: string; verTudo: boolean }) {
  const router = useRouter();
  const mps = useMemo(() => {
    const m = new Map<string, { id: string; nome: string; saldo: number }>();
    for (const l of lotes) {
      const x = m.get(l.materiaPrimaId) ?? { id: l.materiaPrimaId, nome: l.materiaPrima, saldo: 0 };
      x.saldo += l.saldoKg;
      m.set(l.materiaPrimaId, x);
    }
    return [...m.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [lotes]);
  const [data, setData] = useState(hoje);
  const [mpId, setMpId] = useState(mps[0]?.id ?? "");
  const [qtd, setQtd] = useState("");
  const [cliente, setCliente] = useState("");
  const [nf, setNf] = useState("");
  const [modo, setModo] = useState<"FIFO" | "LOTE">("FIFO");
  const [loteId, setLoteId] = useState("");
  const [senha, setSenha] = useState("");
  const [msg, setMsg] = useState<{ tipo: "erro" | "sucesso"; texto: string } | null>(null);
  const [pendente, iniciar] = useTransition();
  const mp = mps.find((m) => m.id === mpId);
  const lotesMp = lotes.filter((l) => l.materiaPrimaId === mpId);
  const lote = lotesMp.find((l) => l.id === loteId) ?? lotesMp[0];

  function registrar(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    iniciar(async () => {
      const r = await acaoRegistrarVendaDireta(
        { data, materiaPrimaId: mpId, quantidadeKg: Number(qtd.replace(/\./g, "").replace(",", ".")), clienteNome: cliente, numeroNf: nf, modoBaixa: modo, loteMateriaPrimaId: modo === "LOTE" ? lote?.id : null },
        senha,
      );
      if (!r.ok) return setMsg({ tipo: "erro", texto: r.erro });
      setMsg({ tipo: "sucesso", texto: verTudo ? "Venda direta registrada e assinada." : "Venda direta registrada. O Administrador/RT vai conferir." });
      setQtd("");
      setCliente("");
      setNf("");
      setSenha("");
      router.refresh();
    });
  }

  if (!mps.length) return <div className="cartao"><Alerta tipo="info">Nenhuma matéria-prima com saldo em lotes liberados.</Alerta></div>;
  return (
    <form onSubmit={registrar} className="cartao space-y-4">
      <div className="grid gap-4 md:grid-cols-[1fr_2fr_1fr]">
        <label className="block text-sm font-medium">Data
          <input id="vd-data" type="date" value={data} onChange={(e) => setData(e.target.value)} required className="campo mt-1" />
        </label>
        <label className="block text-sm font-medium">Matéria-Prima (Saldo disponível: {fmtKg(mp?.saldo ?? 0)} kg)
          <select id="vd-mp" value={mpId} onChange={(e) => { setMpId(e.target.value); setLoteId(""); }} className="campo mt-1 font-semibold uppercase">
            {mps.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium">Quantidade (Kg) *
          <input id="vd-qtd" value={qtd} onChange={(e) => setQtd(e.target.value)} inputMode="decimal" placeholder="0,00" required className="campo mt-1 font-semibold" />
        </label>
      </div>
      <div className="grid gap-4 md:grid-cols-[2fr_1fr_1fr]">
        <label className="block text-sm font-medium">Cliente / Destinatário *
          <input id="vd-cliente" value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Nome do cliente / produtor" required className="campo mt-1" />
        </label>
        <label className="block text-sm font-medium">Nº NF / Pedido
          <input id="vd-nf" value={nf} onChange={(e) => setNf(e.target.value)} className="campo mt-1" />
        </label>
        <label className="block text-sm font-medium">Modo de Baixa
          <select id="vd-modo" value={modo} onChange={(e) => setModo(e.target.value as "FIFO" | "LOTE")} className="campo mt-1">
            <option value="FIFO">FIFO Automático</option>
            <option value="LOTE">Lote Específico</option>
          </select>
        </label>
      </div>
      {modo === "LOTE" && (
        <label className="block text-sm font-medium">Selecione o Lote Específico
          <select id="vd-lote" value={lote?.id ?? ""} onChange={(e) => setLoteId(e.target.value)} className="campo mt-1">
            {lotesMp.map((l) => <option key={l.id} value={l.id}>Lote {l.codigo} • Fornecedor: {l.fornecedor} • Saldo: {fmtKg(l.saldoKg)} kg</option>)}
          </select>
        </label>
      )}
      {modo === "FIFO" && lotesMp.length > 1 && (
        <p className="text-xs text-slate-500">FIFO: a baixa começa pelo lote mais antigo ({lotesMp[0].codigo}) e passa para o seguinte se faltar saldo.</p>
      )}
      {msg && <Alerta tipo={msg.tipo}>{msg.texto}</Alerta>}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <input id="vd-senha" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="Sua senha (assinatura)" autoComplete="current-password" required className="campo w-56" aria-label="Sua senha para assinar" />
        <button className="btn-primario inline-flex items-center gap-2" disabled={pendente}>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden><path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6" /><circle cx="10" cy="20" r="1" /><circle cx="17" cy="20" r="1" /></svg>
          {pendente ? "Registrando…" : "Registrar Venda Direta"}
        </button>
      </div>
    </form>
  );
}
