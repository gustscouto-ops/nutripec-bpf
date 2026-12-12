import { notFound } from "next/navigation";
import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { codigoAtual, CODIGO_RQ_RECEBIMENTO } from "@/lib/rq/codigos";
import { ROTULO_FREQUENCIA } from "@/lib/rq/catalogo";
import { agendada } from "@/lib/agenda";
import type { CampoRq, Limites, Respostas } from "@/lib/rq/campos";
import { assinantesDaEmpresa } from "@/lib/servicos/fornecedor";
import { podeAlterar } from "@/lib/servicos/correcao";
import { MAX_FOTOS } from "@/lib/servicos/rq";
import { exigeListaPresenca, pessoasParaParticipantes } from "@/lib/servicos/treinamento";
import { Alerta, BotaoLink } from "@/components/ui";
import { FormRq } from "../../novo/form";

export const metadata = { title: "Alterar registro" };

/** Alteração do registro pelo monitor: só antes da assinatura do verificador, ou depois que ele libera para correção. */
export default async function AlterarRq({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  if (!pode(ctx, "operacao:registrar")) return <Alerta>Seu perfil não altera registros.</Alerta>;
  const rq = await prisma.rqExecucao.findFirst({ where: { id, tenantId: ctx.tenantId }, include: { verificacao: true, modelo: { include: { pop: true } }, fotos: { where: { removidaEm: null }, orderBy: { createdAt: "asc" } } } });
  if (!rq) notFound();
  const recebimento = codigoAtual(rq.codigoRq) === CODIGO_RQ_RECEBIMENTO;
  const voltar = pode(ctx, "controles:ver") ? (recebimento ? `/recebimento/${rq.id}` : `/rqs/${rq.id}`) : "/lancamentos";
  if (!podeAlterar(ctx, { verificado: !!rq.verificacao, excluido: !!rq.excluidoEm })) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Alerta tipo="aviso">
          {rq.excluidoEm
            ? "Este registro foi excluído."
            : `Este registro já foi conferido e assinado pelo verificador (${rq.verificacao?.nome}). Para alterar, o RT precisa liberar o registro para correção.`}
        </Alerta>
        <BotaoLink href={voltar} variante="secundario">Voltar</BotaoLink>
      </div>
    );
  }
  const [pessoas, liberacao] = await Promise.all([
    assinantesDaEmpresa(ctx.tenantId),
    prisma.controleLiberacao.findFirst({ where: { tipo: "RQ", registroId: rq.id }, orderBy: { dataHora: "desc" } }),
  ]);
  const campos = ((rq.campos as unknown as CampoRq[]).length ? rq.campos : rq.modelo.campos) as unknown as CampoRq[];
  const participantes = exigeListaPresenca(campos) ? await pessoasParaParticipantes(ctx.tenantId) : undefined;
  const c = rq.cabecalho as Record<string, unknown> & { periodo?: string };
  const numero = String(rq.numero).padStart(4, "0");
  // na Entrada de MP a umidade e os itens SIM / NÃO / N.A são alterados; o NÃO fica descrito em Observações
  const respostas = rq.respostas as unknown as Respostas;
  const mp = c.materiaPrima as { nome?: string } | undefined;
  const forn = c.fornecedor as { razaoSocial?: string } | undefined;
  return (
    <FormRq
      modelo={{ id: rq.modelo.id, codigoRq: rq.codigoRq, titulo: rq.modelo.titulo, versao: rq.versaoModelo, popNumero: rq.modelo.pop.numeroPop, popTitulo: rq.modelo.pop.titulo, frequencia: ROTULO_FREQUENCIA[rq.modelo.frequencia], agendado: agendada(rq.modelo.frequencia) }}
      campos={campos}
      participantes={participantes}
      referencia={{ rotulo: recebimento ? `entrada do lote ${String(c.codigoLoteInterno ?? "")}` : (c.periodo ?? "—"), atrasado: rq.atrasado, chave: "" }}
      maxFotos={MAX_FOTOS}
      usuario={ctx.nome}
      chaveRascunho={`alterar-${rq.id}`}
      its={[]}
      monitores={pessoas.monitores}
      usuarioId={ctx.userId}
      edicao={{
        id: rq.id,
        numero,
        respostas,
        observacoes: rq.observacoes ?? "",
        liberacao: liberacao ? { nome: liberacao.nome, motivo: liberacao.motivo } : null,
        voltar,
        fotos: rq.fotos.map((f) => ({ id: f.id, descricao: f.descricao })),
        recebimento: recebimento
          ? {
              limites: (c.limites as Limites) ?? {},
              numeroNf: String(c.numeroNf ?? ""),
              placaVeiculo: String(c.placaVeiculo ?? ""),
              motorista: String(c.motorista ?? ""),
              resumo: `${mp?.nome ?? "Matéria-prima"} · lote ${String(c.codigoLoteInterno ?? "")} · ${Number(c.quantidadeKg ?? 0).toLocaleString("pt-BR")} kg · ${forn?.razaoSocial ?? ""}`,
            }
          : undefined,
      }}
    />
  );
}
