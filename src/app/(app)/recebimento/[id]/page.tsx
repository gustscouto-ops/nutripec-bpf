import { SoAdminRt } from "@/components/so-admin-rt";
import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pode, ROTULO_PERFIL } from "@/lib/permissions";
import type { CampoRq, Respostas } from "@/lib/rq/campos";
import { ROTULO_TIPO_CARGA, arquivadoAte, type CabecalhoRecebimento } from "@/lib/servicos/recebimento";
import { Alerta, Cabecalho, Dl, Selo } from "@/components/ui";
import { COR_STATUS_LOTE, ROTULO_STATUS_LOTE, data, dataHora, kg } from "@/lib/formato";
import { COR_STATUS_NC, ROTULO_STATUS_NC } from "@/lib/servicos/nc";
import { DecisaoRt } from "./decisao";
import { AvisoExcluido, BlocoControle } from "@/components/bloco-controle";
import { exclusaoDe, situacaoControle } from "@/lib/servicos/controles";
import { historicoCorrecoes } from "@/lib/servicos/correcao";

export const metadata = { title: "Recebimento" };

const ROT_RESP: Record<string, string> = { C: "SIM", NC: "NÃO", NA: "N.A" };

export default async function RecebimentoDetalhe({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ novo?: string; alterado?: string }> }) {
  const { id } = await params;
  const { novo, alterado } = await searchParams;
  const ctx = await exigirCtx();
  if (!pode(ctx, "controles:ver")) return <SoAdminRt titulo="Recebimento de carga" novo={!!novo} lancar={{ href: "/recebimento", rotulo: "+ Registrar outra entrada" }} />;
  const rq = await prisma.rqExecucao.findFirst({
    where: { id, tenantId: ctx.tenantId },
    include: { modelo: { include: { pop: true } }, fotos: { where: { removidaEm: null }, orderBy: { createdAt: "asc" } }, loteMp: true, naoConformidades: { orderBy: { numero: "asc" } }, verificacao: true },
  });
  if (!rq) notFound();
  const c = rq.cabecalho as unknown as CabecalhoRecebimento;
  const respostas = rq.respostas as unknown as Respostas;
  const campos = ((rq.campos as unknown as CampoRq[]).length ? rq.campos : rq.modelo.campos) as unknown as CampoRq[]; // campos da revisão em que foi assinado
  const lote = rq.loteMp;
  const [exclusao, situacao, historico] = await Promise.all([
    lote ? exclusaoDe("ENTRADA_MP", lote.id) : exclusaoDe("RQ", rq.id),
    situacaoControle(prisma, ctx.tenantId, "RQ", rq.id),
    historicoCorrecoes("RQ", rq.id),
  ]);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {alterado && <Alerta tipo="sucesso">Registro alterado e assinado de novo pelo Monitorado por. Aguarda a conferência do RT.</Alerta>}
      <Cabecalho
        titulo={`${rq.modelo.codigoRq} nº ${String(rq.numero).padStart(4, "0")}`}
        subtitulo={`POP 0${rq.modelo.pop.numeroPop} · Controle de Entrada de Matéria-Prima (Registro 02)`}
        acoes={
          <>
            <a href={`/api/rq/${rq.id}/pdf`} target="_blank" className="btn-primario">Baixar PDF assinado</a>
            {lote && <Link href={`/rastreabilidade/lote-mp/${lote.id}`} className="btn-secundario">Rastrear lote</Link>}
          </>
        }
      />
      <AvisoExcluido exclusao={exclusao} />
      {novo && (
        <Alerta tipo={rq.status === "CONFORME" ? "sucesso" : "aviso"}>
          Registro assinado. Nº do Lote <b className="font-mono">{c.codigoLoteInterno}</b>{" "}
          {rq.status === "CONFORME" ? "liberado para produção." : "em quarentena aguardando decisão do RT."}
        </Alerta>
      )}

      <section className="cartao">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="font-mono text-3xl font-bold">{c.codigoLoteInterno}</div>
          <Selo cor={rq.status === "CONFORME" ? "verde" : "vermelho"}>{rq.status === "CONFORME" ? "Inspeção conforme" : "Inspeção não conforme"}</Selo>
          {lote && <Selo cor={COR_STATUS_LOTE[lote.status]}>Lote {ROTULO_STATUS_LOTE[lote.status].toLowerCase()}</Selo>}
        </div>
        <Dl
          itens={[
            ["Produto", c.materiaPrima.nome],
            ["Data recebimento", <>{c.dataRecebimento ? data(`${c.dataRecebimento}T12:00:00Z`) : data(rq.dataHoraExecucao)}{lote && <div className="text-xs text-slate-500">Arquivado até {data(arquivadoAte(lote.dataRecebimento))}</div>}</>],
            ["Fornecedor", <>{c.fornecedor.razaoSocial}<div className="text-xs text-slate-500">CNPJ/CPF {c.fornecedor.cnpj ?? "—"} · MAPA {c.fornecedor.registroMapa ?? "—"}</div></>],
            ["Nº Nota Fiscal", c.numeroNf || "—"],
            ["Quantidade", kg(c.quantidadeKg)],
            ["Número de Lote", c.loteFornecedor],
            ["Fabricação / validade", `${data(c.dataFabricacao && `${c.dataFabricacao}T12:00:00Z`)} / ${data(c.dataValidade && `${c.dataValidade}T12:00:00Z`)}`],
            ["Tipo", c.tipo ? ROTULO_TIPO_CARGA[c.tipo] : "—"],
            ["Placa / Motorista", [c.placaVeiculo, c.motorista, c.transportadora].filter(Boolean).join(" / ") || "—"],
            ["Data/hora do registro", dataHora(rq.dataHoraExecucao)],
          ]}
        />
      </section>

      <section className="cartao">
        <h2 className="mb-3 font-semibold">Avaliação do recebimento</h2>
        <ul className="divide-y divide-slate-100">
          {campos.map((campo) => {
            const r = respostas[campo.id];
            const nc = r && r.conforme === false;
            return (
              <li key={campo.id} className="py-2.5">
                <div className="flex items-start justify-between gap-3">
                  <span>{campo.rotulo}</span>
                  <span className="shrink-0">
                    {campo.tipo === "numerico" ? (
                      <Selo cor={nc ? "vermelho" : r?.valor === "NA" ? "cinza" : "verde"}>{r?.valor === "NA" ? "N.A" : `${String(r?.valor ?? "—")} ${campo.unidade ?? ""}`}</Selo>
                    ) : (
                      <Selo cor={nc ? "vermelho" : r?.valor === "NA" ? "cinza" : "verde"}>{ROT_RESP[String(r?.valor)] ?? "—"}</Selo>
                    )}
                  </span>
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

      {rq.naoConformidades.length > 0 && (
        <section className="cartao">
          <h2 className="mb-3 font-semibold">Não conformidades abertas por este recebimento</h2>
          <ul className="space-y-2">
            {rq.naoConformidades.map((n) => (
              <li key={n.id} className="flex items-center justify-between gap-2">
                <Link href={`/nao-conformidades/${n.id}`} className="link">NC {String(n.numero).padStart(4, "0")} — {n.titulo}</Link>
                <Selo cor={COR_STATUS_NC[n.status]}>{ROTULO_STATUS_NC[n.status]}</Selo>
              </li>
            ))}
          </ul>
        </section>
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
        <h2 className="mb-3 font-semibold">Monitorado por (assinatura eletrônica)</h2>
        <Dl
          itens={[
            ["Assinado por", rq.nomeAssinatura],
            ["Perfil", ROTULO_PERFIL[rq.perfilAssinatura]],
            ["Data/hora", dataHora(rq.dataHoraExecucao)],
            ["Hash SHA-256 do conteúdo", <span key="h" className="font-mono text-xs break-all">{rq.hashAssinatura}</span>],
          ]}
        />
      </section>

      <BlocoControle
        ctx={ctx}
        tipo="ENTRADA_MP"
        id={rq.id}
        autorId={rq.userIdAssinatura}
        verificacao={rq.verificacao}
        excluido={!!rq.excluidoEm}
        naoConforme={rq.status === "NAO_CONFORME"}
        bloqueioExclusao={situacao.bloqueio}
        voltarPara="/recebimento"
        alterarHref={`/rqs/${rq.id}/alterar`}
        historico={historico}
      />

      {lote && lote.status !== "QUARENTENA" && lote.decisaoRtEm && (
        <section className="cartao">
          <h2 className="mb-2 font-semibold">Decisão do Responsável Técnico</h2>
          <p className="text-sm">
            <Selo cor={COR_STATUS_LOTE[lote.status]}>{ROTULO_STATUS_LOTE[lote.status]}</Selo> por {lote.decisaoRtNome} em {dataHora(lote.decisaoRtEm)}
          </p>
          <p className="mt-2 text-sm">{lote.decisaoRtMotivo}</p>
        </section>
      )}

      {lote?.status === "QUARENTENA" &&
        (pode(ctx, "lote:decidir") ? (
          <DecisaoRt loteId={lote.id} nomeUsuario={ctx.nome} />
        ) : (
          <Alerta tipo="aviso">Lote em quarentena: aguarda decisão do Responsável Técnico. Não pode ser usado na produção.</Alerta>
        ))}
    </div>
  );
}
