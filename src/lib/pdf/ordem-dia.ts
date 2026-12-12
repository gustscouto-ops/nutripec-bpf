import { prisma, num } from "../db";
import { ROTULO_PERFIL } from "../permissions";
import { identidadeParaPdf } from "../servicos/identidade";
import { modeloEfetivo } from "../servicos/rq";
import { codigoLoteProduto } from "../lote";
import { fmtDataHora } from "./base";
import { assinaturas, emoldurar, grade, marcaDagua, novoFormulario, paraBuffer, FUNDO, type Celula, type InfoCabecalho } from "./formulario";

export const CODIGO_RQ_ORDEM_DIA = "RQ 5.1";
export const TITULO_RQ51 = "Montagem da Ordem de Produção do Dia";
const LINHAS_MINIMAS = 18;
const DIAS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
const n2 = (v: number, casas = 2) => v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });

/** RQ 5.1 — Ordem de Produção do Dia (relatório no modelo da fábrica), com as assinaturas do Monitor e do RT. */
export async function pdfOrdemDia(tenantId: string, id: string): Promise<Buffer | null> {
  const o = await prisma.ordemDia.findFirst({
    where: { id, tenantId },
    include: { itens: { orderBy: { sequencia: "asc" }, include: { produto: { select: { nome: true, tamanhoBateladaKg: true } }, producao: { select: { codigoLoteProduzido: true, excluidoEm: true } } } } },
  });
  if (!o) return null;
  const [ident, modelo, v] = await Promise.all([
    identidadeParaPdf(tenantId),
    modeloEfetivo(tenantId, CODIGO_RQ_ORDEM_DIA),
    prisma.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo: "ORDEM_DIA", registroId: o.id } } }),
  ]);
  const dataProd = new Date(`${o.data}T12:00:00-03:00`);
  const dataBr = o.data.split("-").reverse().join("/");
  const doc = novoFormulario(`${CODIGO_RQ_ORDEM_DIA} — Ordem de Produção do Dia ${dataBr}`);

  const linhas: Celula[][] = [];
  let totalKg = 0;
  let totalSacos = 0;
  for (const i of o.itens) {
    if (i.limpezaPrevia) {
      linhas.push([
        { texto: `${i.numeroFlushing ? `${i.numeroFlushing}º - ` : ""}LIMPEZA: ${(i.tipoFlushingNome ?? "Flushing").toUpperCase()}`, negrito: true },
        { texto: "-", alinhar: "center" },
        { texto: "-", alinhar: "center" },
        { texto: i.loteFlushing ?? "", alinhar: "center" },
        { texto: "-", alinhar: "center" },
        { texto: n2(num(i.fubaRealKg ?? i.fubaKg)), alinhar: "right" },
      ]);
    }
    const qtd = num(i.quantidadeKg);
    const batelada = i.bateladaKg != null ? num(i.bateladaKg) : num(i.produto.tamanhoBateladaKg);
    const batidas = i.batidas != null ? num(i.batidas) : batelada ? qtd / batelada : 0;
    const sacos = num(i.sacos);
    totalKg += qtd;
    totalSacos += sacos;
    const lote = i.producao && !i.producao.excluidoEm ? i.producao.codigoLoteProduzido : codigoLoteProduto(i.numeroOrdem ?? i.sequencia, dataProd);
    linhas.push([
      `${i.numeroOrdem ?? i.sequencia}º - ${i.produto.nome}`,
      { texto: n2(batidas), alinhar: "center", fundo: FUNDO },
      { texto: n2(batelada), alinhar: "center", fundo: FUNDO },
      { texto: lote, alinhar: "center", fundo: FUNDO },
      { texto: n2(sacos, 1), alinhar: "center" },
      { texto: n2(qtd), alinhar: "right" },
    ]);
  }
  while (linhas.length < LINHAS_MINIMAS) linhas.push(["", { texto: "", fundo: FUNDO }, { texto: "", fundo: FUNDO }, { texto: "", fundo: FUNDO }, "", ""]);
  linhas.push([
    { texto: "TOTAL PRODUZIDO NO DIA (kg)", negrito: true },
    "",
    "",
    "",
    { texto: n2(totalSacos, 1), negrito: true, alinhar: "center" },
    { texto: n2(totalKg), negrito: true, alinhar: "right" },
  ]);

  grade(doc, [{ titulo: "", peso: 100 }], [[{ texto: `ORDEM DE PRODUÇÃO DO DIA - ${DIAS[dataProd.getUTCDay()]}, ${dataBr}`, negrito: true, alinhar: "center", fonte: 11 }]], { semCabecalho: true, alturaMin: 22 });
  grade(
    doc,
    [
      { titulo: "Produto a ser fabricado (sequência)", peso: 34 },
      { titulo: "Nº de Batidas", peso: 11, alinhar: "center" },
      { titulo: "Batida (kg)", peso: 12, alinhar: "center" },
      { titulo: "Lote", peso: 17, alinhar: "center" },
      { titulo: "Sacos", peso: 10, alinhar: "center" },
      { titulo: "Quantidade a Produzir (kg)", peso: 16, alinhar: "right" },
    ],
    linhas,
    { fonte: 8.5, alturaMin: 17 },
  );
  if (o.observacoes) doc.moveDown(0.3).font("Helvetica-Bold").fontSize(8.5).text("Observações: ", { continued: true }).font("Helvetica").text(o.observacoes);

  assinaturas(
    doc,
    { nome: o.userNome, perfil: ROTULO_PERFIL[o.perfil], dataHora: o.createdAt, hash: o.hash },
    v ? { nome: v.nome, perfil: ROTULO_PERFIL[v.perfil], registro: v.registroProfissional, dataHora: v.dataHora, hash: v.hash, ip: v.ip, parecer: v.parecer } : null,
  );

  const info: InfoCabecalho = {
    codigo: `${CODIGO_RQ_ORDEM_DIA} / POP 05`,
    revisao: modelo?.versao ?? 1,
    dataRevisao: modelo?.dataRevisao ?? null,
    titulo: TITULO_RQ51,
    rodape: `NutriPEC Gestão BPF · ${CODIGO_RQ_ORDEM_DIA} nº ${String(o.numero).padStart(4, "0")} · gerado em ${fmtDataHora(new Date())}`,
  };
  const total = doc.bufferedPageRange().count;
  if (!v) marcaDagua(doc, Array.from({ length: total }, (_, i) => i));
  emoldurar(doc, ident, [{ inicio: 0, info }]);
  return paraBuffer(doc);
}
