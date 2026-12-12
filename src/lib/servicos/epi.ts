import type { FichaEpi, Prisma } from "@prisma/client";
import { prisma } from "../db";
import { registrarAuditoria } from "../audit";
import { ErroNegocio } from "../erros";
import { hashAssinatura, sha256 } from "../hash";
import { pode } from "../permissions";
import type { Ctx } from "../auth";
import { salvarArquivo } from "../storage";
import { CODIGO_RQ_EPI } from "../rq/codigos";

/**
 * POP 03 · RQ 3.2 — Ficha de Controle de EPI e Uniformes.
 *
 * - Colaboradores ficam num cadastro próprio (nome, registro, setor e função), para não digitar de novo.
 *   Quem sai da equipe é excluído (com motivo): some das listas, mas nada é apagado.
 * - A ficha junta as entregas de EPI (com CA) e de uniformes de um colaborador. O Monitorado por assina com a senha,
 *   imprime para o colaborador assinar e arquiva anexando a ficha assinada (PDF ou foto).
 * - O monitor altera a ficha até o RT conferir; depois, só com a liberação do RT (versão anterior em controle_correcoes).
 * - Guarda: enquanto o colaborador estiver na equipe e por 2 anos depois de excluído do cadastro.
 */

export const ANOS_GUARDA_EPI = 2;
export const MAX_ITENS_FICHA = 30;
export const MOTIVOS_ENTREGA = ["Admissão", "Troca por desgaste", "Danificado", "Extravio / perda", "Reposição", "Outro"] as const;
export const ROTULO_TIPO_ITEM = { EPI: "EPI", UNIFORME: "Uniforme" } as const;
export type TipoItemEpi = keyof typeof ROTULO_TIPO_ITEM;
export type ItemEpi = { motivo: string; quantidade: number; data: string; tipo: TipoItemEpi; equipamento: string; ca: string | null };
type Monitor = { userId: string; nome: string; perfil: Ctx["perfil"]; registroProfissional?: string | null };

const ANEXOS: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_ANEXO = 15 * 1024 * 1024;
const MIN_MOTIVO = 5;
const pad = (n: number) => String(n).padStart(4, "0");
const hojeBrt = (d = new Date()) => d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const limpo = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "") || null;

export const numeroFichaEpi = (n: number) => `${CODIGO_RQ_EPI} nº ${pad(n)}`;

// ───────────────────────── Cadastro de colaboradores ─────────────────────────

export type ColaboradorInput = { nome: string; registro?: string | null; setor?: string | null; funcao?: string | null; admissao?: string | null };

function dadosColaborador(input: ColaboradorInput) {
  const nome = (input.nome ?? "").trim().replace(/\s+/g, " ");
  if (nome.length < 3) throw new ErroNegocio("Informe o nome completo do colaborador.", { nome: "Obrigatório" });
  const admissao = limpo(input.admissao, 10);
  if (admissao && !/^\d{4}-\d{2}-\d{2}$/.test(admissao)) throw new ErroNegocio("Data de admissão inválida.");
  return { nome: nome.slice(0, 120), registro: limpo(input.registro, 40), setor: limpo(input.setor), funcao: limpo(input.funcao), admissao };
}

export async function salvarColaborador(ctx: Ctx, input: ColaboradorInput, id?: string | null) {
  if (!pode(ctx, "operacao:registrar")) throw new ErroNegocio("Seu perfil não cadastra colaboradores.");
  const dados = dadosColaborador(input);
  const repetido = await prisma.colaborador.findFirst({
    where: { tenantId: ctx.tenantId, excluidoEm: null, nome: { equals: dados.nome, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) },
  });
  if (repetido) throw new ErroNegocio(`Já existe um colaborador ativo chamado ${repetido.nome}.`, { nome: "Já cadastrado" });
  return prisma.$transaction(async (tx) => {
    if (id) {
      const atual = await tx.colaborador.findFirst({ where: { id, tenantId: ctx.tenantId, excluidoEm: null } });
      if (!atual) throw new ErroNegocio("Colaborador não encontrado.");
      const c = await tx.colaborador.update({ where: { id }, data: dados });
      await registrarAuditoria(tx, ctx, { tabela: "colaborador", registroId: id, acao: "ALTERACAO", antes: atual, depois: c });
      return c;
    }
    const c = await tx.colaborador.create({ data: { ...dados, tenantId: ctx.tenantId } });
    await registrarAuditoria(tx, ctx, { tabela: "colaborador", registroId: c.id, acao: "CRIACAO", depois: c });
    return c;
  });
}

