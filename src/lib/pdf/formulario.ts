import PDFDocument from "pdfkit";
import { ROTULO_PERFIL } from "../permissions";
import { padraoDoCampo, type CampoRq, type Respostas } from "../rq/campos";
import type { Identidade } from "../servicos/identidade";
import { fmtData, fmtDataHora, paraBuffer } from "./base";

/**
 * Folha dos registros da qualidade no padrão dos formulários da fábrica:
 * cabeçalho com logo, nome da empresa, código (RQ/POP), revisão, data da revisão e título do RQ;
 * rodapé com quem elabora e verifica (RT), monitora (controle de qualidade) e aprova (proprietário).
 * Serve ao registro preenchido e assinado.
 */

export const LARG_PAGINA = 595.28;
const M = 36; // margem lateral
const TOPO = 26;
const ALT_CAB = 74;
const ALT_ROD = 42;
const W = LARG_PAGINA - 2 * M;
const PRETO = "#111827";
const CINZA = "#6b7280";
const FUNDO = "#e5e7eb";
const VERMELHO = "#b91c1c";
const VERDE = "#15803d";

export type Doc = PDFKit.PDFDocument;

export type InfoCabecalho = {
  codigo: string; // "RQ 6.3 / POP 06"
  revisao: number;
  dataRevisao: Date | null;
  titulo: string;
  rodape: string; // texto pequeno abaixo do quadro de responsáveis
};

/** Helvetica/Times padrão do PDF só têm o conjunto WinAnsi: troca o que não cabe nele. */
const TROCAS: Record<string, string> = { "→": "->", "←": "<-", "≤": "<=", "≥": ">=", "−": "-", "✓": "OK", "×": "x" };
const WIN_ANSI_EXTRA = new Set("–—‘’‚“”„•…€™ŒœŠšŸŽžƒˆ˜‰‹›†‡");
export function t(texto: string | number | null | undefined): string {
  return Array.from(String(texto ?? ""))
    .map((c) => TROCAS[c] ?? (c.charCodeAt(0) <= 0xff || WIN_ANSI_EXTRA.has(c) ? c : "?"))
    .join("");
}

export const rev = (n: number) => String(n).padStart(2, "0");

export function novoFormulario(titulo: string): Doc {
  return new PDFDocument({
    size: "A4",
    margins: { top: TOPO + ALT_CAB + 14, bottom: ALT_ROD + 40, left: M, right: M },
    bufferPages: true,
    info: { Title: t(titulo), Creator: "NutriPEC Gestão BPF" },
  });
}

const limite = (doc: Doc) => doc.page.height - doc.page.margins.bottom;

export function espaco(doc: Doc, altura: number) {
  if (doc.y + altura > limite(doc)) doc.addPage();
}

// ───────────────────────── Cabeçalho e rodapé ─────────────────────────

function desenharCabecalho(doc: Doc, ident: Identidade, info: InfoCabecalho) {
  const x = M;
  const y = TOPO;
  const logoW = 104;
  const l1 = 32;
  const l2 = 20;
  const l3 = ALT_CAB - l1 - l2;
  doc.save().lineWidth(0.8).strokeColor(PRETO);
  doc.rect(x, y, W, ALT_CAB).stroke();
  doc.moveTo(x + logoW, y).lineTo(x + logoW, y + l1 + l2).stroke();
  doc.moveTo(x + logoW, y + l1).lineTo(x + W, y + l1).stroke();
  doc.moveTo(x, y + l1 + l2).lineTo(x + W, y + l1 + l2).stroke();
  const resto = W - logoW;
  const c1 = resto * 0.42;
  const c2 = resto * 0.24;
  doc.moveTo(x + logoW + c1, y + l1).lineTo(x + logoW + c1, y + l1 + l2).stroke();
  doc.moveTo(x + logoW + c1 + c2, y + l1).lineTo(x + logoW + c1 + c2, y + l1 + l2).stroke();
  doc.restore();

  if (ident.logo) {
    try {
      doc.image(ident.logo.conteudo, x + 4, y + 3, { fit: [logoW - 8, l1 + l2 - 6], align: "center", valign: "center" });
    } catch {
      /* imagem inválida: cabeçalho sem logo */
    }
  }
  doc.fillColor(PRETO).font("Times-Bold");
  let tam = 17;
  doc.fontSize(tam);
  while (tam > 10 && doc.widthOfString(t(ident.nomeCabecalho)) > resto - 12) doc.fontSize(--tam);
  doc.text(t(ident.nomeCabecalho), x + logoW + 6, y + (l1 - tam) / 2 + 1, { width: resto - 12, align: "center", lineBreak: false });
  doc.font("Times-Bold").fontSize(9);
  const yl2 = y + l1 + (l2 - 9) / 2 + 1;
  doc.text(t(`Código: ${info.codigo}`), x + logoW, yl2, { width: c1, align: "center", lineBreak: false });
  doc.text(`Revisão: ${rev(info.revisao)}`, x + logoW + c1, yl2, { width: c2, align: "center", lineBreak: false });
  doc.text(`Data: ${info.dataRevisao ? fmtData(info.dataRevisao) : "___/___/______"}`, x + logoW + c1 + c2, yl2, { width: resto - c1 - c2, align: "center", lineBreak: false });
  doc.fontSize(10);
  let titulo = t(info.titulo);
  while (doc.widthOfString(titulo) > W - 12 && titulo.length > 10) titulo = `${titulo.slice(0, -2).trimEnd()}…`;
  doc.text(titulo, x + 6, y + l1 + l2 + (l3 - 10) / 2 + 1, { width: W - 12, align: "center", lineBreak: false });
}

