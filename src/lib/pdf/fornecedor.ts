import { prisma } from "../db";
import { identidadeParaPdf } from "../servicos/identidade";
import { assinaturasVigentes, codigoFicha, MAX_LINHAS_PRODUTO, FICHA_RQ01 } from "../servicos/fornecedor";
import { ROTULO_PERFIL } from "../permissions";
import { fmtDataHora } from "./base";
import { CINZA, emoldurar, espaco, grade, LARGURA_UTIL as W, MARGEM_LATERAL as M, novoFormulario, paraBuffer, PRETO, subtitulo, t, VERDE, type Doc, type InfoCabecalho } from "./formulario";

const SITUACAO: Record<string, string> = { APROVADO: "HOMOLOGADO", EM_AVALIACAO: "EM AVALIAÇÃO", REPROVADO: "REPROVADO" };

type Assinatura = { nome: string; perfil: string; registroProfissional: string | null; dataHora: Date; hash: string };

function quadros(doc: Doc, monitorado: Assinatura | null, verificado: Assinatura | null) {
  espaco(doc, 120);
  doc.moveDown(0.8);
  const y = doc.y;
  const larg = (W - 12) / 2;
  const quadro = (x: number, titulo: string, a: Assinatura | null) => {
    doc.save().lineWidth(0.8).strokeColor(a ? VERDE : CINZA).roundedRect(x, y, larg, 100, 4).stroke().restore();
    doc.fillColor(CINZA).font("Helvetica-Bold").fontSize(7.5).text(t(titulo), x + 8, y + 7, { width: larg - 16 });
    if (!a) {
      doc.fillColor(CINZA).font("Helvetica").fontSize(9).text("Aguardando assinatura", x + 8, y + 24, { width: larg - 16 });
      doc.fontSize(7.5).text("Assinatura: ____________________   Data: ___/___/______", x + 8, y + 78, { width: larg - 16 });
      return;
    }
    doc.fillColor(PRETO).font("Helvetica-Bold").fontSize(10).text(t(a.nome), x + 8, y + 20, { width: larg - 16 });
    doc.font("Helvetica").fontSize(8).text(t(`${ROTULO_PERFIL[a.perfil as keyof typeof ROTULO_PERFIL] ?? a.perfil}${a.registroProfissional ? ` · ${a.registroProfissional}` : ""}`), { width: larg - 16 });
    doc.text(t(fmtDataHora(a.dataHora)), { width: larg - 16 });
    doc.fillColor(CINZA).fontSize(6.5).text("Assinado eletronicamente com senha pessoal e intransferível. SHA-256:", x + 8, y + 74, { width: larg - 16 });
    doc.font("Courier").fontSize(6).text(a.hash, { width: larg - 16 });
  };
  quadro(M, "1. MONITORADO POR (SUPERVISOR / QUALIDADE)", monitorado);
  quadro(M + larg + 12, "2. VERIFICADO POR (SEMPRE RESPONSÁVEL TÉCNICO)", verificado);
  doc.x = M;
  doc.y = y + 108;
}

function marcaDagua(doc: Doc, paginas: number[]) {
  for (const p of paginas) {
    doc.switchToPage(p);
    const margens = { ...doc.page.margins };
    doc.page.margins = { top: 0, bottom: 0, left: 0, right: 0 };
    const cx = doc.page.width / 2;
    const cy = doc.page.height / 2;
    doc.save().rotate(-35, { origin: [cx, cy] }).fillColor("#b91c1c").fillOpacity(0.13).font("Helvetica-Bold").fontSize(46);
    doc.text("AGUARDANDO ASSINATURA", cx - 330, cy - 23, { width: 660, align: "center", lineBreak: false });
    doc.restore();
    doc.page.margins = margens;
  }
}

