import { prisma } from "../db";
import { registrarAuditoria } from "../audit";
import { ErroNegocio } from "../erros";
import { sha256 } from "../hash";
import { pode } from "../permissions";
import type { Ctx } from "../auth";
import { salvarArquivo } from "../storage";
import type { CampoRq, Respostas } from "../rq/campos";

/**
 * RQ 3.3 — Registro de Treinamento: os participantes saem do cadastro de colaboradores, dos monitores
 * ou são incluídos na hora. O app imprime a lista de presença; a lista assinada é anexada ao registro,
 * e só então o RT confere. Depois da conferência o registro fica guardado em definitivo.
 */

const ANEXOS: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_ANEXO = 15 * 1024 * 1024;

/** RQ que tem a lista de participantes (e portanto lista de presença para anexar). */
export const exigeListaPresenca = (campos: CampoRq[]) => campos.some((c) => c.participantes);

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

/** Lista de presença atual (a mais nova) de um registro. */
export async function listaPresencaAtual(rqExecucaoId: string) {
  return prisma.rqAnexo.findFirst({ where: { rqExecucaoId, tipo: "LISTA_PRESENCA" }, orderBy: { dataHora: "desc" } });
}

/** Anexa a lista de presença assinada (PDF escaneado ou foto). Pode trocar até o RT conferir. */
export async function anexarListaPresenca(ctx: Ctx, rqExecucaoId: string, arquivo: { conteudo: Buffer; mimeType: string; nome?: string }, agora = new Date()) {
  if (!pode(ctx, "operacao:registrar")) throw new ErroNegocio("Seu perfil não anexa listas de presença.");
  const ext = ANEXOS[arquivo.mimeType];
  if (!ext) throw new ErroNegocio("Anexe a lista de presença assinada em PDF, JPG ou PNG.");
  if (!arquivo.conteudo.length) throw new ErroNegocio("Escolha o arquivo da lista de presença assinada.");
  if (arquivo.conteudo.length > MAX_ANEXO) throw new ErroNegocio("Arquivo acima de 15 MB.");
  const rq = await prisma.rqExecucao.findFirst({ where: { id: rqExecucaoId, tenantId: ctx.tenantId }, include: { verificacao: true, modelo: true } });
  if (!rq) throw new ErroNegocio("Registro não encontrado.");
  if (rq.excluidoEm) throw new ErroNegocio("Este registro foi excluído.");
  const campos = ((rq.campos as unknown as CampoRq[]).length ? rq.campos : rq.modelo.campos) as unknown as CampoRq[];
  if (!exigeListaPresenca(campos)) throw new ErroNegocio("Este registro não tem lista de presença.");
  if (rq.verificacao) throw new ErroNegocio(`Registro já conferido pelo verificador (${rq.verificacao.nome}). Para trocar a lista, peça ao RT que libere para correção.`);
  const url = await salvarArquivo(ctx.tenantId, arquivo.conteudo, ext);
  return prisma.$transaction(async (tx) => {
    const a = await tx.rqAnexo.create({
      data: { tenantId: ctx.tenantId, rqExecucaoId: rq.id, tipo: "LISTA_PRESENCA", url, mimeType: arquivo.mimeType, nome: arquivo.nome?.slice(0, 120) || null, hashArquivo: sha256(arquivo.conteudo), userId: ctx.userId, userNome: ctx.nome, dataHora: agora },
    });
    await registrarAuditoria(tx, ctx, { tabela: "rqAnexo", registroId: a.id, acao: "ARQUIVAMENTO", depois: a });
    return a;
  });
}

/** Quem abre a lista de presença (impressa ou anexada): Admin/RT, ou quem lança enquanto o RT não conferiu. */
export async function podeAbrirListaPresenca(ctx: Ctx, rqExecucaoId: string) {
  if (pode(ctx, "controles:ver")) return true;
  if (!pode(ctx, "operacao:registrar")) return false;
  const rq = await prisma.rqExecucao.findFirst({ where: { id: rqExecucaoId, tenantId: ctx.tenantId, excluidoEm: null }, select: { verificacao: { select: { id: true } } } });
  return !!rq && !rq.verificacao;
}
