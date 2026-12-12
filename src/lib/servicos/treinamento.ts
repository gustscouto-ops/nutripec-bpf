import { prisma } from "../db";
import { registrarAuditoria } from "../audit";
import { ErroNegocio } from "../erros";
import { sha256 } from "../hash";
import { pode } from "../permissions";
import type { Ctx } from "../auth";
import { salvarArquivo } from "../storage";
import type { CampoRq, Respostas } from "../rq/campos";
import { CODIGO_RQ_ANALISE_AGUA, CODIGO_RQ_RESERVATORIO, codigoAtual } from "../rq/codigos";

/**
 * RQ 3.3 — Registro de Treinamento: os participantes saem do cadastro de colaboradores, dos monitores
 * ou são incluídos na hora. O app imprime a lista de presença; a lista assinada é anexada ao registro,
 * e só então o RT confere. Depois da conferência o registro fica guardado em definitivo.
 */

const ANEXOS: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_ANEXO = 15 * 1024 * 1024;

/** RQ que tem a lista de participantes (e portanto lista de presença para anexar). */
export const exigeListaPresenca = (campos: CampoRq[]) => campos.some((c) => c.participantes);

export type DocumentoRq = {
  tipo: "LISTA_PRESENCA" | "LAUDO" | "COMPROVANTE" | "CONTA_AGUA";
  /** nome curto, para botões: "lista", "laudo", "comprovante" */
  nome: string;
  /** como aparece no texto: "lista de presença assinada", "laudo da análise" … */
  rotulo: string;
  /** título da seção no registro */
  titulo: string;
  artigo: "o" | "a";
  imprimir: boolean;
};

const DOCUMENTOS: Record<string, DocumentoRq> = {
  [CODIGO_RQ_ANALISE_AGUA]: { tipo: "LAUDO", nome: "laudo", rotulo: "laudo da análise", titulo: "Laudo da análise", artigo: "o", imprimir: false },
  [CODIGO_RQ_RESERVATORIO]: {
    tipo: "COMPROVANTE",
    nome: "comprovante",
    rotulo: "comprovante da higienização",
    titulo: "Comprovante da higienização (certificado, laudo ou foto)",
    artigo: "o",
    imprimir: false,
  },
};

/**
 * Documento que acompanha o registro e é anexado antes da conferência do RT (arquivamento):
 * RQ 3.3 lista de presença assinada; RQ 4.2 laudo da análise de água; RQ 4.3 comprovante da higienização do reservatório.
 */
export function documentoDoRq(codigoRq: string, campos: CampoRq[]): DocumentoRq | null {
  if (exigeListaPresenca(campos)) return { tipo: "LISTA_PRESENCA", nome: "lista", rotulo: "lista de presença assinada", titulo: "Participantes e lista de presença", artigo: "a", imprimir: true };
  if (campos.some((c) => c.anexo)) return { tipo: "CONTA_AGUA", nome: "conta", rotulo: "foto da conta de água", titulo: "Conta de água", artigo: "a", imprimir: false };
  return DOCUMENTOS[codigoAtual(codigoRq)] ?? null;
}

/** Nomes dos participantes, um por linha, sem repetição. */
export function participantesDe(campos: CampoRq[], respostas: Respostas): string[] {
  const campo = campos.find((c) => c.participantes);
  if (!campo) return [];
  const bruto = String(respostas?.[campo.id]?.valor ?? "");
  const vistos = new Set<string>();
  return bruto
    .split(/\n|;/)
    .map((n) => n.trim().replace(/\s+/g, " "))
    .filter((n) => n && !vistos.has(n.toLowerCase()) && vistos.add(n.toLowerCase()));
}

