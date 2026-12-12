"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoConferirControle, acaoExcluirControle } from "@/app/(app)/controles/actions";
import { acaoLiberarCorrecao } from "@/app/(app)/rqs/actions";
import type { TipoControle } from "@/lib/servicos/controles";
import { Assinatura } from "./assinatura";
import { Alerta } from "./ui";

/** Formulário de conferência do RT (verificador) para Ordem do Dia, Produção, Venda Direta e Expedição. */
export function ConferirControle({ tipo, id, declaracao }: { tipo: TipoControle; id: string; declaracao?: string }) {
  const router = useRouter();
  const [parecer, setParecer] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  return (
    <div className="space-y-3">
      <label className="block text-sm font-medium">
        Parecer da conferência (opcional)
        <textarea value={parecer} onChange={(e) => setParecer(e.target.value)} rows={2} className="campo mt-1" placeholder="Ex.: conferido com a Ordem do Dia e os lotes do estoque." />
      </label>
      {erro && <Alerta>{erro}</Alerta>}
      <Assinatura
        titulo="Assinatura do verificador (RT)"
        declaracao={declaracao ?? "Declaro que conferi este controle e os registros de rastreabilidade ligados a ele (IN MAPA 04/2007)."}
        rotuloBotao="Conferir e assinar"
        pendente={pendente}
        onAssinar={(senha) =>
          iniciar(async () => {
            setErro(null);
            const r = await acaoConferirControle(tipo, id, senha, parecer);
            if (!r.ok) return setErro(r.erro);
            router.refresh();
          })
        }
      />
    </div>
  );
}

/** Botão de exclusão com motivo e senha. Some quando o usuário não pode excluir. */
export function ExcluirControle({ tipo, id, assinado, voltarPara }: { tipo: TipoControle; id: string; assinado: boolean; voltarPara?: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  if (!aberto) {
    return (
      <button type="button" onClick={() => setAberto(true)} className="btn-secundario text-red-700">
        Excluir este controle
      </button>
    );
  }
  return (
    <div className="space-y-3 rounded-xl border border-red-200 bg-red-50/60 p-4">
      <div className="font-semibold text-red-800">Excluir controle</div>
      <p className="text-sm text-slate-700">
        {assinado
          ? "Este controle já tem a assinatura do verificador. Como RT, você pode excluí-lo se for necessário; o motivo fica registrado."
          : "O controle sai das listas, do estoque e da rastreabilidade. Nada é apagado: o registro original e o motivo ficam guardados na trilha de auditoria."}
      </p>
      <label className="block text-sm font-medium">
        Motivo da exclusão *
        <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} className="campo mt-1" placeholder="Ex.: lançado em duplicidade; quantidade digitada errada." />
      </label>
      {erro && <Alerta>{erro}</Alerta>}
      <Assinatura
        titulo="Confirme com sua senha"
        declaracao="Confirmo a exclusão deste controle pelo motivo informado."
        rotuloBotao="Excluir"
        perigo
        pendente={pendente}
        onAssinar={(senha) =>
          iniciar(async () => {
            setErro(null);
            const r = await acaoExcluirControle(tipo, id, senha, motivo);
            if (!r.ok) return setErro(r.erro);
            if (voltarPara) router.push(voltarPara);
            else router.refresh();
          })
        }
      />
      <button type="button" onClick={() => setAberto(false)} className="text-sm text-slate-600 underline">
        Cancelar
      </button>
    </div>
  );
}

/** O verificador (RT) libera o registro já assinado para o monitor corrigir. A assinatura dele deixa de valer e fica guardada. */
export function LiberarCorrecao({ tipo, id }: { tipo: "RQ" | "AVALIACAO_FORNECEDOR" | "FICHA_EPI"; id: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  if (!aberto) {
    return (
      <button type="button" onClick={() => setAberto(true)} className="btn-secundario">
        Liberar para correção
      </button>
    );
  }
  return (
    <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
      <div className="font-semibold text-amber-900">Liberar para correção</div>
      <p className="text-sm text-slate-700">
        Sua assinatura de verificação sai do registro (fica guardada no histórico) e o monitor pode alterar. Depois da alteração, você confere e assina de novo.
      </p>
      <label className="block text-sm font-medium">
        O que precisa ser corrigido *
        <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} className="campo mt-1" placeholder="Ex.: o item 05 foi marcado como SIM, mas o depósito estava com sacaria encostada na parede." />
      </label>
      {erro && <Alerta>{erro}</Alerta>}
      <Assinatura
        titulo="Confirme com sua senha"
        declaracao="Libero este registro para correção pelo monitor, pelo motivo informado."
        rotuloBotao="Liberar"
        pendente={pendente}
        onAssinar={(senha) =>
          iniciar(async () => {
            setErro(null);
            const r = await acaoLiberarCorrecao(tipo, id, motivo, senha);
            if (!r.ok) return setErro(r.erro);
            setAberto(false);
            router.refresh();
          })
        }
      />
    </div>
  );
}
