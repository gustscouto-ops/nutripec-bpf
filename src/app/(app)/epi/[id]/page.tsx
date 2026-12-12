import { notFound } from "next/navigation";
import { SoAdminRt } from "@/components/so-admin-rt";
import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pode, ROTULO_PERFIL } from "@/lib/permissions";
import { Alerta, Cabecalho, Dl, Selo } from "@/components/ui";
import { AvisoExcluido, BlocoControle } from "@/components/bloco-controle";
import { data, dataHora } from "@/lib/formato";
import { fichaArquivadaAte, type ItemEpi } from "@/lib/servicos/epi";
import { exclusaoDe } from "@/lib/servicos/controles";
import { historicoCorrecoes } from "@/lib/servicos/correcao";
import { AnexarFicha } from "../anexar";

export const metadata = { title: "Ficha de EPI e Uniformes (RQ 3.2)" };

export default async function FichaEpiDetalhe({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  if (!pode(ctx, "controles:ver")) return <SoAdminRt titulo="Ficha de EPI e Uniformes (RQ 3.2)" lancar={{ href: "/epi", rotulo: "Voltar às fichas de EPI" }} />;
  const f = await prisma.fichaEpi.findFirst({ where: { id, tenantId: ctx.tenantId }, include: { colaborador: { select: { excluidoEm: true } } } });
  if (!f) notFound();
  const [verificacao, exclusao, historico] = await Promise.all([
    prisma.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo: "FICHA_EPI", registroId: f.id } } }),
    exclusaoDe("FICHA_EPI", f.id),
    historicoCorrecoes("FICHA_EPI", f.id),
  ]);
  const itens = f.itens as unknown as ItemEpi[];
  const ate = fichaArquivadaAte(f.colaborador.excluidoEm);
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Cabecalho
        titulo={`RQ 3.2 nº ${String(f.numero).padStart(4, "0")} — ${f.nomeColaborador}`}
        subtitulo="POP 03 · Ficha de Controle de EPI e Uniformes"
        acoes={
          <>
            <a href={`/api/epi/${f.id}/pdf`} target="_blank" className="btn-primario">Imprimir ficha</a>
            {f.anexoUrl && <a href={`/api/epi/${f.id}/anexo`} target="_blank" className="btn-secundario">Ver ficha assinada</a>}
          </>
        }
      />
      <AvisoExcluido exclusao={exclusao} />
      {!f.anexoUrl && !f.excluidoEm && (
        <Alerta tipo="aviso">
          Ficha ainda não arquivada: imprima, colha a assinatura do colaborador e anexe a ficha assinada. A conferência do RT fica liberada depois do anexo.{" "}
          <AnexarFicha id={f.id} />
        </Alerta>
      )}
      <section className="cartao">
        <Dl
          itens={[
            ["Colaborador", f.nomeColaborador],
            ["Registro", f.registroColaborador ?? "—"],
            ["Setor / Função", [f.setor, f.funcao].filter(Boolean).join(" · ") || "—"],
            ["Data da ficha", f.data.split("-").reverse().join("/")],
            ["Ficha assinada", f.anexadoEm ? `Anexada em ${dataHora(f.anexadoEm)} por ${f.anexadoPorNome}` : "Aguardando"],
            ["Guarda", ate ? `Até ${data(ate)} (2 anos depois de o colaborador sair da equipe)` : "Enquanto o colaborador estiver na equipe e por 2 anos depois"],
          ]}
        />
        {f.observacoes && <p className="mt-3 text-sm"><b>Observações:</b> {f.observacoes}</p>}
      </section>
      <section className="cartao overflow-x-auto p-0 sm:p-0">
        <h2 className="p-4 font-semibold sm:p-5">Entregas ({itens.length})</h2>
        <table className="tabela">
          <thead>
            <tr><th>Motivo</th><th>Qtde.</th><th>Data</th><th>Tipo</th><th>Equipamento / uniforme</th><th>CA</th></tr>
          </thead>
          <tbody>
            {itens.map((i, k) => (
              <tr key={k}>
                <td>{i.motivo}</td>
                <td>{i.quantidade}</td>
                <td>{i.data.split("-").reverse().join("/")}</td>
                <td><Selo cor={i.tipo === "EPI" ? "azul" : "cinza"}>{i.tipo === "EPI" ? "EPI" : "Uniforme"}</Selo></td>
                <td>{i.equipamento}</td>
                <td>{i.ca ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="cartao">
        <h2 className="mb-3 font-semibold">Monitorado por (assinatura eletrônica)</h2>
        <Dl
          itens={[
            ["Assinado por", f.nome],
            ["Perfil", ROTULO_PERFIL[f.perfil]],
            ["Data/hora", dataHora(f.alteradoEm ?? f.dataHora)],
            ["Hash SHA-256 do conteúdo", <span key="h" className="font-mono text-xs break-all">{f.hash}</span>],
          ]}
        />
      </section>
      <BlocoControle ctx={ctx} tipo="FICHA_EPI" id={f.id} autorId={f.userId} verificacao={verificacao} excluido={!!f.excluidoEm} voltarPara="/epi" alterarHref={`/epi/${f.id}/alterar`} historico={historico} />
    </div>
  );
}
