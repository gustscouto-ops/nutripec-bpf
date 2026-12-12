import { notFound } from "next/navigation";
import { SoAdminRt } from "@/components/so-admin-rt";
import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pode, ROTULO_PERFIL } from "@/lib/permissions";
import { Cabecalho, Dl, Selo } from "@/components/ui";
import { AvisoExcluido, BlocoControle } from "@/components/bloco-controle";
import { data, dataHora } from "@/lib/formato";
import { codigoFicha } from "@/lib/servicos/fornecedor";
import { arquivadaAte, CRITERIOS, LIMITE_FALTAS, ROTULO_NOTA, ROTULO_REGISTRO_MAPA, type IdCriterio, type ItemAvaliacao, type Nota, type RegistroMapa } from "@/lib/servicos/avaliacao-fornecedor";
import { exclusaoDe } from "@/lib/servicos/controles";
import { historicoCorrecoes } from "@/lib/servicos/correcao";
import { Alerta } from "@/components/ui";
import { TabelaFaltas, TabelaPenalidades } from "../tabela-faltas";

export const metadata = { title: "Avaliação de Fornecedor (RQ 1.3)" };

export default async function AvaliacaoDetalhe({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ alterado?: string }> }) {
  const { id } = await params;
  const { alterado } = await searchParams;
  const ctx = await exigirCtx();
  if (!pode(ctx, "controles:ver")) return <SoAdminRt titulo="Avaliação de Fornecedor (RQ 1.3)" lancar={{ href: "/avaliacao-fornecedores", rotulo: "Voltar à avaliação dos fornecedores" }} />;
  const a = await prisma.avaliacaoFornecedor.findFirst({ where: { id, tenantId: ctx.tenantId }, include: { fornecedor: true } });
  if (!a) notFound();
  const [verificacao, exclusao, historico] = await Promise.all([
    prisma.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo: "AVALIACAO_FORNECEDOR", registroId: a.id } } }),
    exclusaoDe("AVALIACAO_FORNECEDOR", a.id),
    historicoCorrecoes("AVALIACAO_FORNECEDOR", a.id),
  ]);
  const itens = a.itens as unknown as ItemAvaliacao[];
  const reprovado = a.resultado === "REPROVADO";
  const criterios = a.criterios as unknown as Record<IdCriterio, Nota>;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Cabecalho
        titulo={`RQ 1.3 nº ${String(a.numero).padStart(4, "0")} — Avaliação ${a.ano}`}
        subtitulo="POP 01 · Qualificação e Avaliação dos Fornecedores"
        acoes={<a href={`/api/avaliacao-fornecedores/${a.id}/pdf`} target="_blank" className="btn-primario">PDF da avaliação</a>}
      />
      <AvisoExcluido exclusao={exclusao} />
      {alterado && <Alerta tipo="sucesso">Avaliação alterada e assinada de novo pelo Monitorado por. Aguarda a conferência do RT.</Alerta>}
      <section className="cartao">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="text-xl font-bold">{a.fornecedor.razaoSocial}</div>
          <Selo cor={reprovado ? "vermelho" : "verde"}>{reprovado ? "Reprovado" : "Aprovado"}</Selo>
        </div>
        <Dl
          itens={[
            ["Código do fornecedor", codigoFicha(a.fornecedor.codigo)],
            ["CNPJ/CPF", a.fornecedor.cnpj ?? "—"],
            ["Ano avaliado", String(a.ano)],
            ["Entradas no ano / com falta", `${a.entradas} / ${a.entradasComFalta}`],
            ["Critério", `${LIMITE_FALTAS} faltas da mesma característica no ano reprovam`],
            ["Arquivada até", data(arquivadaAte(a.dataHora))],
          ]}
        />
        {a.observacoes && <p className="mt-3 text-sm"><b>Observações:</b> {a.observacoes}</p>}
      </section>
      <section className="cartao">
        <h2 className="mb-3 font-semibold">Avaliação de fornecedores anualmente</h2>
        <Dl
          itens={[
            ["Possui Registro no MAPA?", ROTULO_REGISTRO_MAPA[a.registroMapa as RegistroMapa] ?? "—"],
            ...CRITERIOS.map((c) => [c.rotulo, criterios?.[c.id] ? ROTULO_NOTA[criterios[c.id]] : "—"] as [string, string]),
            ["Situação", reprovado ? "Reprovado" : "Aprovado"],
          ]}
        />
      </section>
      <section className="cartao overflow-x-auto">
        <TabelaPenalidades itens={itens} />
      </section>
      <section className="cartao overflow-x-auto p-0 sm:p-0">
        <h2 className="p-4 font-semibold sm:p-5">Faltas por característica (resumo congelado na assinatura)</h2>
        <TabelaFaltas itens={itens} />
      </section>
      <section className="cartao">
        <h2 className="mb-3 font-semibold">Monitorado por (assinatura eletrônica)</h2>
        <Dl
          itens={[
            ["Assinado por", a.nome],
            ["Perfil", ROTULO_PERFIL[a.perfil]],
            ["Data/hora", dataHora(a.alteradoEm ?? a.dataHora)],
            ["Hash SHA-256 do conteúdo", <span key="h" className="font-mono text-xs break-all">{a.hash}</span>],
          ]}
        />
      </section>
      <BlocoControle ctx={ctx} tipo="AVALIACAO_FORNECEDOR" id={a.id} autorId={a.userId} verificacao={verificacao} excluido={!!a.excluidoEm} voltarPara="/avaliacao-fornecedores" alterarHref={`/avaliacao-fornecedores/${a.id}/alterar`} historico={historico} />
    </div>
  );
}