function desenharRodape(doc: Doc, ident: Identidade, info: InfoCabecalho, pagina: number, total: number) {
  const y = doc.page.height - 30 - ALT_ROD;
  const larg = W * 0.86;
  const x = M + (W - larg) / 2;
  const col = larg / 3;
  doc.save().lineWidth(0.8).strokeColor(PRETO).rect(x, y, larg, ALT_ROD).stroke();
  doc.moveTo(x + col, y).lineTo(x + col, y + ALT_ROD).stroke();
  doc.moveTo(x + 2 * col, y).lineTo(x + 2 * col, y + ALT_ROD).stroke();
  doc.restore();
  const blocos: [string, string, string][] = [
    ["Elaborado e Verificado por:", ident.rtNome, `(Responsável Técnico${ident.rtRegistro ? ` - ${ident.rtRegistro}` : ""})`],
    ["Monitorado por:", ident.controleQualidade, "(Controle de Qualidade)"],
    ["Aprovado por:", ident.proprietario, "(Proprietário)"],
  ];
  // cada linha encolhe a fonte até caber na coluna (nomes e registros longos não quebram o quadro)
  const linha = (texto: string, cx: number, yy: number, tamanho: number) => {
    let tam = tamanho;
    doc.font("Helvetica").fontSize(tam);
    while (tam > 5.5 && doc.widthOfString(texto) > col - 8) doc.fontSize((tam -= 0.5));
    doc.text(texto, cx, yy, { width: col - 8, align: "center", lineBreak: false });
  };
  blocos.forEach(([r, nome, papel], i) => {
    const cx = x + i * col + 4;
    doc.fillColor(PRETO);
    linha(r, cx, y + 5, 8);
    linha(t(nome || "______________________"), cx, y + 16, 8);
    linha(t(papel), cx, y + 28, 7.5);
  });
  doc.fillColor(CINZA).font("Helvetica").fontSize(6.5);
  doc.text(t(info.rodape), M, y + ALT_ROD + 6, { width: W * 0.8, lineBreak: false });
  doc.text(`Página ${pagina} de ${total}`, M + W * 0.8, y + ALT_ROD + 6, { width: W * 0.2, align: "right", lineBreak: false });
}

/** Desenha cabeçalho e rodapé em todas as páginas. Cada trecho de páginas pode ser de um RQ diferente. */
export function emoldurar(doc: Doc, ident: Identidade, trechos: { inicio: number; info: InfoCabecalho }[]) {
  const total = doc.bufferedPageRange().count;
  trechos.forEach((tr, i) => {
    const fim = i + 1 < trechos.length ? trechos[i + 1].inicio : total;
    for (let p = tr.inicio; p < fim; p++) {
      doc.switchToPage(p);
      const margens = { ...doc.page.margins };
      doc.page.margins = { top: 0, bottom: 0, left: 0, right: 0 };
      desenharCabecalho(doc, ident, tr.info);
      desenharRodape(doc, ident, tr.info, p - tr.inicio + 1, fim - tr.inicio);
      doc.page.margins = margens;
    }
  });
}

// ───────────────────────── Tabela com bordas ─────────────────────────

type Alinhar = "left" | "center" | "right";
export type Celula =
  | string
  | { texto: string; negrito?: boolean; italico?: boolean; cor?: string; alinhar?: Alinhar; fundo?: string; fonte?: number }
  | { caixas: string[] }
  | { linha: string };
export type ColunaGrade = { titulo: string; peso: number; alinhar?: Alinhar };

const PAD = 3;

