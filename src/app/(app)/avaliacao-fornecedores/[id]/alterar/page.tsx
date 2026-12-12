import { notFound } from "next/navigation";
import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { Alerta, BotaoLink, Cabecalho } from "@/components/ui";
import { assinantesDaEmpresa, codigoFicha } from "@/lib/servicos/fornecedor";
import { podeAlterar } from "@/lib/servicos/correcao";
import { LIMITE_FALTAS, type IdCriterio, type ItemAvaliacao, type Nota, type RegistroMapa } from "@/lib/servicos/avaliacao-fornecedor";
import { FormAvaliacao } from "../../form";
import { TabelaPenalidades } from "../../tabela-faltas";

export const metadata = { title: "Alterar avaliação de fornecedor" };

export default async function AlterarAvaliacao({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  if (!pode(ctx, "operacao:registrar")) return <Alerta>Seu perfil não altera avaliações.</Alerta>;
  const a = await prisma.avaliacaoFornecedor.findFirst({ where: { id, tenantId: ctx.tenantId }, include: { fornecedor: true } });
  if (!a) notFound();
  const [v, pessoas, liberacao] = await Promise.all([
    prisma.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo: "AVALIACAO_FORNECEDOR", registroId: a.id } } }),
    assinantesDaEmpresa(ctx.tenantId),
    prisma.controleLiberacao.findFirst({ where: { tipo: "AVALIACAO_FORNECEDOR", registroId: a.id }, orderBy: { dataHora: "desc" } }),
  ]);
  const voltar = pode(ctx, "controles:ver") ? `/avaliacao-fornecedores/${a.id}` : "/lancamentos";
  if (!podeAlterar(ctx, { verificado: !!v, excluido: !!a.excluidoEm })) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Alerta tipo="aviso">
          {a.excluidoEm ? "Esta avaliação foi excluída." : `Esta avaliação já foi conferida e assinada pelo verificador (${v?.nome}). Para alterar, o RT precisa liberar para correção.`}
        </Alerta>
        <BotaoLink href={voltar} variante="secundario">Voltar</BotaoLink>
      </div>
    );
  }
  const itens = a.itens as unknown as ItemAvaliacao[];
  const pelaRegra = itens.some((i) => i.faltas >= LIMITE_FALTAS);
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Cabecalho titulo={`Alterar RQ 1.3 nº ${String(a.numero).padStart(4, "0")} — Avaliação ${a.ano}`} subtitulo={`${codigoFicha(a.fornecedor.codigo)} ${a.fornecedor.razaoSocial}`} />
      <section className="cartao">
        <FormAvaliacao
          fornecedorId={a.fornecedorId}
          ano={a.ano}
          reprovado={pelaRegra}
          monitores={pessoas.monitores}
          usuarioId={ctx.userId}
          sugestao={a.criterios as unknown as Record<IdCriterio, Nota>}
          registroSugerido={a.registroMapa as RegistroMapa}
          edicao={{ id: a.id, observacoes: a.observacoes ?? "", reprovar: a.resultado === "REPROVADO" && !pelaRegra, voltar, liberacao: liberacao ? { nome: liberacao.nome, motivo: liberacao.motivo } : null }}
        >
          <TabelaPenalidades itens={itens} />
        </FormAvaliacao>
      </section>
    </div>
  );
}
