import { prisma } from "../db";
import { ROTULO_PERFIL } from "../permissions";
import { identidadeParaPdf } from "../servicos/identidade";
import { modeloEfetivo } from "../servicos/rq";
import { codigoFicha } from "../servicos/fornecedor";
import { CRITERIOS, LIMITE_FALTAS, penalidades, ROTULO_NOTA, ROTULO_REGISTRO_MAPA, type IdCriterio, type ItemAvaliacao, type Nota, type RegistroMapa } from "../servicos/avaliacao-fornecedor-regras";
import { CODIGO_RQ_AVALIACAO_FORNECEDOR } from "../rq/codigos";
import { fmtDataHora } from "./base";
import {
  FUNDO,
  LARGURA_UTIL as W,
  MARGEM_LATERAL as M,
  PRETO,
  VERDE,
  VERMELHO,
  assinaturas,
  emoldurar,
  grade,
  linhaInfo,
  marcaDagua,
  novoFormulario,
  paraBuffer,
  t,
  type Celula,
  type InfoCabecalho,
} from "./formulario";

export const TITULO_RQ03 = "Qualificação e Avaliação dos Fornecedores";

/** PDF da avaliação anual do fornecedor (RQ 1.3), com o cabeçalho e o rodapé dos demais controles. */
export async function pdfAvaliacaoFornecedor(tenantId: string, id: string): Promise<Buffer | null> {
  const a = await prisma.avaliacaoFornecedor.findFirst({
    where: { id, tenantId },
    include: { fornecedor: { include: { materiasPrimas: { include: { materiaPrima: { select: { nomeComercial: true } } }, orderBy: { ordem: "asc" } } } } },
  });
  if (!a) return null;
  const [ident, modelo, v] = await Promise.all([
    identidadeParaPdf(tenantId),
    modeloEfetivo(tenantId, CODIGO_RQ_AVALIACAO_FORNECEDOR),
    prisma.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo: "AVALIACAO_FORNECEDOR", registroId: a.id } } }),
  ]);
  const numero = String(a.numero).padStart(4, "0");
  const itens = a.itens as unknown as ItemAvaliacao[];
  const f = a.fornecedor;
  const reprovado = a.resultado === "REPROVADO";

  const doc = novoFormulario(`${CODIGO_RQ_AVALIACAO_FORNECEDOR} nº ${numero} — ${f.razaoSocial} (${a.ano})`);
  linhaInfo(doc, [
    ["FREQUÊNCIA", "ANUAL"],
    ["POP", "01 - Qualificação de Fornecedores e Controle de Matérias-Primas e Embalagens"],
  ]);
  doc.moveDown(0.3);

  // Corpo no modelo da fábrica: "AVALIAÇÃO DE FORNECEDORES ANUALMENTE"
  const criterios = a.criterios as unknown as Record<IdCriterio, Nota>;
  const marcado = <T extends string>(atual: T, opcoes: [T, string][]) => opcoes.map(([v, rot]) => `${rot} ( ${atual === v ? "X" : "  "} )`).join("        ");
  const rotulo = (texto: string): Celula => ({ texto, negrito: true, italico: true, fundo: FUNDO, fonte: 9.5 });
  const opcao = (texto: string): Celula => ({ texto, alinhar: "center", fonte: 9.5 });
  const titulo = (texto: string, fundo?: string): Celula => ({ texto, negrito: true, italico: true, alinhar: "center", fonte: 11, fundo });
  const colunas = [{ titulo: "", peso: 52 }, { titulo: "", peso: 48 }];
  grade(
    doc,
    [{ titulo: "", peso: 72 }, { titulo: "", peso: 28 }],
    [[titulo(`AVALIAÇÃO DE FORNECEDORES ANUALMENTE — ${a.ano}`), { texto: `Código: ${codigoFicha(f.codigo)}`, negrito: true, italico: true, fonte: 9.5 }]],
    { semCabecalho: true, alturaMin: 20 },
  );
  grade(doc, [{ titulo: "", peso: 100 }], [[titulo("Nome da empresa", FUNDO)], [{ texto: f.razaoSocial + (f.cnpj ? ` — CNPJ/CPF ${f.cnpj}` : ""), alinhar: "center", fonte: 10 }]], {
    semCabecalho: true,
    alturaMin: 20,
  });
  grade(
    doc,
    colunas,
    [
      [rotulo("Possui Registro no MAPA?"), opcao(marcado(a.registroMapa as RegistroMapa, (["SIM", "NAO", "NA"] as RegistroMapa[]).map((v) => [v, ROTULO_REGISTRO_MAPA[v]])))],
      ...CRITERIOS.map((c) => [rotulo(c.rotulo), opcao(marcado(criterios[c.id], (["OTIMO", "BOM", "REGULAR"] as Nota[]).map((v) => [v, ROTULO_NOTA[v]])))]),
      [
        rotulo("Situação:"),
        { texto: marcado(a.resultado as "APROVADO" | "REPROVADO", [["APROVADO", "Aprovado"], ["REPROVADO", "Reprovado"]]), negrito: true, alinhar: "center", fonte: 9.5, cor: reprovado ? VERMELHO : VERDE },
      ],
    ],
    { semCabecalho: true, alturaMin: 20 },
  );
  const lista = penalidades(itens);
  const linhas: Celula[][] = lista.map((p) => [p.nome, { texto: p.data, alinhar: "center" }]);
  while (linhas.length < 9) linhas.push(["", ""]);
  grade(doc, [{ titulo: "Nome da penalidade ocorrida no decorrer do ano para o fornecedor:", peso: 80 }, { titulo: "Data:", peso: 20, alinhar: "center" }], linhas, { fonte: 8.5, alturaMin: 17 });
  doc
    .fillColor(PRETO)
    .font("Helvetica")
    .fontSize(8)
    .text(t(`Obs.: Na terceira mesma penalidade o fornecedor será automaticamente reprovado. Entradas no ano (RQ 1.2): ${a.entradas}, com falta: ${a.entradasComFalta}.`), M, doc.y + 3, { width: W });
  if (reprovado) {
    const motivos = itens.filter((i) => i.faltas >= LIMITE_FALTAS).map((i) => i.rotulo.replace(/\?$/, ""));
    doc.moveDown(0.3).fillColor(VERMELHO).font("Helvetica-Bold").text(t(motivos.length ? `Reprovado por ${LIMITE_FALTAS} penalidades iguais: ${motivos.join("; ")}.` : "Reprovado pelo Monitor nesta avaliação."), M, doc.y, { width: W });
  }
  if (a.observacoes) doc.moveDown(0.3).fillColor(PRETO).font("Helvetica-Bold").fontSize(8.5).text("Observações: ", M, doc.y, { continued: true }).font("Helvetica").text(t(a.observacoes), { width: W });

  assinaturas(
    doc,
    { nome: a.nome, perfil: ROTULO_PERFIL[a.perfil], registro: a.registroProfissional, dataHora: a.alteradoEm ?? a.dataHora, hash: a.hash, ip: a.ip },
    v ? { nome: v.nome, perfil: ROTULO_PERFIL[v.perfil], registro: v.registroProfissional, dataHora: v.dataHora, hash: v.hash, ip: v.ip, parecer: v.parecer } : null,
  );

  const info: InfoCabecalho = {
    codigo: `${CODIGO_RQ_AVALIACAO_FORNECEDOR} / POP 01`,
    revisao: modelo?.versao ?? 1,
    dataRevisao: modelo?.dataRevisao ?? null,
    titulo: TITULO_RQ03,
    rodape: `NutriPEC Gestão BPF · ${CODIGO_RQ_AVALIACAO_FORNECEDOR} nº ${numero} · documento gerado em ${fmtDataHora(new Date())}`,
  };
  emoldurar(doc, ident, [{ inicio: 0, info }]);
  if (!v) marcaDagua(doc, Array.from({ length: doc.bufferedPageRange().count }, (_, i) => i));
  return paraBuffer(doc);
}