const fonteDe = (c: { negrito?: boolean; italico?: boolean }) =>
  c.negrito ? (c.italico ? "Helvetica-BoldOblique" : "Helvetica-Bold") : c.italico ? "Helvetica-Oblique" : "Helvetica";

function alturaCelula(doc: Doc, c: Celula, largura: number, fonte: number) {
  if (typeof c === "object" && ("caixas" in c || "linha" in c)) return fonte + 4;
  const texto = typeof c === "string" ? c : c.texto;
  doc.font(fonteDe(typeof c === "object" ? c : {})).fontSize(typeof c === "object" && c.fonte ? c.fonte : fonte);
  return doc.heightOfString(t(texto) || " ", { width: largura - 2 * PAD });
}

function desenharCelula(doc: Doc, c: Celula, x: number, y: number, largura: number, altura: number, fonte: number, alinhar: Alinhar) {
  if (typeof c === "object" && "caixas" in c) {
    doc.font("Helvetica").fontSize(fonte).fillColor(PRETO);
    const lados = 7;
    const larguras = c.caixas.map((r) => lados + 3 + doc.widthOfString(r) + 6);
    let cx = x + (largura - larguras.reduce((s, l) => s + l, 0)) / 2;
    const cy = y + (altura - lados) / 2;
    c.caixas.forEach((r, i) => {
      doc.save().lineWidth(0.6).strokeColor(PRETO).rect(cx, cy, lados, lados).stroke().restore();
      doc.text(r, cx + lados + 3, cy - 0.5, { lineBreak: false });
      cx += larguras[i];
    });
    return;
  }
  if (typeof c === "object" && "linha" in c) {
    const yy = y + altura - 5;
    doc.save().lineWidth(0.5).strokeColor(CINZA).moveTo(x + 8, yy).lineTo(x + largura - 8 - (c.linha ? doc.widthOfString(c.linha) + 4 : 0), yy).stroke().restore();
    if (c.linha) doc.font("Helvetica").fontSize(fonte).fillColor(PRETO).text(t(c.linha), x + largura - 8 - doc.widthOfString(c.linha), yy - fonte, { lineBreak: false });
    return;
  }
  const obj = typeof c === "string" ? { texto: c } : c;
  if ("fundo" in obj && obj.fundo) doc.save().rect(x + 0.4, y + 0.4, largura - 0.8, altura - 0.8).fill(obj.fundo).restore();
  doc.font(fonteDe(obj)).fontSize("fonte" in obj && obj.fonte ? obj.fonte : fonte).fillColor(("cor" in obj && obj.cor) || PRETO);
  const h = doc.heightOfString(t(obj.texto) || " ", { width: largura - 2 * PAD });
  doc.text(t(obj.texto), x + PAD, y + Math.max(PAD - 1, (altura - h) / 2), { width: largura - 2 * PAD, align: ("alinhar" in obj && obj.alinhar) || alinhar });
}

/** Tabela com bordas pretas, como nos formulários em papel; repete o cabeçalho ao quebrar a página. */
export function grade(doc: Doc, colunas: ColunaGrade[], linhas: Celula[][], o: { fonte?: number; alturaMin?: number; semCabecalho?: boolean } = {}) {
  const fonte = o.fonte ?? 8;
  const total = colunas.reduce((s, c) => s + c.peso, 0);
  const larguras = colunas.map((c) => (c.peso / total) * W);
  const xs = larguras.map((_, i) => M + larguras.slice(0, i).reduce((s, l) => s + l, 0));
  const borda = (y: number, h: number) => {
    doc.save().lineWidth(0.6).strokeColor(PRETO);
    larguras.forEach((l, i) => doc.rect(xs[i], y, l, h).stroke());
    doc.restore();
  };
  const cabecalho = () => {
    if (o.semCabecalho) return;
    doc.font("Helvetica-Bold").fontSize(fonte);
    const h = Math.max(...colunas.map((c, i) => doc.heightOfString(t(c.titulo), { width: larguras[i] - 2 * PAD }))) + 2 * PAD + 2;
    const y = doc.y;
    doc.save().rect(M, y, W, h).fill(FUNDO).restore();
    borda(y, h);
    colunas.forEach((c, i) => desenharCelula(doc, { texto: c.titulo, negrito: true, alinhar: "center" }, xs[i], y, larguras[i], h, fonte, "center"));
    doc.y = y + h;
  };
  espaco(doc, 40);
  cabecalho();
  for (const linha of linhas) {
    const h = Math.max(o.alturaMin ?? 0, ...linha.map((c, i) => alturaCelula(doc, c, larguras[i], fonte) + 2 * PAD));
    if (doc.y + h > limite(doc)) {
      doc.addPage();
      cabecalho();
    }
    const y = doc.y;
    borda(y, h);
    linha.forEach((c, i) => desenharCelula(doc, c, xs[i], y, larguras[i], h, fonte, colunas[i].alinhar ?? "left"));
    doc.y = y + h;
  }
  doc.x = M;
}