/** Exclui do cadastro quem não faz mais parte da equipe. As fichas ficam guardadas por 2 anos a partir daqui. */
export async function excluirColaborador(ctx: Ctx, id: string, motivo: string, agora = new Date()) {
  if (!pode(ctx, "operacao:registrar")) throw new ErroNegocio("Seu perfil não exclui colaboradores.");
  const texto = (motivo ?? "").trim();
  if (texto.length < MIN_MOTIVO) throw new ErroNegocio("Escreva o motivo da exclusão (ex.: desligado em 10/12/2026).");
  return prisma.$transaction(async (tx) => {
    const c = await tx.colaborador.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!c) throw new ErroNegocio("Colaborador não encontrado.");
    if (c.excluidoEm) throw new ErroNegocio("Este colaborador já foi excluído.");
    const ex = await tx.colaborador.update({ where: { id }, data: { excluidoEm: agora, motivoExclusao: texto } });
    const conteudo = { tipo: "COLABORADOR", registroId: id, descricao: c.nome, motivo: texto, por: { id: ctx.userId, nome: ctx.nome, perfil: ctx.perfil }, dataHora: agora.toISOString() };
    await tx.controleExclusao.create({
      data: { tenantId: ctx.tenantId, tipo: "COLABORADOR", registroId: id, descricao: `Colaborador ${c.nome}`, motivo: texto, estavaAssinado: false, userId: ctx.userId, nome: ctx.nome, perfil: ctx.perfil, dataHora: agora, hash: hashAssinatura(conteudo), ip: ctx.ip },
    });
    await registrarAuditoria(tx, ctx, { tabela: "colaborador", registroId: id, acao: "EXCLUSAO", antes: c, depois: ex });
    return ex;
  });
}

// ───────────────────────── Ficha de EPI e uniformes ─────────────────────────

export function validarItens(itens: unknown, agora = new Date()): ItemEpi[] {
  if (!Array.isArray(itens) || !itens.length) throw new ErroNegocio("Inclua pelo menos uma entrega de EPI ou uniforme.");
  if (itens.length > MAX_ITENS_FICHA) throw new ErroNegocio(`A ficha aceita até ${MAX_ITENS_FICHA} linhas. Faça outra ficha para as demais.`);
  const hoje = hojeBrt(agora);
  return itens.map((bruto, i) => {
    const x = (bruto ?? {}) as Record<string, unknown>;
    const linha = `Linha ${i + 1}`;
    const tipo = x.tipo === "UNIFORME" ? "UNIFORME" : x.tipo === "EPI" ? "EPI" : null;
    if (!tipo) throw new ErroNegocio(`${linha}: escolha EPI ou Uniforme.`);
    const equipamento = limpo(x.equipamento, 120);
    if (!equipamento) throw new ErroNegocio(`${linha}: informe o equipamento ou a peça do uniforme.`);
    const quantidade = Number(x.quantidade);
    if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 999) throw new ErroNegocio(`${linha}: quantidade inválida.`);
    const data = limpo(x.data, 10);
    if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new ErroNegocio(`${linha}: informe a data da entrega.`);
    if (data > hoje) throw new ErroNegocio(`${linha}: a data da entrega não pode ser futura.`);
    const motivo = limpo(x.motivo, 60) ?? MOTIVOS_ENTREGA[0];
    const ca = limpo(x.ca, 20);
    if (tipo === "EPI" && !ca) throw new ErroNegocio(`${linha}: informe o CA do EPI (Certificado de Aprovação, NR 6).`);
    return { motivo, quantidade, data, tipo, equipamento, ca };
  });
}

export type FichaEpiInput = { colaboradorId: string; data?: string | null; itens: unknown; observacoes?: string | null };