/** Fichas RQ 01 (uma por página). ids: null = todas; [] = ficha em branco. Sem as duas assinaturas da revisão atual, sai com a marca d'água. */
export async function pdfFichasFornecedor(tenantId: string, ids: string[] | null): Promise<Buffer | null> {
  const fornecedores = await prisma.fornecedor.findMany({
    where: { tenantId, excluidoEm: null, ...(ids ? { id: { in: ids } } : {}) },
    include: { materiasPrimas: { include: { materiaPrima: { select: { nomeComercial: true } } }, orderBy: { ordem: "asc" } }, assinaturas: true },
    orderBy: { codigo: "asc" },
  });
  if (ids?.length && !fornecedores.length) return null;
  const ident = await identidadeParaPdf(tenantId);
  const doc = novoFormulario(`${FICHA_RQ01.codigo} - ${FICHA_RQ01.titulo}`);
  const info = (rodape: string): InfoCabecalho => ({
    codigo: `${FICHA_RQ01.codigo} / POP 01`,
    revisao: FICHA_RQ01.revisao,
    dataRevisao: new Date(`${FICHA_RQ01.dataPop}T12:00:00-03:00`),
    titulo: `${FICHA_RQ01.titulo.toUpperCase()} (FICHA CADASTRAL)`,
    rodape,
  });
  const trechos: { inicio: number; info: InfoCabecalho }[] = [];
  const semAssinatura: number[] = [];
  // ficha em branco quando não há fornecedor (modelo para preencher à mão)
  const lista = fornecedores.length ? fornecedores : [null];
  lista.forEach((f, i) => {
    if (i > 0) doc.addPage();
    const inicio = doc.bufferedPageRange().count - 1;
    const v = f ? assinaturasVigentes(f, f.assinaturas) : { monitorado: null, verificado: null };
    const val = (x: string | null | undefined) => (f ? t(x ?? "") : "");
    grade(
      doc,
      [
        { titulo: "", peso: 20 },
        { titulo: "", peso: 48 },
        { titulo: "", peso: 12 },
        { titulo: "", peso: 20 },
      ],
      [
        [{ texto: "Nome da empresa", negrito: true }, val(f?.razaoSocial), { texto: "Código", negrito: true }, f ? codigoFicha(f.codigo) : ""],
        [{ texto: "CNPJ/CPF", negrito: true }, val(f?.cnpj), { texto: "", negrito: true }, ""],
        [{ texto: "Endereço", negrito: true }, val(f?.endereco), { texto: "Nº", negrito: true }, val(f?.numero)],
        [{ texto: "Cidade", negrito: true }, val(f?.cidadeUf), { texto: "CEP", negrito: true }, val(f?.cep)],
        [{ texto: "e-mail", negrito: true }, val(f?.email), { texto: "Telefones", negrito: true }, val(f?.telefone)],
      ],
      { fonte: 9, alturaMin: 20, semCabecalho: true },
    );
    subtitulo(doc, "Produtos fornecidos e número do registro no MAPA");
    const linhas = (f?.materiasPrimas ?? []).map((m) => [m.materiaPrima.nomeComercial, m.registroMapa ?? ""]);
    while (linhas.length < MAX_LINHAS_PRODUTO) linhas.push(["", ""]);
    grade(doc, [{ titulo: "Produtos fornecidos", peso: 60 }, { titulo: "Número do registro no MAPA", peso: 40 }], linhas, { fonte: 9, alturaMin: 17 });
    doc.moveDown(0.6);
    doc.fillColor(PRETO).font("Times-Bold").fontSize(9.5).text("Situação cadastral: ", M, doc.y, { continued: true }).font("Times-Roman").text(f ? SITUACAO[f.statusQualificacao] : "(  ) HOMOLOGADO   (  ) EM AVALIAÇÃO   (  ) REPROVADO");
    if (f) doc.fillColor(CINZA).font("Helvetica").fontSize(7.5).text(t(`Revisão da ficha: ${f.revisao} · cadastrado em ${fmtDataHora(f.createdAt)}`), M, doc.y + 2);
    quadros(doc, v.monitorado, v.verificado);
    const fim = doc.bufferedPageRange().count;
    trechos.push({
      inicio,
      info: info(f ? `Ficha ${codigoFicha(f.codigo)} · ${f.razaoSocial}` : "Ficha em branco para preenchimento"),
    });
    if (f && !(v.monitorado && v.verificado)) for (let p = inicio; p < fim; p++) semAssinatura.push(p);
  });
  emoldurar(doc, ident, trechos);
  marcaDagua(doc, semAssinatura);
  return paraBuffer(doc);
}
