import { SoAdminRt } from "@/components/so-admin-rt";
import { codigoAtual } from "@/lib/rq/codigos";
import { pode } from "@/lib/permissions";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ROTULO_PERFIL } from "@/lib/permissions";
import { CODIGO_RQ_RECEBIMENTO, rqArquivadoAte, rqTemGuardaDoisAnos } from "@/lib/servicos/rq";
import { COR_STATUS_NC, ROTULO_STATUS_NC } from "@/lib/servicos/nc";
import type { CampoRq, Respostas } from "@/lib/rq/campos";
import { Alerta, Cabecalho, Dl, Selo } from "@/components/ui";
import { data, dataHora } from "@/lib/formato";
import { AvisoExcluido, BlocoControle } from "@/components/bloco-controle";
import { exclusaoDe } from "@/lib/servicos/controles";
import { historicoCorrecoes } from "@/lib/servicos/correcao";
import { documentoAtual, documentoDoRq, exigeListaPresenca, participantesDe } from "@/lib/servicos/treinamento";
import { AnexarLista } from "../anexar-lista";

export const metadata = { title: "Registro da qualidade" };
const ROT: Record<string, string> = { C: "Conforme", NC: "Não conforme", NA: "N/A" };

export default async function RqDetalhe({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ novo?: string; alterado?: string; lista?: string }> }) {
  const { id } = await params;
  const { novo, alterado, lista } = await searchParams;
  const ctx = await exigirCtx();
  if (!pode(ctx, "controles:ver")) return <SoAdminRt titulo="Registro da qualidade" novo={!!novo} />;
  const rq = await prisma.rqExecucao.findFirst({
    where: { id, tenantId: ctx.tenantId },
    include: { modelo: { include: { pop: true } }, fotos: { where: { removidaEm: null }, orderBy: { createdAt: "asc" } }, naoConformidades: { orderBy: { numero: "asc" } }, verificacao: true },
  });
  if (!rq) notFound();
  if (codigoAtual(rq.codigoRq) === CODIGO_RQ_RECEBIMENTO) redirect(`/recebimento/${rq.id}${novo ? "?novo=1" : ""}`);
  const campos = ((rq.campos as unknown as CampoRq[]).length ? rq.campos : rq.modelo.campos) as unknown as CampoRq[];
  const respostas = rq.respostas as unknown as Respostas;
  const periodo = (rq.cabecalho as { periodo?: string }).periodo;
  const temLista = exigeListaPresenca(campos);
  const documento = documentoDoRq(rq.codigoRq, campos);
  const laudo = !!documento && !documento.imprimir; // laudo (RQ 4.2) ou comprovante (RQ 4.3)
  const [exclusao, historico, anexoLista] = await Promise.all([exclusaoDe("RQ", rq.id), historicoCorrecoes("RQ", rq.id), documento ? documentoAtual(rq.id) : null]);
  const participantes = temLista ? participantesDe(campos, respostas) : [];

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Cabecalho
        titulo={`${rq.codigoRq} nº ${String(rq.numero).padStart(4, "0")}`}
        subtitulo={`POP ${String(rq.modelo.pop.numeroPop).padStart(2, "0")} · ${rq.modelo.titulo}`}
        acoes={<a href={`/api/rq/${rq.id}/pdf`} target="_blank" className="btn-primario">Baixar PDF assinado</a>}
      />
      <AvisoExcluido exclusao={exclusao} />
      {alterado && <Alerta tipo="sucesso">Registro alterado e assinado de novo pelo Monitorado por. Aguarda a conferência do RT.</Alerta>}
      {lista && documento && !anexoLista && (
        <Alerta tipo="aviso">{laudo ? `Registro salvo. Anexe ${documento.artigo} ${documento.rotulo} (PDF ou foto) abaixo.` : "Registro salvo. Imprima a lista de presença, colha as assinaturas dos participantes e anexe a lista assinada abaixo."}</Alerta>
      )}
      {novo && (
        <Alerta tipo={rq.status === "CONFORME" ? "sucesso" : "aviso"}>
          Registro assinado.{rq.naoConformidades.length > 0 && ` ${rq.naoConformidades.length} não conformidade(s) aberta(s) para tratamento do RT.`}
        </Alerta>
      )}
      <section className="cartao">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Selo cor={rq.status === "CONFORME" ? "verde" : "vermelho"}>{rq.status === "CONFORME" ? "Conforme" : "Não conforme"}</Selo>
          {rq.atrasado && <Selo cor="amarelo">Preenchido fora do prazo</Selo>}
          <Selo>formulário rev. {String(rq.versaoModelo).padStart(2, "0")}</Selo>
        </div>
        <Dl
          itens={[
            ["Referência", periodo ?? "—"],
            ["Monitorado por", `${rq.nomeAssinatura} (${ROTULO_PERFIL[rq.perfilAssinatura]})`],
            ["Data/hora", dataHora(rq.dataHoraExecucao)],
            ...(rqTemGuardaDoisAnos(rq.codigoRq) ? [["Arquivado até", `${data(rqArquivadoAte(rq.dataHoraExecucao))} (exclusão automática depois de 2 anos)`] as [string, string]] : []),
            ...(temLista ? [["Guarda", rq.verificacao ? "Guardado em definitivo (sem exclusão automática)" : "Fica guardado em definitivo depois da conferência do RT"] as [string, string]] : []),
            ...(rq.alteradoEm ? [["Última alteração", `${dataHora(rq.alteradoEm)} (${rq.correcoes}ª)`] as [string, string]] : []),
          ]}
        />
      </section>

      <section className="cartao">
        <h2 className="mb-3 font-semibold">Itens verificados</h2>
        <ul className="divide-y divide-slate-100">
          {campos.filter((c) => !c.participantes).map((c) => {
            const r = respostas[c.id];
            const nc = r?.conforme === false;
            return (
              <li key={c.id} className="py-2.5">
                <div className="flex items-start justify-between gap-3">
                  <span>{c.rotulo}</span>
                  <Selo cor={nc ? "vermelho" : r?.valor === "NA" ? "cinza" : "verde"}>
                    {c.tipo === "conformidade" ? ((c.semNa ? { C: "SIM", NC: "NÃO" }[String(r?.valor)] : ROT[String(r?.valor)]) ?? "—") : `${r?.valor ?? "—"} ${c.unidade ?? ""}`}
                  </Selo>
                </div>
                {nc && (
                  <div className="mt-2 rounded-lg bg-red-50 p-3 text-sm">
                    <div><b>Ocorrido:</b> {r.descricaoNc}</div>
                    <div><b>Ação corretiva imediata:</b> {r.acaoCorretiva}</div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {rq.observacoes && <p className="mt-3 text-sm"><b>Observações:</b> {rq.observacoes}</p>}
      </section>

      {temLista && (
        <section className="cartao">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Participantes e lista de presença</h2>
            {anexoLista ? <Selo cor="verde">Lista assinada anexada</Selo> : <Selo cor="amarelo">Falta anexar a lista assinada</Selo>}
          </div>
          <ol className="mb-4 grid list-decimal gap-x-6 gap-y-1 pl-5 text-sm sm:grid-cols-2">
            {participantes.map((n) => <li key={n}>{n}</li>)}
          </ol>
          {participantes.length === 0 && <p className="mb-3 text-sm text-slate-500">Nenhum participante informado.</p>}
          {anexoLista && (
            <p className="mb-3 text-sm text-slate-600">
              Anexada em {dataHora(anexoLista.dataHora)} por {anexoLista.userNome} · <span className="font-mono text-xs">SHA-256 {anexoLista.hashArquivo.slice(0, 16)}…</span>
            </p>
          )}
          <div className="flex flex-wrap items-start gap-3">
            <a href={`/api/rq/${rq.id}/lista-presenca`} target="_blank" className="btn-secundario px-3 py-1.5 text-sm">Imprimir lista de presença</a>
            {anexoLista && <a href={`/api/rq/${rq.id}/anexo`} target="_blank" className="btn-secundario px-3 py-1.5 text-sm">Ver lista assinada</a>}
            {!rq.verificacao && !rq.excluidoEm && <AnexarLista id={rq.id} trocar={!!anexoLista} />}
          </div>
          {!anexoLista && !rq.verificacao && <p className="mt-3 text-xs text-slate-500">O RT só confere o registro depois que a lista assinada for anexada.</p>}
        </section>
      )}

      {laudo && documento && (
        <section className="cartao">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{documento.titulo}</h2>
            {anexoLista ? <Selo cor="verde">Anexado</Selo> : <Selo cor="amarelo">Falta anexar {documento.artigo} {documento.nome}</Selo>}
          </div>
          {anexoLista && (
            <p className="mb-3 text-sm text-slate-600">
              {anexoLista.nome ?? documento.nome} · anexado em {dataHora(anexoLista.dataHora)} por {anexoLista.userNome} · <span className="font-mono text-xs">SHA-256 {anexoLista.hashArquivo.slice(0, 16)}…</span>
            </p>
          )}
          <div className="flex flex-wrap items-start gap-3">
            {anexoLista && <a href={`/api/rq/${rq.id}/anexo`} target="_blank" className="btn-secundario px-3 py-1.5 text-sm">Ver {documento.nome}</a>}
            {!rq.verificacao && !rq.excluidoEm && <AnexarLista id={rq.id} trocar={!!anexoLista} nome={documento.nome} artigo={documento.artigo} rotulo={`${documento.nome} (PDF ou foto)`} />}
          </div>
          {!anexoLista && !rq.verificacao && <p className="mt-3 text-xs text-slate-500">O RT só confere o registro depois que {documento.artigo} {documento.nome} for anexad{documento.artigo}.</p>}
        </section>
      )}

      {rq.naoConformidades.length > 0 && (
        <details className="cartao" open>
          <summary className="cursor-pointer font-semibold">Quadro das não conformidades encontradas ({rq.naoConformidades.length})</summary>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-3">NC</th>
                  <th className="py-2 pr-3">Não conformidade</th>
                  <th className="py-2 pr-3">Ação imediata</th>
                  <th className="py-2">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rq.naoConformidades.map((n) => (
                  <tr key={n.id}>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      <Link href={`/nao-conformidades/${n.id}`} className="link">{String(n.numero).padStart(4, "0")}</Link>
                    </td>
                    <td className="py-2 pr-3">
                      <div className="font-medium">{n.titulo}</div>
                      <div className="text-slate-600">{n.descricao}</div>
                    </td>
                    <td className="py-2 pr-3">{n.acaoImediata}</td>
                    <td className="py-2"><Selo cor={COR_STATUS_NC[n.status]}>{ROTULO_STATUS_NC[n.status]}</Selo></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      {rq.fotos.length > 0 && (
        <section className="cartao">
          <h2 className="mb-3 font-semibold">Evidências fotográficas</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {rq.fotos.map((f) => (
              <a key={f.id} href={`/api/fotos/${f.id}`} target="_blank" className="overflow-hidden rounded-lg border border-slate-200">
                <img src={`/api/fotos/${f.id}`} alt={f.descricao ?? "Foto"} className="aspect-[4/3] w-full object-cover" />
                {f.descricao && <div className="p-2 text-sm">{f.descricao}</div>}
              </a>
            ))}
          </div>
        </section>
      )}

      <section className="cartao">
        <h2 className="mb-2 font-semibold">Assinatura eletrônica do monitor</h2>
        <p className="font-mono text-xs break-all text-slate-600">SHA-256: {rq.hashAssinatura}</p>
      </section>

      <BlocoControle
        ctx={ctx}
        tipo="RQ"
        id={rq.id}
        autorId={rq.userIdAssinatura}
        verificacao={rq.verificacao}
        excluido={!!rq.excluidoEm}
        naoConforme={rq.status === "NAO_CONFORME"}
        voltarPara="/rqs"
        alterarHref={`/rqs/${rq.id}/alterar`}
        historico={historico}
      />
    </div>
  );
}