// ───────────────────────── Pedaços comuns ─────────────────────────

export function linhaInfo(doc: Doc, partes: [string, string][]) {
  espaco(doc, 16);
  const y = doc.y;
  doc.fillColor(PRETO).fontSize(8.5);
  let x = M;
  for (const [r, v] of partes) {
    doc.font("Times-Bold").text(t(`${r}: `), x, y, { continued: true, lineBreak: false }).font("Times-Roman").text(t(v), { lineBreak: false });
    x = doc.x + 18;
    doc.x = x;
  }
  doc.x = M;
  doc.y = y + 13;
}

export function subtitulo(doc: Doc, texto: string) {
  espaco(doc, 50);
  doc.moveDown(0.5);
  doc.fillColor(PRETO).font("Times-Bold").fontSize(10).text(t(texto), M, doc.y, { width: W });
  doc.moveDown(0.25);
}

const ROT_RESULTADO: Record<string, string> = { C: "Conforme", NC: "NÃO CONFORME", NA: "N/A" };

export function tabelaRespostas(
  doc: Doc,
  campos: CampoRq[],
  respostas: Respostas,
  opcoes: { rotulos?: Record<string, string>; ncNasObservacoes?: boolean; semPadrao?: boolean } = {},
) {
  const rotulos = opcoes.rotulos ?? ROT_RESULTADO;
  const colunas = [
    { titulo: "Nº", peso: 0.35, alinhar: "center" as const },
    { titulo: "Item verificado", peso: opcoes.semPadrao ? 4 : 3.2 },
    ...(opcoes.semPadrao ? [] : [{ titulo: "Padrão / limite", peso: 1.3, alinhar: "center" as const }]),
    { titulo: "Resultado", peso: 1.3, alinhar: "center" as const },
    { titulo: "Observação / ação corretiva imediata", peso: opcoes.semPadrao ? 2.6 : 2.1 },
  ];
  grade(
    doc,
    colunas,
    campos.map((c, i) => {
      const r = respostas[c.id];
      const nc = r?.conforme === false;
      const valor =
        r?.valor === undefined || r.valor === null || r.valor === ""
          ? "—"
          : c.tipo === "conformidade"
            ? (rotulos[String(r.valor)] ?? String(r.valor))
            : c.tipo === "numerico"
              ? r.valor === "NA"
                ? "N.A"
                : `${Number(r.valor).toLocaleString("pt-BR")}${c.unidade ? ` ${c.unidade}` : ""}`
              : String(r.valor);
      return [
        String(i + 1),
        c.rotulo,
        ...(opcoes.semPadrao ? [] : [padraoDoCampo(c)]),
        { texto: valor, negrito: nc, cor: nc ? VERMELHO : PRETO, alinhar: c.tipo === "texto" ? ("left" as const) : ("center" as const) },
        nc ? { texto: opcoes.ncNasObservacoes ? "Ver Observações" : `Ocorrido: ${r.descricaoNc}\nAção imediata: ${r.acaoCorretiva}`, cor: VERMELHO } : "",
      ];
    }),
    { alturaMin: 16 },
  );
}

export type Assinante = { nome: string; perfil: string; registro?: string | null; dataHora: Date; hash: string; ip?: string | null; parecer?: string | null };

