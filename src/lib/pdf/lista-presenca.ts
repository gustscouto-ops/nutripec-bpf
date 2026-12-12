import { prisma } from "../db";
import { identidadeParaPdf } from "../servicos/identidade";
import { modeloEfetivo } from "../servicos/rq";
import { participantesDe } from "../servicos/treinamento";
import { CODIGO_RQ_TREINAMENTO, codigoAtual } from "../rq/codigos";
import type { CampoRq, Respostas } from "../rq/campos";
import { fmtDataHora } from "./base";
import { LARGURA_UTIL as W, MARGEM_LATERAL as M, PRETO, emoldurar, grade, novoFormulario, paraBuffer, t, type Celula, type InfoCabecalho } from "./formulario";

export const TITULO_LISTA_PRESENCA = "Lista de Presença — Registro de Treinamento";
const LINHAS_MINIMAS = 10;

/**
 * Lista de presença do RQ 3.3 no modelo da fábrica (Data, Treinamento por / Ass., Assuntos abordados e
 * carga horária, Nº | Participantes | Assinatura), já com os participantes escolhidos no registro.
 * É impressa para os participantes assinarem e depois anexada ao registro.
 */
export async function pdfListaPresenca(tenantId: string, rqId: string): Promise<Buffer | null> {
  const rq = await prisma.rqExecucao.findFirst({ where: { id: rqId, tenantId }, include: { modelo: true } });
  if (!rq) return null;
  const campos = ((rq.campos as unknown as CampoRq[]).length ? rq.campos : rq.modelo.campos) as unknown as CampoRq[];
  const respostas = (rq.respostas ?? {}) as unknown as Respostas;
  const valor = (id: string) => String(respostas[id]?.valor ?? "").trim();
  const [ident, modelo] = await Promise.all([identidadeParaPdf(tenantId), modeloEfetivo(tenantId, codigoAtual(rq.codigoRq))]);
  const numero = String(rq.numero).padStart(4, "0");
  const nomes = participantesDe(campos, respostas);
  const dataTreino = rq.dataHoraExecucao.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const carga = valor("carga_horaria");
  const assuntos = valor("tema").split(/\n/).map((s) => s.trim()).filter(Boolean);
  while (assuntos.length < 2) assuntos.push("");

  const doc = novoFormulario(`${rq.codigoRq} nº ${numero} — Lista de presença`);
  const rot = (texto: string, v: string): Celula => ({ texto: `${texto} ${v}`, fonte: 9.5 });
  grade(doc, [{ titulo: "", peso: 100 }], [[{ texto: `DATA: ${dataTreino}`, negrito: true, fonte: 9.5 }]], { semCabecalho: true, alturaMin: 22 });
  grade(doc, [{ titulo: "", peso: 60 }, { titulo: "", peso: 40 }], [[rot("Treinamento por:", valor("instrutor")), rot("Ass.:", "")]], { semCabecalho: true, alturaMin: 26 });
  grade(
    doc,
    [{ titulo: "Assuntos abordados", peso: 78 }, { titulo: "Carga horária", peso: 22, alinhar: "center" }],
    assuntos.map((a, i): Celula[] => [`${i + 1}. ${a}`, i === 0 && carga ? { texto: `${carga.replace(".", ",")} h`, alinhar: "center" } : ""]),
    { fonte: 9, alturaMin: 20 },
  );
  // quadro livre (observações do treinamento / material usado)
  doc.moveDown(0.4);
  const y0 = doc.y;
  doc.fillColor(PRETO).font("Helvetica-Bold").fontSize(8).text(t("Observações / material utilizado:"), M + 5, y0 + 4, { width: W - 10 });
  if (rq.observacoes) doc.font("Helvetica").fontSize(8.5).text(t(rq.observacoes), M + 5, doc.y + 2, { width: W - 10 });
  const y1 = Math.max(doc.y + 6, y0 + 48);
  doc.save().lineWidth(0.8).strokeColor(PRETO).rect(M, y0, W, y1 - y0).stroke().restore();
  doc.y = y1 + 6;

  const linhas: Celula[][] = nomes.map((n, i) => [{ texto: String(i + 1).padStart(2, "0"), alinhar: "center" }, n, ""]);
  while (linhas.length < Math.max(LINHAS_MINIMAS, nomes.length + 2)) linhas.push([{ texto: String(linhas.length + 1).padStart(2, "0"), alinhar: "center" }, "", ""]);
  grade(doc, [{ titulo: "Nº", peso: 8, alinhar: "center" }, { titulo: "Participantes", peso: 52 }, { titulo: "Assinatura", peso: 40 }], linhas, { fonte: 9, alturaMin: 22 });

  doc.moveDown(0.4).fillColor(PRETO).font("Helvetica").fontSize(7.5).text(
    t(`Lista vinculada ao ${rq.codigoRq} nº ${numero}, registrado por ${rq.nomeAssinatura} em ${fmtDataHora(rq.dataHoraExecucao)}. Depois de assinada, anexe esta lista ao registro no aplicativo; o RT confere e o registro fica guardado em definitivo.`),
    M,
    doc.y,
    { width: W },
  );

  const info: InfoCabecalho = {
    codigo: `${CODIGO_RQ_TREINAMENTO} / POP 03`,
    revisao: modelo?.versao ?? rq.versaoModelo,
    dataRevisao: modelo?.dataRevisao ?? null,
    titulo: TITULO_LISTA_PRESENCA,
    rodape: `NutriPEC Gestão BPF · ${rq.codigoRq} nº ${numero} · lista de presença gerada em ${fmtDataHora(new Date())}`,
  };
  emoldurar(doc, ident, [{ inicio: 0, info }]);
  return paraBuffer(doc);
}
