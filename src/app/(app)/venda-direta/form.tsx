"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Assinatura } from "@/components/assinatura";
import { Alerta, Campo } from "@/components/ui";
import { acaoRegistrarVendaDireta } from "./actions";

type Lote = { id: string; codigo: string; materiaPrima: string; fornecedor: string; saldoKg: number; dataValidade: string | null };
const VAZIO = { clienteNome: "", clienteDocumento: "", clienteCidadeUf: "", numeroNf: "", placaVeiculo: "", quantidadeKg: "", observacoes: "" };

export function FormVendaDireta({ lotes, usuario, verTudo }: { lotes: Lote[]; usuario: string; verTudo: boolean }) {
  const router = useRouter();
  const [lote, setLote] = useState("");
  const [d, setD] = useState(VAZIO);
  const [msg, setMsg] = useState<{ tipo: "erro" | "sucesso"; texto: string } | null>(null);
  const [pendente, iniciar] = useTransition();
  const sel = lotes.find((l) => l.id === lote);
  const qtd = Number(d.quantidadeKg.replace(",", "."));
  const set = (k: keyof typeof VAZIO) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setD({ ...d, [k]: e.target.value });
  const pronto = !!sel && d.clienteNome.trim() && d.numeroNf.trim() && qtd > 0;

  function assinar(senha: string) {
    setMsg(null);
    iniciar(async () => {
      const r = await acaoRegistrarVendaDireta({ ...d, loteMateriaPrimaId: lote, quantidadeKg: qtd }, senha);
      if (!r.ok) return setMsg({ tipo: "erro", texto: r.erro });
      if (verTudo) return router.push(`/venda-direta/${r.dados!.id}?novo=1`);
      setMsg({ tipo: "sucesso", texto: "Venda direta registrada. O Administrador/RT vai conferir." });
      setD(VAZIO);
      setLote("");
      router.refresh();
    });
  }

  return (
    <div className="cartao space-y-3 self-start">
      <h2 className="font-semibold">Nova venda direta</h2>
      <Campo rotulo="Lote de matéria-prima *" ajuda="Só lotes liberados e com saldo.">
        <select value={lote} onChange={(e) => setLote(e.target.value)} className="campo">
          <option value="">Selecione…</option>
          {lotes.map((l) => (
            <option key={l.id} value={l.id}>{l.codigo} · {l.materiaPrima} — saldo {l.saldoKg.toLocaleString("pt-BR")} kg</option>
          ))}
        </select>
      </Campo>
      {sel && (
        <p className="text-xs text-slate-600">
          Fornecedor: {sel.fornecedor}{sel.dataValidade ? ` · validade ${new Date(sel.dataValidade).toLocaleDateString("pt-BR")}` : ""}
        </p>
      )}
      <Campo rotulo="Cliente *"><input value={d.clienteNome} onChange={set("clienteNome")} className="campo" /></Campo>
      <div className="grid grid-cols-2 gap-3">
        <Campo rotulo="CPF/CNPJ"><input value={d.clienteDocumento} onChange={set("clienteDocumento")} className="campo" /></Campo>
        <Campo rotulo="Cidade/UF"><input value={d.clienteCidadeUf} onChange={set("clienteCidadeUf")} className="campo" /></Campo>
        <Campo rotulo="NF *"><input value={d.numeroNf} onChange={set("numeroNf")} className="campo" /></Campo>
        <Campo rotulo="Placa"><input value={d.placaVeiculo} onChange={set("placaVeiculo")} className="campo uppercase" /></Campo>
      </div>
      <Campo rotulo="Quantidade vendida (kg) *" ajuda={sel ? `Saldo do lote: ${sel.saldoKg.toLocaleString("pt-BR")} kg` : undefined}>
        <input value={d.quantidadeKg} onChange={set("quantidadeKg")} inputMode="decimal" className="campo" />
      </Campo>
      {sel && qtd > sel.saldoKg && <Alerta tipo="aviso">A quantidade passa do saldo do lote.</Alerta>}
      <Campo rotulo="Observações"><textarea value={d.observacoes} onChange={set("observacoes")} rows={2} className="campo" /></Campo>
      {msg && <Alerta tipo={msg.tipo}>{msg.texto}</Alerta>}
      {pronto && (
        <Assinatura
          declaracao={`Eu, ${usuario}, registro a venda de ${qtd.toLocaleString("pt-BR")} kg do lote ${sel!.codigo} (${sel!.materiaPrima}) para ${d.clienteNome.trim()}, NF ${d.numeroNf.trim()}.`}
          rotuloBotao="Assinar venda direta"
          pendente={pendente}
          onAssinar={assinar}
        />
      )}
    </div>
  );
}