export async function registrarFichaEpi(ctx: Ctx, input: FichaEpiInput, monitor: Monitor, agora = new Date()): Promise<FichaEpi> {
  if (!pode(ctx, "operacao:registrar")) throw new ErroNegocio("Seu perfil não registra fichas de EPI.");
  const c = await prisma.colaborador.findFirst({ where: { id: input.colaboradorId, tenantId: ctx.tenantId, excluidoEm: null } });
  if (!c) throw new ErroNegocio("Escolha o colaborador no cadastro.", { colaboradorId: "Obrigatório" });
  const itens = validarItens(input.itens, agora);
  const data = limpo(input.data, 10) ?? hojeBrt(agora);
  const observacoes = limpo(input.observacoes, 500);
  for (let tentativa = 0; ; tentativa++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const ultimo = await tx.fichaEpi.aggregate({ where: { tenantId: ctx.tenantId }, _max: { numero: true } });
        const numero = (ultimo._max.numero ?? 0) + 1;
        const conteudo = {
          tenantId: ctx.tenantId,
          rq: CODIGO_RQ_EPI,
          numero,
          colaborador: { id: c.id, nome: c.nome, registro: c.registro, setor: c.setor, funcao: c.funcao },
          data,
          itens,
          observacoes,
          assinante: { id: monitor.userId, nome: monitor.nome, perfil: monitor.perfil },
          dataHora: agora.toISOString(),
        };
        const f = await tx.fichaEpi.create({
          data: {
            tenantId: ctx.tenantId,
            numero,
            colaboradorId: c.id,
            nomeColaborador: c.nome,
            registroColaborador: c.registro,
            setor: c.setor,
            funcao: c.funcao,
            data,
            itens: itens as unknown as Prisma.InputJsonValue,
            observacoes,
            userId: monitor.userId,
            nome: monitor.nome,
            perfil: monitor.perfil,
            registroProfissional: monitor.registroProfissional ?? null,
            dataHora: agora,
            hash: hashAssinatura(conteudo),
            ip: ctx.ip,
          },
        });
        await registrarAuditoria(tx, ctx, { tabela: "fichaEpi", registroId: f.id, acao: "ASSINATURA", depois: f });
        return f;
      });
    } catch (e) {
      if (tentativa < 3 && (e as { code?: string }).code === "P2002") continue;
      throw e;
    }
  }
}

async function fichaAlteravel(ctx: Ctx, id: string) {
  const f = await prisma.fichaEpi.findFirst({ where: { id, tenantId: ctx.tenantId } });
  if (!f) throw new ErroNegocio("Ficha de EPI não encontrada.");
  if (f.excluidoEm) throw new ErroNegocio("Esta ficha foi excluída.");
  const v = await prisma.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo: "FICHA_EPI", registroId: id } } });
  if (v) throw new ErroNegocio(`Ficha já conferida pelo verificador (${v.nome}). Para alterar, peça ao RT que libere para correção.`);
  return f;
}

/** Arquiva a ficha: anexa a cópia assinada pelo colaborador (PDF ou foto). Trocar o anexo também é permitido até o RT conferir. */
export async function anexarFichaAssinada(ctx: Ctx, id: string, arquivo: { conteudo: Buffer; mimeType: string; nome?: string }, agora = new Date()) {
  if (!pode(ctx, "operacao:registrar")) throw new ErroNegocio("Seu perfil não arquiva fichas.");
  const ext = ANEXOS[arquivo.mimeType];
  if (!ext) throw new ErroNegocio("Anexe a ficha assinada em PDF, JPG ou PNG.");
  if (!arquivo.conteudo.length) throw new ErroNegocio("Escolha o arquivo da ficha assinada.");
  if (arquivo.conteudo.length > MAX_ANEXO) throw new ErroNegocio("Arquivo acima de 15 MB.");
  const f = await fichaAlteravel(ctx, id);
  const url = await salvarArquivo(ctx.tenantId, arquivo.conteudo, ext);
  return prisma.$transaction(async (tx) => {
    const atualizada = await tx.fichaEpi.update({
      where: { id: f.id },
      data: { anexoUrl: url, anexoMime: arquivo.mimeType, anexoNome: limpo(arquivo.nome, 120), anexoHash: sha256(arquivo.conteudo), anexadoEm: agora, anexadoPorNome: ctx.nome },
    });
    await registrarAuditoria(tx, ctx, { tabela: "fichaEpi", registroId: f.id, acao: f.anexoUrl ? "TROCA_ANEXO" : "ARQUIVAMENTO", antes: { anexoUrl: f.anexoUrl, anexoHash: f.anexoHash }, depois: { anexoUrl: url, anexoHash: atualizada.anexoHash } });
    return atualizada;
  });
}

/**
 * Alteração pelo monitor (antes da conferência do RT ou depois da liberação). Quem assina o Monitorado por assina de novo.
 * Se as entregas mudarem, o anexo sai (a cópia assinada já não confere): imprima e anexe de novo.
 */
