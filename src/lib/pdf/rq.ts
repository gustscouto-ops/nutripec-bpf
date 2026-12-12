import { documentoAtual, documentoDoRq } from "../servicos/treinamento";
import type { RqModelo } from "@prisma/client";
import { codigoAtual } from "../rq/codigos";
import { prisma } from "../db";
import { lerArquivo } from "../storage";
import { ROTULO_PERFIL } from "../permissions";
import type { CampoRq, Respostas } from "../rq/campos";
import { ROTULO_FREQUENCIA } from "../rq/catalogo";
import { ROTULO_TIPO_CARGA, type CabecalhoRecebimento } from "../servicos/recebimento";
import { CODIGO_RQ_RECEBIMENTO } from "../servicos/rq";
import { revisaoDoRegistro } from "../servicos/modelos";
import { identidadeParaPdf } from "../servicos/identidade";
import { fmtData, fmtDataHora } from "./base";
import {
  CINZA,
  LARGURA_UTIL as W,
  MARGEM_LATERAL as M,
  PRETO,
  VERDE,
  VERMELHO,
  assinaturas,
  emoldurar,
  espaco,
  grade,
  linhaInfo,
  marcaDagua,
  novoFormulario,
  paraBuffer,
  subtitulo,
  t,
  tabelaRespostas,
  type Celula,
  tabelaSimNao,
  type InfoCabecalho,
} from "./formulario";

const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const pop2 = (n: number) => String(n).padStart(2, "0");

export function prazoDoModelo(m: Pick<RqModelo, "frequencia" | "diaSemana" | "diaMes">) {
  if (m.frequencia === "SEMANAL" || m.frequencia === "QUINZENAL") return `até ${DIAS[m.diaSemana ?? 5]}`;
  if (["MENSAL", "SEMESTRAL", "ANUAL"].includes(m.frequencia) && m.diaMes) return `até o dia ${m.diaMes}`;
  return undefined;
}

/**
 * PDF de qualquer RQ assinado, gerado sempre a partir do registro imutável no banco, no formato do formulário
 * da fábrica (cabeçalho com logo, código, revisão e data; rodapé com RT, controle de qualidade e proprietário).
 * Usa a cópia dos campos gravada na assinatura e a revisão em que o registro foi feito.
 */
