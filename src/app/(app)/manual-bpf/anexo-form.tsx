"use client";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Assinatura } from "@/components/assinatura";
import { Alerta, Campo } from "@/components/ui";
import { acaoAnexarManual, acaoAssinarManual, acaoExcluirManual } from "./anexo-actions";

export function FormAnexarManual() {
  const [estado, acao, pendente] = useActionState(acaoAnexarManual, null);
  return (
    <form action={acao} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo rotulo="Título"><input name="titulo" defaultValue="Manual de Boas Práticas de Fabricação" className="campo" /></Campo>
        <Campo rotulo="Arquivo PDF *" ajuda="Até 25 MB."><input name="arquivo" type="file" accept="application/pdf,.pdf" required className="campo" /></Campo>
      </div>
      {estado && <Alerta tipo={estado.ok ? "sucesso" : "erro"}>{estado.ok ? estado.mensagem : estado.erro}</Alerta>}
      <button className="btn-primario" disabled={pendente}>{pendente ? "Enviando…" : "Anexar manual em PDF"}</button>
    </form>
  );
}

export function AssinarManual({ anexoId, papel, rotuloPapel, usuario }: { anexoId: string; papel: "RT" | "PROPRIETARIO"; rotuloPapel: string; usuario: string }) {
  const router = useRouter();
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  return (
    <div className="space-y-2">
      {erro && <Alerta>{erro}</Alerta>}
      <Assinatura
        titulo={`Assinar como ${rotuloPapel}`}
        declaracao={`Eu, ${usuario}, como ${rotuloPapel}, li e aprovo este Manual de Boas Práticas de Fabricação.`}
        rotuloBotao={`Assinar como ${rotuloPapel}`}
        pendente={pendente}
        onAssinar={(senha) => {
          setErro(null);
          iniciar(async () => {
            const r = await acaoAssinarManual(anexoId, papel, senha);
            if (!r.ok) return setErro(r.erro);
            router.refresh();
          });
        }}
      />
    </div>
  );
}

export function ExcluirManual({ anexoId, assinado }: { anexoId: string; assinado: boolean }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  if (!aberto) return <button type="button" onClick={() => setAberto(true)} className="btn-secundario text-red-700">Excluir este manual</button>;
  return (
    <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-4">
      <p className="text-sm text-red-900">{assinado ? "Este manual já foi assinado. A exclusão fica registrada com o motivo." : "A exclusão fica registrada com o motivo."}</p>
      <Campo rotulo="Motivo da exclusão *"><textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} className="campo" /></Campo>
      {erro && <Alerta>{erro}</Alerta>}
      <Assinatura
        titulo="Confirmar exclusão"
        declaracao="Confirmo a exclusão deste manual com a minha senha."
        rotuloBotao="Excluir manual"
        perigo
        pendente={pendente}
        onAssinar={(senha) => {
          setErro(null);
          iniciar(async () => {
            const r = await acaoExcluirManual(anexoId, senha, motivo);
            if (!r.ok) return setErro(r.erro);
            router.push("/manual-bpf");
          });
        }}
      />
    </div>
  );
}

/** Imprime o PDF exibido no visualizador do app. */
export function ImprimirPdf({ src }: { src: string }) {
  return (
    <button
      type="button"
      className="btn-secundario"
      onClick={() => {
        const f = document.getElementById("visualizador-manual") as HTMLIFrameElement | null;
        try {
          f?.contentWindow?.focus();
          f?.contentWindow?.print();
        } catch {
          window.open(src, "_blank");
        }
      }}
    >
      Imprimir
    </button>
  );
}
