import PDFDocument from "pdfkit";
import { identidadeParaPdf } from "../servicos/identidade";
import { GRUPOS_MATRIZ, celulaVermelha, matrizDaEmpresa } from "../servicos/matriz";
import { fmtData, fmtDataHora, paraBuffer } from "./base";
import { t } from "./formulario";

const VERDE = "#00B050";
const VERMELHO = "#E8413A";
const PRETO = "#111111";

/** PL 01 / POP 05 — Matriz de Sensibilidade, no modelo da fábrica (A4 deitado). */
export async function pdfMatriz(tenantId: string): Promise<Buffer> {
  const [{ itens, revisao, tipos }, ident] = await Promise.all([matrizDaEmpresa(tenantId), identidadeParaPdf(tenantId)]);
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margins: { top: 24, bottom: 24, left: 24, right: 24 }, bufferPages: true, info: { Title: "PL 01 / POP 05 - Matriz de Sensibilidade", Creator: "NutriPEC Gestão BPF" } });
  const X = 24;
  const W = doc.page.width - 48;
  const cor = (g: number) => GRUPOS_MATRIZ.find((x) => x.grupo === g)?.cor ?? "#dddddd";
  const n = Math.max(itens.length, 1);

  // cabeçalho
  const logoW = 110;
  const nomeW = 190;
  const ordW = 44;
  const grW = 26;
  const ladoW = 26; // faixa "PRODUZIDO EM SEQUÊNCIA"
  const fixa = ladoW + grW + nomeW + ordW;
  const colW = (W - fixa) / n;
  const cabH = 52;
  const y0 = 24;
  doc.lineWidth(0.8).strokeColor(PRETO);
  doc.rect(X, y0, W, cabH).stroke();
  doc.rect(X, y0, logoW, cabH).stroke();
  if (ident.logo) {
    try {
      doc.image(ident.logo.conteudo, X + 4, y0 + 4, { fit: [logoW - 8, cabH - 8], align: "center", valign: "center" });
    } catch {
      /* sem logo */
    }
  }
  doc.fillColor(PRETO).font("Helvetica-Bold").fontSize(12).text(t(ident.nomeCabecalho.toUpperCase()), X + logoW + 6, y0 + 8, { width: W - logoW - 230, align: "center" });
  doc.fontSize(11).text("PL 01 / POP 05  -  MATRIZ DE SENSIBILIDADE", X + logoW + 6, y0 + 30, { width: W - logoW - 230, align: "center" });
  doc.fontSize(10).text(`REVISÃO: ${String(revisao?.revisao ?? 0).padStart(2, "0")}`, X + W - 220, y0 + 20, { width: 100, align: "center" });
  doc.text(`Data: ${revisao ? fmtData(revisao.dataHora) : "___/___/____"}`, X + W - 120, y0 + 20, { width: 116, align: "center" });

  // cabeçalho da tabela
  let y = y0 + cabH + 6;
  const hTit = 34;
  doc.rect(X + ladoW + grW, y, nomeW, hTit).fillAndStroke("#92D050", PRETO);
  doc.fillColor(PRETO).font("Helvetica-Bold").fontSize(8).text("SENTIDO FIXO DA ORDEM DE PRODUÇÃO", X + ladoW + grW + 2, y + 5, { width: nomeW - 4, align: "center" });
  doc.text("NOME DOS PRODUTOS", X + ladoW + grW + 2, y + 21, { width: nomeW - 4, align: "center" });
  doc.rect(X + ladoW + grW + nomeW, y, ordW, hTit).fillAndStroke("#92D050", PRETO);
  doc.fillColor(PRETO).fontSize(6.5).text("Ordem de Produção", X + ladoW + grW + nomeW + 1, y + 6, { width: ordW - 2, align: "center" });
  itens.forEach((it, j) => {
    const cx = X + fixa + j * colW;
    doc.rect(cx, y, colW, hTit).fillAndStroke(cor(it.grupo), PRETO);
    doc.fillColor(PRETO).font("Helvetica").fontSize(Math.min(10, colW * 0.45)).text(String(j + 1), cx, y + hTit / 2 - 5, { width: colW, align: "center" });
  });
  y += hTit;

  // linhas
  const disponivel = doc.page.height - 24 - y - 92;
  // com poucos produtos as linhas crescem para caber os rótulos verticais (Grupo N / PRODUZIDO EM SEQUÊNCIA)
  const rowH = Math.min(disponivel / n, Math.max(10, 22, 130 / n));
  const fonte = Math.min(9, rowH * 0.5);
  const yTabela = y;
  itens.forEach((it, i) => {
    const yy = yTabela + i * rowH;
    doc.rect(X + ladoW + grW, yy, nomeW, rowH).fillAndStroke(cor(it.grupo), PRETO);
    doc.fillColor(PRETO).font("Helvetica-Bold").fontSize(fonte).text(t(it.nome), X + ladoW + grW + 3, yy + rowH / 2 - fonte / 2, { width: nomeW - 6, align: "center", lineBreak: false, ellipsis: true });
    doc.rect(X + ladoW + grW + nomeW, yy, ordW, rowH).fillAndStroke(cor(it.grupo), PRETO);
    doc.fillColor(PRETO).font("Helvetica").fontSize(fonte).text(`${i + 1}º`, X + ladoW + grW + nomeW, yy + rowH / 2 - fonte / 2, { width: ordW, align: "center" });
    itens.forEach((col, j) => {
      doc.rect(X + fixa + j * colW, yy, colW, rowH).fillAndStroke(celulaVermelha(it.grupo, col.grupo) ? VERMELHO : VERDE, PRETO);
    });
  });
  // faixa dos grupos
  for (const g of GRUPOS_MATRIZ) {
    const linhas = itens.map((it, i) => ({ it, i })).filter((x) => x.it.grupo === g.grupo);
    if (!linhas.length) continue;
    const gy = yTabela + linhas[0].i * rowH;
    const gh = linhas.length * rowH;
    doc.rect(X + ladoW, gy, grW, gh).fillAndStroke(g.cor, PRETO);
    if (gh < 50) {
      doc.fillColor(PRETO).font("Helvetica-Bold").fontSize(11).text(String(g.grupo), X + ladoW, gy + gh / 2 - 5, { width: grW, align: "center", lineBreak: false });
    } else {
      doc.save().translate(X + ladoW + grW / 2, gy + gh / 2).rotate(-90);
      doc.fillColor(PRETO).font("Helvetica-Bold").fontSize(11).text(`Grupo ${g.grupo}`, -gh / 2, -5.5, { width: gh, align: "center", lineBreak: false });
      doc.restore();
    }
  }
  const totalH = itens.length * rowH;
  if (totalH) {
    doc.rect(X, yTabela, ladoW, totalH).stroke();
    const fl = Math.max(5, Math.min(11, totalH / 15));
    doc.save().translate(X + ladoW / 2, yTabela + totalH / 2).rotate(-90);
    doc.fillColor(PRETO).font("Helvetica-Bold").fontSize(fl).text("PRODUZIDO EM SEQUÊNCIA", -totalH / 2, -fl / 2, { width: totalH, align: "center", lineBreak: false });
    doc.restore();
  }

  // legenda
  y = yTabela + totalH + 10;
  const leg = (cx: number, yy: number, fundo: string, texto: string, largura = 70) => {
    doc.rect(cx, yy, largura, 9).fill(fundo);
    doc.fillColor(PRETO).font("Helvetica").fontSize(7.5).text(t(texto), cx + largura + 4, yy + 1, { lineBreak: false });
  };
  leg(X + ladoW + grW, y, VERDE, "O Verde, significa que o produto a ser produzido na sequência fixa não precisa de limpeza prévia ao mudar de grupo.");
  leg(X + ladoW + grW, y + 11, VERMELHO, "O Vermelho, significa que se o produto inverter a sequência a ser produzido do grupo maior para um grupo menor precisa realizar a limpeza prévia (flushing).");
  GRUPOS_MATRIZ.forEach((g, i) => {
    const yy = y + 26 + i * 10;
    doc.rect(X + 300, yy, 90, 9).fill(g.cor);
    doc.fillColor(PRETO).font("Helvetica").fontSize(7.5).text(`GRUPO ${g.grupo}`, X + 300, yy + 1, { width: 90, align: "center", lineBreak: false });
    doc.text(t(g.descricao), X + 394, yy + 1, { lineBreak: false });
  });
  const flushings = tipos.filter((x) => x.ativo).map((x) => `${x.nome} = ${x.codigo}`).join("   ·   ");
  doc.fillColor(PRETO).font("Helvetica").fontSize(7).text(t(`Tipos de flushing (lote = código + nº da ordem + data de fabricação): ${flushings}`), X + ladoW + grW, y + 60, { width: W - ladoW - grW, lineBreak: false });
  doc.fillColor("#666666").fontSize(6.5).text(t(`NutriPEC Gestão BPF · PL 01 rev. ${String(revisao?.revisao ?? 0).padStart(2, "0")}${revisao ? ` por ${revisao.userNome}` : ""} · gerado em ${fmtDataHora(new Date())}`), X, doc.page.height - 34, { width: W, lineBreak: false });
  return paraBuffer(doc);
}