export async function pdfRq(tenantId: string, rqId: string): Promise<Buffer | null> {
  const rq = await prisma.rqExecucao.findFirst({
    where: { id: rqId, tenantId },
    include: { modelo: { include: { pop: true } }, fotos: { where: { removidaEm: null }, orderBy: { createdAt: "asc" } }, loteMp: true, naoConformidades: { orderBy: { numero: "asc" } }, verificacao: true },
  });
  if (!rq) return null;
  const [ident, revisao, assinante] = await Promise.all([
    identidadeParaPdf(tenantId),
    revisaoDoRegistro(tenantId, rq.codigoRq, rq.versaoModelo),
    prisma.user.findUnique({ where: { id: rq.userIdAssinatura }, select: { registroProfissional: true } }),
  ]);
  const recebimento = codigoAtual(rq.codigoRq) === CODIGO_RQ_RECEBIMENTO;
  const c = rq.cabecalho as unknown as CabecalhoRecebimento & { periodo?: string };
  const respostas = rq.respostas as unknown as Respostas;
  const camposRq = ((rq.campos as unknown as CampoRq[]).length ? rq.campos : rq.modelo.campos) as unknown as CampoRq[];
  const numero = String(rq.numero).padStart(4, "0");
  const titulo = revisao?.titulo ?? rq.modelo.titulo;
  const frequencia = revisao?.frequencia ?? rq.modelo.frequencia;

  const doc = novoFormulario(`${rq.codigoRq} nº ${numero}${recebimento ? ` — ${c.codigoLoteInterno}` : ""}`);
  linhaInfo(doc, [
    ["FREQUÊNCIA", ROTULO_FREQUENCIA[frequencia].toUpperCase()],
    ["POP", `${pop2(rq.modelo.pop.numeroPop)} - ${rq.modelo.pop.titulo}`],
  ]);
  doc.moveDown(0.3);

  const conforme = rq.status === "CONFORME";
  const situacao = rq.loteMp
    ? { LIBERADO: "Lote liberado para produção", QUARENTENA: "Lote em quarentena (aguarda RT)", REPROVADO: "Lote reprovado" }[rq.loteMp.status]
    : rq.atrasado
      ? "Registrado fora do prazo"
      : "No prazo";
  grade(
    doc,
    [
      { titulo: "Registro nº", peso: 1, alinhar: "center" },
      { titulo: recebimento ? "Número de lote" : "Referência", peso: 1.6, alinhar: "center" },
      { titulo: "Data/hora do registro", peso: 1.5, alinhar: "center" },
      { titulo: "Resultado", peso: 1.3, alinhar: "center" },
      { titulo: "Situação", peso: 1.7, alinhar: "center" },
    ],
    [
      [
        { texto: numero, negrito: true },
        { texto: recebimento ? c.codigoLoteInterno : (c.periodo ?? fmtData(rq.referenciaInicio)), negrito: true },
        fmtDataHora(rq.dataHoraExecucao),
        { texto: conforme ? "CONFORME" : "NÃO CONFORME", negrito: true, cor: conforme ? VERDE : VERMELHO },
        { texto: situacao, cor: rq.atrasado ? VERMELHO : PRETO },
      ],
    ],
    { alturaMin: 18 },
  );

  if (recebimento) {
    subtitulo(doc, "Dados da carga");
    const umidade = respostas.umidade?.valor;
    const veiculo = [c.placaVeiculo, c.motorista, c.transportadora].filter(Boolean).join(" / ");
    const pares: [string, string | null | undefined][] = [
      ["Produto", c.materiaPrima.nome],
      ["Data recebimento", fmtData(c.dataRecebimento ? `${c.dataRecebimento}T12:00:00Z` : rq.dataHoraExecucao)],
      ["Fornecedor", `${c.fornecedor.razaoSocial} - CNPJ/CPF ${c.fornecedor.cnpj ?? "-"}`],
      ["Registro no MAPA", c.fornecedor.registroMapa],
      ["Nº Nota Fiscal", c.numeroNf],
      ["Número de lote", c.loteFornecedor],
      ["Quantidade", `${c.quantidadeKg.toLocaleString("pt-BR")} kg`],
      ["Tipo", c.tipo ? ROTULO_TIPO_CARGA[c.tipo] : null],
      ["Fabricação", fmtData(c.dataFabricacao ? `${c.dataFabricacao}T12:00:00Z` : null)],
      ["Validade", fmtData(c.dataValidade ? `${c.dataValidade}T12:00:00Z` : null)],
      ["Umidade", umidade === undefined || umidade === null || umidade === "" ? null : umidade === "NA" ? "N.A" : `${String(umidade).replace(".", ",")} %`],
      ["Placa / Motorista", veiculo || null],
    ];
    const linhas = [];
    for (let i = 0; i < pares.length; i += 2) linhas.push([{ texto: pares[i][0], negrito: true }, pares[i][1] || "—", { texto: pares[i + 1][0], negrito: true }, pares[i + 1][1] || "—"]);
    grade(doc, [{ titulo: "", peso: 1.1 }, { titulo: "", peso: 1.7 }, { titulo: "", peso: 1.1 }, { titulo: "", peso: 1.7 }], linhas, { semCabecalho: true, alturaMin: 16 });
  }

  // ficha só com SIM / NÃO (ex.: RQ 1.4): os campos de texto (Local) saem como cabeçalho da ficha
  const fichaSimNao = !recebimento && camposRq.some((x) => x.semNa);
  if (fichaSimNao) {
    const textos = camposRq.filter((x) => x.tipo !== "conformidade");
    // número sai com unidade e padrão; fora do padrão em vermelho
    const valorTexto = (x: CampoRq): Celula => {
      const v = respostas[x.id]?.valor;
      if (v === undefined || v === null || v === "") return "—";
      if (x.tipo !== "numerico") return String(v);
      const n = Number(v);
      const fora = (x.min !== undefined && n < x.min) || (x.max !== undefined && n > x.max);
      const padrao = x.min !== undefined && x.max !== undefined ? (x.min === x.max ? `${x.min}` : `${x.min} a ${x.max}`) : x.min !== undefined ? `mín. ${x.min}` : x.max !== undefined ? `máx. ${x.max}` : "";
      const un = x.unidade ? ` ${x.unidade}` : "";
      return { texto: `${String(n).replace(".", ",")}${un}${padrao ? `   (padrão: ${padrao.replace(/\./g, ",")}${un})` : ""}${fora ? "   FORA DO PADRÃO" : ""}`, negrito: fora, cor: fora ? VERMELHO : PRETO };
    };
    if (textos.length) grade(doc, [{ titulo: "", peso: 1.2 }, { titulo: "", peso: 5 }], textos.map((x) => [{ texto: `${x.rotulo}:`, negrito: true }, valorTexto(x)]), { semCabecalho: true, alturaMin: 16 });
  }
  subtitulo(doc, recebimento ? "Avaliação do recebimento" : "Itens verificados");
  // na entrada de MP a umidade já sai nos dados da carga
  const fichaNova = recebimento && camposRq.some((x) => x.id === "veiculo_higiene");
  if (fichaNova)
    tabelaSimNao(
      doc,
      camposRq.filter((x) => x.tipo === "conformidade"),
      respostas,
    );
  else if (fichaSimNao)
    tabelaSimNao(doc, camposRq.filter((x) => x.tipo === "conformidade"), respostas, {
      semNa: true,
      observacao: camposRq.some((x) => x.observacao),
      // a ficha de higienização do POP 02 usa os títulos do papel
      titulos: codigoAtual(rq.codigoRq) === "RQ 2.1" ? ["EQ./EST", "EQUIPAMENTO / INSTALAÇÕES"] : undefined,
    });
  else tabelaRespostas(doc, camposRq, respostas);
  if (rq.observacoes) {
    espaco(doc, 30);
    doc.moveDown(0.4).fillColor(PRETO).font("Helvetica-Bold").fontSize(8.5).text("Observações: ", M, doc.y, { continued: true }).font("Helvetica").text(t(rq.observacoes), { width: W });
  }
  const documento = documentoDoRq(rq.codigoRq, camposRq);
  if (documento) {
    const anexo = await documentoAtual(rq.id);
    espaco(doc, 24);
    doc.moveDown(0.4).fillColor(anexo ? PRETO : VERMELHO).font("Helvetica").fontSize(8).text(
      t(anexo ? `${documento.titulo}: anexado em ${fmtDataHora(anexo.dataHora)} por ${anexo.userNome} (SHA-256 ${anexo.hashArquivo.slice(0, 16)}…).` : `${documento.titulo}: ainda não anexado.`),
      M,
      doc.y,
      { width: W },
    );
  }

  if (rq.fotos.length) {
    const colW = (W - 12) / 2;
    const altura = colW * 0.6;
    espaco(doc, altura + 60); // não deixa o título da seção órfão no fim da página
    subtitulo(doc, `Evidências fotográficas (${rq.fotos.length})`);
    for (let i = 0; i < rq.fotos.length; i += 2) {
      espaco(doc, altura + 24);
      const yy = doc.y;
      for (let j = 0; j < 2; j++) {
        const f = rq.fotos[i + j];
        if (!f) continue;
        const x = M + j * (colW + 12);
        try {
          if (f.mimeType === "image/webp") throw new Error("webp");
          doc.image(await lerArquivo(f.fotoUrl), x, yy, { fit: [colW, altura], align: "center", valign: "center" });
        } catch {
          doc.rect(x, yy, colW, altura).strokeColor(CINZA).stroke();
          doc.fillColor(CINZA).fontSize(8).text("Imagem disponível no sistema", x, yy + altura / 2, { width: colW, align: "center" });
        }
        doc.fillColor(CINZA).font("Helvetica").fontSize(7).text(t(`Foto ${i + j + 1}${f.descricao ? ` - ${f.descricao}` : ""} · SHA-256 ${f.hashArquivo.slice(0, 16)}…`), x, yy + altura + 3, { width: colW });
      }
      doc.x = M;
      doc.y = yy + altura + 18;
    }
  }

  if (rq.naoConformidades.length) {
    subtitulo(doc, "Relatório de não conformidade");
    grade(
      doc,
      [
        { titulo: "NC", peso: 0.7, alinhar: "center" },
        { titulo: "Descrição", peso: 3 },
        { titulo: "Ação imediata", peso: 2.6 },
        { titulo: "Situação na emissão", peso: 1.2, alinhar: "center" },
      ],
      rq.naoConformidades.map((n) => [String(n.numero).padStart(4, "0"), `${n.titulo}\n${n.descricao}`, n.acaoImediata, n.status.toLowerCase().replace(/_/g, " ")]),
    );
    doc.fillColor(CINZA).font("Helvetica").fontSize(7).text("Causa, ação preventiva e verificação da eficácia são tratadas e assinadas no módulo de não conformidades.", M, doc.y + 3, { width: W });
  }
  if (rq.codigoAssinado) {
    espaco(doc, 20);
    doc.fillColor(CINZA).font("Helvetica").fontSize(7.5).text(t(`Assinado com o código ${rq.codigoAssinado}; o POP 01 foi renumerado depois (RQ 1.1 a 1.4).`), M, doc.y + 6, { width: W });
  }
  if (rq.correcoes > 0 && rq.alteradoEm) {
    espaco(doc, 20);
    doc.fillColor(CINZA).font("Helvetica").fontSize(7.5).text(t(`Registro alterado pelo monitor (${rq.correcoes}ª correção) em ${fmtDataHora(rq.alteradoEm)}. As versões anteriores ficam guardadas no sistema.`), M, doc.y + 6, { width: W });
  }

  if (rq.loteMp?.decisaoRtEm) {
    subtitulo(doc, "Decisão do Responsável Técnico");
    grade(
      doc,
      [{ titulo: "Decisão", peso: 1.2 }, { titulo: "Responsável / data", peso: 2 }, { titulo: "Justificativa", peso: 3 }],
      [[rq.loteMp.status === "LIBERADO" ? "Liberado com ressalva" : "Reprovado", `${rq.loteMp.decisaoRtNome} - ${fmtDataHora(rq.loteMp.decisaoRtEm)}`, rq.loteMp.decisaoRtMotivo ?? "—"]],
    );
  }

  const v = rq.verificacao;
  assinaturas(
    doc,
    { nome: rq.nomeAssinatura, perfil: ROTULO_PERFIL[rq.perfilAssinatura], registro: assinante?.registroProfissional, dataHora: rq.alteradoEm ?? rq.dataHoraExecucao, hash: rq.hashAssinatura, ip: rq.ipOrigem },
    v ? { nome: v.nome, perfil: ROTULO_PERFIL[v.perfil], registro: v.registroProfissional, dataHora: v.dataHora, hash: v.hash, ip: v.ip, parecer: v.parecer } : null,
  );

  const info: InfoCabecalho = {
    codigo: `${rq.codigoRq} / POP ${pop2(rq.modelo.pop.numeroPop)}`,
    revisao: rq.versaoModelo,
    dataRevisao: revisao?.dataRevisao ?? (rq.modelo.versao === rq.versaoModelo ? rq.modelo.dataRevisao : null),
    titulo: recebimento ? `${titulo} (Registro 02)` : titulo,
    rodape: `NutriPEC Gestão BPF · ${rq.codigoRq} nº ${numero} · documento gerado em ${fmtDataHora(new Date())}`,
  };
  emoldurar(doc, ident, [{ inicio: 0, info }]);
  // sem o Verificado por (RT): sai com a marca d'água, em todos os RQs
  if (!v) {
    const n = doc.bufferedPageRange().count;
    marcaDagua(doc, Array.from({ length: n }, (_, i) => i));
  }
  return paraBuffer(doc);
}
