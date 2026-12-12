import { prisma } from "../db";
import { ROTULO_PERFIL } from "../permissions";
import { identidadeParaPdf } from "../servicos/identidade";
import { modeloEfetivo } from "../servicos/rq";
import { CODIGO_RQ_EPI } from "../rq/codigos";
import type { ItemEpi } from "../servicos/epi";
import { fmtDataHora } from "./base";
import { LARGURA_UTIL as W, MARGEM_LATERAL as M, PRETO, VERMELHO, assinaturas, emoldurar, espaco, grade, novoFormulario, paraBuffer, t, type Celula, type InfoCabecalho } from "./formulario";

export const TITULO_RQ32 = "Ficha de Controle de EPI e Uniformes";
const LINHAS_MINIMAS = 6;
const dataBr = (iso: string | null | undefined) => (iso ? iso.split("-").reverse().join("/") : "");

const EMPREGADOR = [
  "Adquirir o tipo adequado de EPI e de uniforme à atividade do colaborador.",
  "Treinar o colaborador sobre o uso.",
  "Fornecer ao colaborador somente EPI aprovado (com CA) pelo órgão competente.",
  "Tornar obrigatório o seu uso e acompanhar o uso do EPI e do uniforme.",
  "Substituí-los imediatamente quando danificados, extraviados ou quando perderem a eficácia.",
  "Comunicar ao órgão competente qualquer irregularidade observada no EPI.",
];
const COLABORADOR = [
  "Usá-los apenas para a finalidade a que se destinam.",
  "Responsabilizar-se por sua guarda e conservação.",
  "Comunicar ao empregador qualquer alteração que os torne impróprios para o uso.",
];

