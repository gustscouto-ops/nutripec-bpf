import type { ControleExclusao, ControleVerificacao, RqVerificacao } from "@prisma/client";
import type { Ctx } from "@/lib/auth";
import { pode, ROTULO_PERFIL } from "@/lib/permissions";
import { podeExcluir, type TipoControle } from "@/lib/servicos/controles";
import { dataHora } from "@/lib/formato";
import { Alerta, Dl, Selo } from "./ui";
import { ConferirControle, ExcluirControle } from "./controle-acoes";
import { VerificarRq } from "./verificacao-rq";

type Verificacao = Pick<ControleVerificacao | RqVerificacao, "nome" | "perfil" | "registroProfissional" | "dataHora" | "parecer" | "hash">;

/** Aviso no topo de um controle excluído: quem excluiu, quando e por quê. */
export function AvisoExcluido({ exclusao }: { exclusao: ControleExclusao | null }) {
  if (!exclusao) return null;
  return (
    <Alerta tipo="erro">
      <b>Controle excluído</b> em {dataHora(exclusao.dataHora)} por {exclusao.nome}{exclusao.perfil && ` (${ROTULO_PERFIL[exclusao.perfil]})`}. Motivo: {exclusao.motivo}
      {exclusao.estavaAssinado && " · já tinha a assinatura do verificador."} Fica guardado só para consulta: não conta no estoque nem na rastreabilidade.
    </Alerta>
  );
}

/**
 * Quadro de conferência do controle: mostra a assinatura do verificador (RT) ou o formulário para assinar,
 * e o botão de exclusão para quem pode excluir.
 */
export function BlocoControle({
  ctx,
  tipo,
  id,
  autorId,
  verificacao,
  excluido,
  naoConforme,
  bloqueioExclusao,
  voltarPara,
}: {
  ctx: Ctx;
  tipo: TipoControle;
  /** Para RQ / Entrada de MP: o id do RQ; para os demais, o id do controle. */
  id: string;
  autorId: string;
  verificacao: Verificacao | null;
  excluido: boolean;
  naoConforme?: boolean;
  bloqueioExclusao?: string;
  voltarPara?: string;
}) {
  const v = verificacao;
  const excluir = podeExcluir(ctx, { autorId, verificado: !!v, excluido });
  const ehRq = tipo === "RQ" || tipo === "ENTRADA_MP";
  return (
    <section className="cartao nao-imprimir scroll-mt-20 space-y-4" id="conferencia">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Conferência do verificador (RT)</h2>
        {excluido ? <Selo cor="vermelho">Excluído</Selo> : <Selo cor={v ? "verde" : "amarelo"}>{v ? "Conferido e assinado" : "Aguardando conferência"}</Selo>}
      </div>
      {v ? (
        <Dl
          itens={[
            ["Conferido por", `${v.nome} (${ROTULO_PERFIL[v.perfil]}${v.registroProfissional ? ` · ${v.registroProfissional}` : ""})`],
            ["Data/hora", dataHora(v.dataHora)],
            ["Parecer", v.parecer ?? "—"],
            ["Hash SHA-256 da conferência", <span key="h" className="font-mono text-xs break-all">{v.hash}</span>],
          ]}
        />
      ) : excluido ? null : !pode(ctx, "rq:verificar") ? (
        <p className="text-sm text-slate-600">O RT (verificador) da fábrica confere este controle e assina.</p>
      ) : ehRq ? (
        <VerificarRq rqId={id} naoConforme={!!naoConforme} />
      ) : (
        <ConferirControle tipo={tipo} id={id} />
      )}
      {excluir &&
        (bloqueioExclusao ? (
          <p className="text-sm text-slate-500">{bloqueioExclusao}</p>
        ) : (
          <ExcluirControle tipo={tipo === "ENTRADA_MP" ? "RQ" : tipo} id={id} assinado={!!v} voltarPara={voltarPara} />
        ))}
      {!excluir && !excluido && v && <p className="text-xs text-slate-500">Controle assinado pelo verificador: somente o RT pode excluir.</p>}
    </section>
  );
}
