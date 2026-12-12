import { notFound } from "next/navigation";
import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { Alerta, BotaoLink, Cabecalho } from "@/components/ui";
import { assinantesDaEmpresa } from "@/lib/servicos/fornecedor";
import { MOTIVOS_ENTREGA, type ItemEpi } from "@/lib/servicos/epi";
import { podeAlterar } from "@/lib/servicos/correcao";
import { FormFichaEpi } from "../../form";

export const metadata = { title: "Alterar ficha de EPI" };

/** Alteração da ficha pelo monitor: só antes da conferência do RT, ou depois que ele libera para correção. */
export default async function AlterarFichaEpi({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  if (!pode(ctx, "operacao:registrar")) return <Alerta>Seu perfil não altera fichas.</Alerta>;
  const f = await prisma.fichaEpi.findFirst({ where: { id, tenantId: ctx.tenantId } });
  if (!f) notFound();
  const v = await prisma.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo: "FICHA_EPI", registroId: f.id } } });
  const voltar = pode(ctx, "controles:ver") ? `/epi/${f.id}` : "/epi";
  if (!podeAlterar(ctx, { verificado: !!v, excluido: !!f.excluidoEm })) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Alerta tipo="aviso">{f.excluidoEm ? "Esta ficha foi excluída." : `Esta ficha já foi conferida pelo verificador (${v?.nome}). Para alterar, o RT precisa liberar a ficha para correção.`}</Alerta>
        <BotaoLink href={voltar} variante="secundario">Voltar</BotaoLink>
      </div>
    );
  }
  const [pessoas, liberacao] = await Promise.all([
    assinantesDaEmpresa(ctx.tenantId),
    prisma.controleLiberacao.findFirst({ where: { tipo: "FICHA_EPI", registroId: f.id }, orderBy: { dataHora: "desc" } }),
  ]);
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const numero = String(f.numero).padStart(4, "0");
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Cabecalho titulo={`Alterar RQ 3.2 nº ${numero}`} subtitulo="Ficha de Controle de EPI e Uniformes · o monitor altera até o RT conferir" />
      <FormFichaEpi
        colaboradores={[]}
        hoje={hoje}
        motivos={MOTIVOS_ENTREGA}
        sugestoes={{ epi: [], uniforme: [] }}
        monitores={pessoas.monitores}
        usuarioId={ctx.userId}
        edicao={{
          id: f.id,
          numero,
          data: f.data,
          itens: f.itens as unknown as ItemEpi[],
          observacoes: f.observacoes ?? "",
          colaborador: { id: f.colaboradorId, nome: f.nomeColaborador, registro: f.registroColaborador, setor: f.setor, funcao: f.funcao },
          liberacao: liberacao ? { nome: liberacao.nome, motivo: liberacao.motivo } : null,
          temAnexo: !!f.anexoUrl,
        }}
      />
    </div>
  );
}