export async function corrigirFichaEpi(ctx: Ctx, id: string, input: Omit<FichaEpiInput, "colaboradorId"> & { motivo: string }, monitor: Monitor, agora = new Date()) {
  if (!pode(ctx, "operacao:registrar")) throw new ErroNegocio("Seu perfil não altera fichas.");
  const motivo = (input.motivo ?? "").trim();
  if (motivo.length < MIN_MOTIVO) throw new ErroNegocio("Escreva o motivo da alteração.", { motivo: "Obrigatório" });
  const f = await fichaAlteravel(ctx, id);
  const itens = validarItens(input.itens, agora);
  const data = limpo(input.data, 10) ?? f.data;
  const observacoes = limpo(input.observacoes, 500);
  const mudouEntregas = JSON.stringify(itens) !== JSON.stringify(f.itens) || data !== f.data;
  return prisma.$transaction(async (tx) => {
    const versao = f.correcoes + 1;
    const anterior = {
      data: f.data,
      itens: f.itens,
      observacoes: f.observacoes,
      anexo: f.anexoUrl ? { url: f.anexoUrl, nome: f.anexoNome, hash: f.anexoHash, anexadoEm: f.anexadoEm, por: f.anexadoPorNome } : null,
      assinatura: { userId: f.userId, nome: f.nome, perfil: f.perfil, dataHora: f.alteradoEm ?? f.dataHora, hash: f.hash, ip: f.ip },
    };
    const hash = hashAssinatura({
      tenantId: ctx.tenantId,
      rq: CODIGO_RQ_EPI,
      numero: f.numero,
      correcao: versao,
      hashAnterior: f.hash,
      colaborador: f.colaboradorId,
      data,
      itens,
      observacoes,
      motivo,
      assinante: { id: monitor.userId, nome: monitor.nome, perfil: monitor.perfil },
      dataHora: agora.toISOString(),
    });
    await tx.controleCorrecao.create({
      data: { tenantId: ctx.tenantId, tipo: "FICHA_EPI", registroId: f.id, versao, anterior: JSON.parse(JSON.stringify(anterior)) as Prisma.InputJsonValue, motivo, userId: monitor.userId, nome: monitor.nome, perfil: monitor.perfil, dataHora: agora, hash, ip: ctx.ip },
    });
    const atualizada = await tx.fichaEpi.update({
      where: { id: f.id },
      data: {
        data,
        itens: itens as unknown as Prisma.InputJsonValue,
        observacoes,
        userId: monitor.userId,
        nome: monitor.nome,
        perfil: monitor.perfil,
        registroProfissional: monitor.registroProfissional ?? null,
        hash,
        ip: ctx.ip,
        alteradoEm: agora,
        correcoes: versao,
        ...(mudouEntregas ? { anexoUrl: null, anexoMime: null, anexoNome: null, anexoHash: null, anexadoEm: null, anexadoPorNome: null } : {}),
      },
    });
    await registrarAuditoria(tx, ctx, { tabela: "fichaEpi", registroId: f.id, acao: "CORRECAO", antes: anterior, depois: atualizada });
    return atualizada;
  });
}

/** Data até quando a ficha fica guardada: indefinida enquanto o colaborador está na equipe. */
export function fichaArquivadaAte(colaboradorExcluidoEm: Date | null): Date | null {
  if (!colaboradorExcluidoEm) return null;
  const d = new Date(colaboradorExcluidoEm);
  d.setFullYear(d.getFullYear() + ANOS_GUARDA_EPI);
  return d;
}

/** Exclusão automática (cron): fichas de colaboradores excluídos do cadastro há mais de 2 anos. Nada é apagado do banco. */
export async function excluirFichasEpiVencidas(agora = new Date()) {
  const limite = new Date(agora);
  limite.setFullYear(limite.getFullYear() - ANOS_GUARDA_EPI);
  const vencidas = await prisma.fichaEpi.findMany({ where: { excluidoEm: null, colaborador: { excluidoEm: { lt: limite } } }, select: { id: true, tenantId: true, numero: true, nomeColaborador: true } });
  for (const f of vencidas) {
    await prisma.$transaction(async (tx) => {
      await tx.fichaEpi.update({ where: { id: f.id }, data: { excluidoEm: agora } });
      const motivo = `Prazo de guarda: ${ANOS_GUARDA_EPI} anos depois de o colaborador sair da equipe.`;
      const descricao = `${numeroFichaEpi(f.numero)} (${f.nomeColaborador})`;
      await tx.controleExclusao.create({
        data: { tenantId: f.tenantId, tipo: "FICHA_EPI", registroId: f.id, descricao, motivo, estavaAssinado: false, userId: "sistema", nome: "Sistema (prazo de guarda)", perfil: null, dataHora: agora, hash: hashAssinatura({ tipo: "FICHA_EPI", registroId: f.id, motivo, dataHora: agora.toISOString() }), ip: null },
      });
    });
  }
  return vencidas.length;
}