/** Pessoas que podem ser escolhidas: colaboradores do cadastro e monitores (usuários da empresa). */
export async function pessoasParaParticipantes(tenantId: string) {
  const [colaboradores, vinculos] = await Promise.all([
    prisma.colaborador.findMany({ where: { tenantId, excluidoEm: null }, select: { nome: true, setor: true }, orderBy: { nome: "asc" } }),
    prisma.membership.findMany({ where: { tenantId, ativo: true, user: { ativo: true }, perfil: { not: "AUDITOR" } }, select: { user: { select: { nome: true } } } }),
  ]);
  return {
    colaboradores: colaboradores.map((c) => ({ nome: c.nome, detalhe: c.setor })),
    monitores: [...new Set(vinculos.map((v) => v.user.nome))].sort().map((nome) => ({ nome, detalhe: "Monitor / equipe da qualidade" })),
  };
}

/** Documento anexado atual (o mais novo) de um registro: lista de presença ou laudo. */
export async function documentoAtual(rqExecucaoId: string) {
  return prisma.rqAnexo.findFirst({ where: { rqExecucaoId }, orderBy: { dataHora: "desc" } });
}
export const listaPresencaAtual = documentoAtual;

/** Anexa a lista de presença assinada ou o laudo (PDF ou foto). Pode trocar até o RT conferir. */
export async function anexarDocumentoRq(ctx: Ctx, rqExecucaoId: string, arquivo: { conteudo: Buffer; mimeType: string; nome?: string }, agora = new Date()) {
  if (!pode(ctx, "operacao:registrar")) throw new ErroNegocio("Seu perfil não anexa documentos aos registros.");
  const ext = ANEXOS[arquivo.mimeType];
  if (!ext) throw new ErroNegocio("Anexe o arquivo em PDF, JPG ou PNG.");
  if (!arquivo.conteudo.length) throw new ErroNegocio("Escolha o arquivo para anexar.");
  if (arquivo.conteudo.length > MAX_ANEXO) throw new ErroNegocio("Arquivo acima de 15 MB.");
  const rq = await prisma.rqExecucao.findFirst({ where: { id: rqExecucaoId, tenantId: ctx.tenantId }, include: { verificacao: true, modelo: true } });
  if (!rq) throw new ErroNegocio("Registro não encontrado.");
  if (rq.excluidoEm) throw new ErroNegocio("Este registro foi excluído.");
  const campos = ((rq.campos as unknown as CampoRq[]).length ? rq.campos : rq.modelo.campos) as unknown as CampoRq[];
  const documento = documentoDoRq(rq.codigoRq, campos);
  if (!documento) throw new ErroNegocio("Este registro não recebe anexo.");
  if (rq.verificacao) throw new ErroNegocio(`Registro já conferido pelo verificador (${rq.verificacao.nome}). Para trocar ${documento.artigo} ${documento.rotulo}, peça ao RT que libere para correção.`);
  const url = await salvarArquivo(ctx.tenantId, arquivo.conteudo, ext);
  return prisma.$transaction(async (tx) => {
    const a = await tx.rqAnexo.create({
      data: { tenantId: ctx.tenantId, rqExecucaoId: rq.id, tipo: documento.tipo, url, mimeType: arquivo.mimeType, nome: arquivo.nome?.slice(0, 120) || null, hashArquivo: sha256(arquivo.conteudo), userId: ctx.userId, userNome: ctx.nome, dataHora: agora },
    });
    await registrarAuditoria(tx, ctx, { tabela: "rqAnexo", registroId: a.id, acao: "ARQUIVAMENTO", depois: a });
    return a;
  });
}
export const anexarListaPresenca = anexarDocumentoRq;

/** Quem abre a lista de presença ou o laudo (impresso ou anexado): Admin/RT, ou quem lança enquanto o RT não conferiu. */
export async function podeAbrirListaPresenca(ctx: Ctx, rqExecucaoId: string) {
  if (pode(ctx, "controles:ver")) return true;
  if (!pode(ctx, "operacao:registrar")) return false;
  const rq = await prisma.rqExecucao.findFirst({ where: { id: rqExecucaoId, tenantId: ctx.tenantId, excluidoEm: null }, select: { verificacao: { select: { id: true } } } });
  return !!rq && !rq.verificacao;
}