/** Ficha de EPI e Uniformes (RQ 3.2) no modelo da fábrica: impressa para o colaborador assinar cada entrega. */
export async function pdfFichaEpi(tenantId: string, id: string): Promise<Buffer | null> {
  const f = await prisma.fichaEpi.findFirst({ where: { id, tenantId }, include: { tenant: { select: { razaoSocial: true, cidadeUf: true } } } });
  if (!f) return null;
  const [ident, modelo, v] = await Promise.all([
    identidadeParaPdf(tenantId),
    modeloEfetivo(tenantId, CODIGO_RQ_EPI),
    prisma.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo: "FICHA_EPI", registroId: f.id } } }),
  ]);
  const numero = String(f.numero).padStart(4, "0");
  const itens = f.itens as unknown as ItemEpi[];
  const empresa = f.tenant.razaoSocial.toUpperCase();
  const cidade = f.tenant.cidadeUf?.trim() || "____________________";

  const doc = novoFormulario(`${CODIGO_RQ_EPI} nº ${numero} — ${f.nomeColaborador}`);
  const rot = (texto: string, valor: string | null | undefined): Celula => ({ texto: `${texto}: ${valor ?? ""}`, fonte: 9 });
  grade(doc, [{ titulo: "", peso: 72 }, { titulo: "", peso: 28 }], [[{ texto: `NOME: ${f.nomeColaborador}`, negrito: true, fonte: 9 }, rot("REGISTRO", f.registroColaborador)]], { semCabecalho: true, alturaMin: 20 });
  grade(doc, [{ titulo: "", peso: 38 }, { titulo: "", peso: 38 }, { titulo: "", peso: 24 }], [[rot("SETOR", f.setor), rot("FUNÇÃO", f.funcao), rot("DATA", dataBr(f.data))]], { semCabecalho: true, alturaMin: 20 });

  doc
    .moveDown(0.4)
    .fillColor(PRETO)
    .font("Helvetica")
    .fontSize(8)
    .text(t("NR 6.1 — Para os fins de aplicação desta Norma Regulamentadora, considera-se Equipamento de Proteção Individual (EPI) todo dispositivo ou produto de uso individual utilizado pelo trabalhador, destinado à proteção de riscos suscetíveis de ameaçar a segurança e a saúde no trabalho. O uniforme fornecido pela empresa segue as mesmas regras de uso, guarda e conservação (IN MAPA 04/2007, 5.2)."), M, doc.y, { width: W, align: "justify" });
  doc.moveDown(0.4);
  grade(
    doc,
    [{ titulo: "Obrigações do Empregador", peso: 52 }, { titulo: "Obrigações dos Colaboradores", peso: 48 }],
    [[{ texto: EMPREGADOR.map((x) => `•  ${x}`).join("\n"), fonte: 7.8 }, { texto: COLABORADOR.map((x) => `•  ${x}`).join("\n\n"), fonte: 7.8 }]],
    { fonte: 8.5 },
  );

  const caixa = (titulo: string, corpo: string, negrito = false) => {
    espaco(doc, 90);
    doc.moveDown(0.4);
    const y0 = doc.y;
    doc.fillColor(VERMELHO).font("Helvetica-Bold").fontSize(10).text(t(titulo), M + 6, y0 + 4, { width: W - 12, align: "center" });
    doc.fillColor(PRETO).font(negrito ? "Helvetica-Bold" : "Helvetica").fontSize(7.8).text(t(corpo), M + 6, doc.y + 2, { width: W - 12, align: "justify" });
    const y1 = doc.y + 4;
    doc.save().lineWidth(0.8).strokeColor(PRETO).rect(M, y0, W, y1 - y0).stroke().restore();
    doc.y = y1;
  };
  caixa(
    "Termo de Responsabilidade",
    `Recebi da ${empresa} os EPIs e os uniformes relacionados abaixo, os quais desde já me comprometo a sempre usar na execução de minhas tarefas, zelando pela sua perfeita guarda, conservação, uso e funcionamento, de acordo com as orientações e treinamentos recebidos, assumindo também o compromisso de devolvê-los quando solicitado ou por ocasião da rescisão do meu contrato de trabalho.\nEstou ciente e de pleno acordo que o não cumprimento das condições estabelecidas acarretará, além de aplicações de penas disciplinares, inclusive rescisão do meu contrato laboral, outras sanções previstas em lei, em especial as constantes na NR 06 do Ministério do Trabalho.\nNo caso de perda, dano, extravio ou avaria, por negligência minha, dos equipamentos de proteção ou dos uniformes, o respectivo valor será debitado de minha remuneração, o que desde já autorizo.`,
  );
  caixa("Ato Faltoso", "“Constitui ato faltoso do colaborador a recusa injustificada do uso e/ou da conservação dos EPIs (Equipamentos de Proteção Individual) e dos uniformes fornecidos pela empresa” (conforme previsto na legislação vigente, art. 158 e art. 482 da CLT).", true);
  doc.moveDown(0.5).fillColor(PRETO).font("Helvetica").fontSize(8.5).text(t("E para constar, assino a presente para produção dos efeitos legais."), M, doc.y, { width: W });
  doc.moveDown(1.4).text(t(`ASSINATURA DO COLABORADOR ______________________________________________   ${cidade}, ____/____/______`), M, doc.y, { width: W });
  doc.moveDown(0.8);

  const linhas: Celula[][] = itens.map((i) => [
    { texto: i.motivo, fonte: 7.5 },
    { texto: String(i.quantidade), alinhar: "center" },
    { texto: dataBr(i.data), alinhar: "center" },
    `${i.tipo === "UNIFORME" ? "Uniforme" : "EPI"}: ${i.equipamento}`,
    "",
    { texto: i.ca ? `CA: ${i.ca}` : i.tipo === "UNIFORME" ? "—" : "CA:", negrito: !!i.ca },
  ]);
  while (linhas.length < LINHAS_MINIMAS) linhas.push(["", "", "", "", "", { texto: "CA:", negrito: true }]);
  grade(
    doc,
    [
      { titulo: "Motivo", peso: 13 },
      { titulo: "Qtde.", peso: 7, alinhar: "center" },
      { titulo: "Data", peso: 11, alinhar: "center" },
      { titulo: "Tipo de Equipamento / Uniforme", peso: 33 },
      { titulo: "Assinatura do colaborador", peso: 22 },
      { titulo: "CA", peso: 14 },
    ],
    linhas,
    { fonte: 8, alturaMin: 18 },
  );
  if (f.observacoes) doc.moveDown(0.3).fillColor(PRETO).font("Helvetica-Bold").fontSize(8.5).text("Observações: ", M, doc.y, { continued: true }).font("Helvetica").text(t(f.observacoes), { width: W });
  if (f.anexadoEm) {
    doc.moveDown(0.3).fillColor(PRETO).font("Helvetica").fontSize(7.5).text(t(`Ficha assinada pelo colaborador anexada em ${fmtDataHora(f.anexadoEm)} por ${f.anexadoPorNome ?? "—"} (SHA-256 ${f.anexoHash?.slice(0, 16)}…).`), M, doc.y, { width: W });
  }
  if (f.correcoes) doc.fillColor(PRETO).font("Helvetica").fontSize(7.5).text(t(`Ficha alterada ${f.correcoes} vez(es); versões anteriores guardadas no sistema.`), M, doc.y, { width: W });

  assinaturas(
    doc,
    { nome: f.nome, perfil: ROTULO_PERFIL[f.perfil], registro: f.registroProfissional, dataHora: f.alteradoEm ?? f.dataHora, hash: f.hash, ip: f.ip },
    v ? { nome: v.nome, perfil: ROTULO_PERFIL[v.perfil], registro: v.registroProfissional, dataHora: v.dataHora, hash: v.hash, ip: v.ip, parecer: v.parecer } : null,
  );

  const info: InfoCabecalho = {
    codigo: `${CODIGO_RQ_EPI} / POP 03`,
    revisao: modelo?.versao ?? 1,
    dataRevisao: modelo?.dataRevisao ?? null,
    titulo: TITULO_RQ32,
    rodape: `NutriPEC Gestão BPF · ${CODIGO_RQ_EPI} nº ${numero} · documento gerado em ${fmtDataHora(new Date())}`,
  };
  emoldurar(doc, ident, [{ inicio: 0, info }]);
  // sem carimbo "AGUARDANDO ASSINATURA": esta via é impressa para o colaborador assinar; o RT confere depois do arquivamento
  return paraBuffer(doc);
}