/** Quadros de assinatura eletrônica lado a lado: monitor (quem preencheu) e verificador. */
export function assinaturas(doc: Doc, monitor: Assinante, verificador: Assinante | null) {
  espaco(doc, 120);
  doc.moveDown(0.6);
  const y = doc.y;
  const larg = (W - 12) / 2;
  const quadro = (x: number, titulo: string, a: Assinante | null) => {
    doc.save().lineWidth(0.8).strokeColor(a ? VERDE : CINZA).roundedRect(x, y, larg, 104, 4).stroke().restore();
    doc.fillColor(CINZA).font("Helvetica-Bold").fontSize(7.5).text(titulo.toUpperCase(), x + 8, y + 7, { width: larg - 16 });
    if (!a) {
      doc.fillColor(CINZA).font("Helvetica").fontSize(9).text("Aguardando verificação pelo RT", x + 8, y + 22, { width: larg - 16 });
      doc.fontSize(7.5).text("Verificado por: ____________________________   Data: ____/____/______", x + 8, y + 78, { width: larg - 16 });
      return;
    }
    doc.fillColor(PRETO).font("Helvetica-Bold").fontSize(10).text(t(a.nome), x + 8, y + 19, { width: larg - 16 });
    doc.font("Helvetica").fontSize(8).text(t(`${a.perfil}${a.registro ? ` · ${a.registro}` : ""}`), { width: larg - 16 });
    doc.text(t(`${fmtDataHora(a.dataHora)}${a.ip ? ` · IP ${a.ip}` : ""}`), { width: larg - 16 });
    if (a.parecer) doc.text(t(`Parecer: ${a.parecer}`), { width: larg - 16, height: 22, ellipsis: true });
    doc.fillColor(CINZA).fontSize(6.5).text("Assinado eletronicamente com senha pessoal e intransferível. SHA-256:", x + 8, y + 78, { width: larg - 16 });
    doc.font("Courier").fontSize(6).text(a.hash, { width: larg - 16 });
  };
  quadro(M, "Monitorado por (assinatura eletrônica)", monitor);
  quadro(M + larg + 12, "Verificado por (assinatura eletrônica)", verificador);
  doc.x = M;
  doc.y = y + 112;
}

export { paraBuffer, ROTULO_PERFIL, W as LARGURA_UTIL, M as MARGEM_LATERAL, PRETO, CINZA, VERMELHO, VERDE, FUNDO };

/** Marca d'água "AGUARDANDO ASSINATURA" nas páginas de um registro sem as duas assinaturas (Monitorado e Verificado). */
export function marcaDagua(doc: Doc, paginas: number[]) {
  for (const p of paginas) {
    doc.switchToPage(p);
    const margens = { ...doc.page.margins };
    doc.page.margins = { top: 0, bottom: 0, left: 0, right: 0 };
    const cx = doc.page.width / 2;
    const cy = doc.page.height / 2;
    // carimbo: moldura vermelha e texto escuro em diagonal, como no modelo da fábrica
    const texto = "AGUARDANDO ASSINATURA";
    doc.save().rotate(-35, { origin: [cx, cy] }).font("Helvetica-Bold").fontSize(40);
    const larg = doc.widthOfString(texto, { characterSpacing: 3 });
    const alt = 40;
    doc.lineWidth(4).strokeColor("#dc2626").strokeOpacity(0.35).rect(cx - larg / 2 - 22, cy - alt / 2 - 16, larg + 44, alt + 26).stroke();
    doc.fillColor("#111827").fillOpacity(0.75).text(texto, cx - larg / 2, cy - alt / 2, { characterSpacing: 3, lineBreak: false });
    doc.restore();
    doc.page.margins = margens;
  }
}

/** Avaliação no modelo da ficha da fábrica (RQ 1.2): Item | AVALIAÇÃO | SIM | NÃO | N.A, com X na coluna marcada. */
export function tabelaSimNao(doc: Doc, campos: CampoRq[], respostas: Respostas, opcoes: { semNa?: boolean; observacao?: boolean } = {}) {
  const marca = (r: string | number | null | undefined, v: string): Celula =>
    r === v ? { texto: "X", negrito: true, cor: v === "NC" ? VERMELHO : PRETO, alinhar: "center" } : "";
  grade(
    doc,
    [
      { titulo: opcoes.observacao ? "EQ./EST" : "Item", peso: 0.55, alinhar: "center" },
      { titulo: opcoes.observacao ? "EQUIPAMENTO / INSTALAÇÕES" : "AVALIAÇÃO", peso: opcoes.observacao ? 4.2 : 6.2 },
      { titulo: "SIM", peso: 0.75, alinhar: "center" },
      { titulo: "NÃO", peso: 0.75, alinhar: "center" },
      ...(opcoes.semNa ? [] : [{ titulo: "N.A", peso: 0.75, alinhar: "center" as const }]),
      ...(opcoes.observacao ? [{ titulo: "OBSERVAÇÃO", peso: 2.6 }] : []),
    ],
    campos.map((c, i) => {
      const v = respostas[c.id]?.valor;
      const linha: Celula[] = [{ texto: String(i + 1).padStart(2, "0"), negrito: true, alinhar: "center" }, c.rotulo, marca(v, "C"), marca(v, "NC")];
      if (!opcoes.semNa) linha.push(marca(v, "NA"));
      if (opcoes.observacao) {
        const r = respostas[c.id];
        linha.push({ texto: [r?.observacao, r?.valor === "NC" ? r?.descricaoNc : null].filter(Boolean).join(" · "), fonte: 7.5 });
      }
      return linha;
    }),
    { alturaMin: 16 },
  );
}
