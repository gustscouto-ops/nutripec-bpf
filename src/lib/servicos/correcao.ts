import { documentoDoRq, type DocumentoRq } from "./treinamento";
import { Prisma, type ControleCorrecao, type ControleLiberacao } from "@prisma/client";
import { prisma, type Tx } from "../db";
import { registrarAuditoria } from "../audit";
import { ErroNegocio } from "../erros";
import { hashAssinatura } from "../hash";
import { pode } from "../permissions";
import type { Ctx } from "../auth";
import { avaliarRespostas, type CampoRq, type Limites, type Respostas } from "../rq/campos";
import { CODIGO_RQ_RECEBIMENTO, codigoAtual } from "../rq/codigos";
import { abrirNcsDaExecucao, gravarFotos, MAX_FOTOS, type FotoEntrada } from "./rq";
import { CRITERIOS, type IdCriterio, type ItemAvaliacao, LIMITE_FALTAS, type Nota, type RegistroMapa } from "./avaliacao-fornecedor-regras";

/**
 * Correção dos registros (vale para todas as RQs):
 * - Antes da assinatura do verificador (RT), o monitor pode alterar o registro. Ele assina de novo com a senha,
 *   e a versão anterior (conteúdo e assinatura) fica guardada em controle_correcoes, imutável.
 * - Depois que o verificador assina, ninguém altera. Só volta a ser possível quando o verificador libera o
 *   registro para correção: a assinatura dele vai para controle_liberacoes e o registro aguarda nova conferência.
 * O banco só aceita a alteração dentro da transação que gravou a versão anterior (gatilhos da migration).
 */

export type TipoCorrigivel = "RQ" | "AVALIACAO_FORNECEDOR" | "FICHA_EPI";
export type Monitor = { userId: string; nome: string; perfil: Ctx["perfil"]; registroProfissional?: string | null };

const pad = (n: number) => String(n).padStart(4, "0");
const MIN_MOTIVO = 5;

async function permitirNaTransacao(tx: Tx, chave: "correcao" | "liberacao", id: string) {
  await tx.$executeRaw`SELECT set_config(${`nutripec.${chave}`}, ${id}, true)`;
}

/** Quem pode alterar: quem lança os controles (Monitor, RT, Administrador), enquanto não houver assinatura do verificador. */
export function podeAlterar(ctx: Pick<Ctx, "perfil" | "administrador">, s: { verificado: boolean; excluido: boolean }) {
  return pode(ctx, "operacao:registrar") && !s.verificado && !s.excluido;
}

/** Quem libera para correção: o verificador (RT / Administrador), e só depois de ter assinado. */
export function podeLiberar(ctx: Pick<Ctx, "perfil" | "administrador">, s: { verificado: boolean; excluido: boolean }) {
  return pode(ctx, "rq:verificar") && s.verificado && !s.excluido;
}

export async function historicoCorrecoes(tipo: TipoCorrigivel, registroId: string) {
  const [correcoes, liberacoes] = await Promise.all([
    prisma.controleCorrecao.findMany({ where: { tipo, registroId }, orderBy: { versao: "asc" } }),
    prisma.controleLiberacao.findMany({ where: { tipo, registroId }, orderBy: { dataHora: "asc" } }),
  ]);
  return { correcoes, liberacoes };
}
export type HistoricoCorrecoes = { correcoes: ControleCorrecao[]; liberacoes: ControleLiberacao[] };

// ───────────────────────── Liberação para correção ─────────────────────────

export async function liberarParaCorrecao(ctx: Ctx, tipo: TipoCorrigivel, id: string, motivo: string, agora = new Date()) {
  if (!pode(ctx, "rq:verificar")) throw new ErroNegocio("Somente o verificador (RT) libera o registro para correção.");
  const texto = (motivo ?? "").trim();
  if (texto.length < MIN_MOTIVO) throw new ErroNegocio("Escreva o que precisa ser corrigido.");
  return prisma.$transaction(async (tx) => {
    let verificacao: { id: string } & Record<string, unknown>;
    let descricao: string;
    if (tipo === "RQ") {
      const rq = await tx.rqExecucao.findFirst({ where: { id, tenantId: ctx.tenantId }, include: { verificacao: true } });
      if (!rq) throw new ErroNegocio("Registro não encontrado.");
      if (rq.excluidoEm) throw new ErroNegocio("Este registro foi excluído.");
      if (!rq.verificacao) throw new ErroNegocio("Este registro ainda não foi assinado pelo verificador: o monitor já pode alterar.");
      verificacao = rq.verificacao;
      descricao = `${rq.codigoRq} nº ${pad(rq.numero)}`;
    } else if (tipo === "FICHA_EPI") {
      const f = await tx.fichaEpi.findFirst({ where: { id, tenantId: ctx.tenantId } });
      if (!f) throw new ErroNegocio("Ficha de EPI não encontrada.");
      if (f.excluidoEm) throw new ErroNegocio("Esta ficha foi excluída.");
      const v = await tx.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo, registroId: id } } });
      if (!v) throw new ErroNegocio("Esta ficha ainda não foi conferida pelo verificador: o monitor já pode alterar.");
      verificacao = v;
      descricao = `RQ 3.2 nº ${pad(f.numero)}`;
    } else {
      const a = await tx.avaliacaoFornecedor.findFirst({ where: { id, tenantId: ctx.tenantId } });
      if (!a) throw new ErroNegocio("Avaliação não encontrada.");
      if (a.excluidoEm) throw new ErroNegocio("Esta avaliação foi excluída.");
      const v = await tx.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo, registroId: id } } });
      if (!v) throw new ErroNegocio("Esta avaliação ainda não foi assinada pelo verificador: o monitor já pode alterar.");
      verificacao = v;
      descricao = `RQ 1.3 nº ${pad(a.numero)}`;
    }
    const conteudo = { tipo, registroId: id, verificacao, motivo: texto, liberadoPor: { id: ctx.userId, nome: ctx.nome, perfil: ctx.perfil }, dataHora: agora.toISOString() };
    const lib = await tx.controleLiberacao.create({
      data: {
        tenantId: ctx.tenantId,
        tipo,
        registroId: id,
        verificacao: JSON.parse(JSON.stringify(verificacao)) as Prisma.InputJsonValue,
        motivo: texto,
        userId: ctx.userId,
        nome: ctx.nome,
        perfil: ctx.perfil,
        dataHora: agora,
        hash: hashAssinatura(conteudo),
        ip: ctx.ip,
      },
    });
    await permitirNaTransacao(tx, "liberacao", verificacao.id);
    if (tipo === "RQ") await tx.rqVerificacao.delete({ where: { id: verificacao.id } });
    else await tx.controleVerificacao.delete({ where: { id: verificacao.id } });
    await registrarAuditoria(tx, ctx, { tabela: tipo === "RQ" ? "rqExecucao" : tipo === "FICHA_EPI" ? "fichaEpi" : "avaliacaoFornecedor", registroId: id, acao: "LIBERACAO_CORRECAO", antes: verificacao, depois: lib });
    return { liberacao: lib, descricao };
  });
}

// ───────────────────────── Correção de um RQ (inclusive a Entrada de MP, RQ 1.2) ─────────────────────────

export type CorrecaoRqInput = {
  respostas: Respostas;
  observacoes?: string | null;
  motivo: string;
  /** Só na Entrada de MP: dados do veículo e da nota (produto, lote e quantidade não mudam: para isso, exclua e lance de novo). */
  carga?: { numeroNf?: string | null; placaVeiculo?: string | null; motorista?: string | null };
  /** Fotos novas e fotos retiradas (ids). A foto retirada não é apagada: fica marcada com a versão da correção. */
  fotosNovas?: FotoEntrada[];
  fotosRemover?: string[];
};

export async function corrigirRq(ctx: Ctx, id: string, input: CorrecaoRqInput, monitor: Monitor, agora = new Date()) {
  if (!pode(ctx, "operacao:registrar")) throw new ErroNegocio("Seu perfil não altera registros.");
  const motivo = (input.motivo ?? "").trim();
  if (motivo.length < MIN_MOTIVO) throw new ErroNegocio("Escreva o motivo da alteração.", { motivo: "Obrigatório" });
  const rq = await prisma.rqExecucao.findFirst({ where: { id, tenantId: ctx.tenantId }, include: { verificacao: true, loteMp: true, modelo: { include: { pop: true } }, naoConformidades: true, fotos: { where: { removidaEm: null } } } });
  if (!rq) throw new ErroNegocio("Registro não encontrado.");
  if (rq.excluidoEm) throw new ErroNegocio("Este registro foi excluído.");
  if (rq.verificacao) throw new ErroNegocio(`Registro já assinado pelo verificador (${rq.verificacao.nome}). Para alterar, peça ao RT que libere para correção.`);

  const recebimento = codigoAtual(rq.codigoRq) === CODIGO_RQ_RECEBIMENTO;
  const campos = ((rq.campos as unknown as CampoRq[]).length ? rq.campos : rq.modelo.campos) as unknown as CampoRq[];
  const cabecalhoAntes = rq.cabecalho as Record<string, unknown>;
  const observacoes = input.observacoes?.trim() || null;
  let entrada = input.respostas ?? {};
  let limites: Limites = {};
  let cabecalho = cabecalhoAntes;
  if (recebimento) {
    limites = (cabecalhoAntes.limites as Limites) ?? {};
    // na ficha de entrada o NÃO é descrito em Observações (igual ao lançamento)
    entrada = Object.fromEntries(
      Object.entries(entrada).map(([k, r]) => [k, r && observacoes && observacoes.length >= 5 ? { ...r, descricaoNc: observacoes, acaoCorretiva: "Lote em quarentena até a decisão do RT." } : r]),
    );
    const c = input.carga ?? {};
    cabecalho = {
      ...cabecalhoAntes,
      numeroNf: c.numeroNf !== undefined ? (c.numeroNf ?? "").trim() : cabecalhoAntes.numeroNf,
      placaVeiculo: c.placaVeiculo !== undefined ? c.placaVeiculo?.trim().toUpperCase() || null : cabecalhoAntes.placaVeiculo,
      motorista: c.motorista !== undefined ? c.motorista?.trim() || null : cabecalhoAntes.motorista,
    };
  }
  const avaliacao = avaliarRespostas(campos, entrada, limites);
  if (recebimento && Object.values(avaliacao.erros).some((e) => e.startsWith("Não conformidade"))) {
    throw new ErroNegocio("Há item com NÃO (ou umidade acima do limite): descreva o ocorrido em Observações.", { observacoes: "Descreva a não conformidade" });
  }
  if (Object.keys(avaliacao.erros).length) throw new ErroNegocio("Checklist incompleto. Revise os itens destacados.", avaliacao.erros);

  const remover = new Set((input.fotosRemover ?? []).filter((fid) => rq.fotos.some((f) => f.id === fid)));
  const novasEntradas = input.fotosNovas ?? [];
  if (rq.fotos.length - remover.size + novasEntradas.length > MAX_FOTOS) throw new ErroNegocio(`O registro pode ter no máximo ${MAX_FOTOS} fotos.`);
  const fotosNovas = await gravarFotos(ctx.tenantId, novasEntradas);
  const fotosFinais = [...rq.fotos.filter((f) => !remover.has(f.id)).map((f) => f.hashArquivo), ...fotosNovas.map((f) => f.hashArquivo)];

  const feito = await prisma.$transaction(async (tx) => {
    const versao = rq.correcoes + 1;
    const anterior = {
      respostas: rq.respostas,
      observacoes: rq.observacoes,
      cabecalho: rq.cabecalho,
      status: rq.status,
      fotos: rq.fotos.map((f) => ({ id: f.id, descricao: f.descricao, hash: f.hashArquivo })),
      assinatura: { userId: rq.userIdAssinatura, nome: rq.nomeAssinatura, perfil: rq.perfilAssinatura, dataHora: rq.alteradoEm ?? rq.dataHoraExecucao, hash: rq.hashAssinatura, ip: rq.ipOrigem },
    };
    const hash = hashAssinatura({
      tenantId: ctx.tenantId,
      rq: rq.codigoRq,
      numero: rq.numero,
      correcao: versao,
      hashAnterior: rq.hashAssinatura,
      dataHora: agora.toISOString(),
      assinante: { id: monitor.userId, nome: monitor.nome, perfil: monitor.perfil },
      status: avaliacao.status,
      cabecalho,
      respostas: avaliacao.respostas,
      observacoes,
      fotos: fotosFinais,
      motivo,
    });
    await tx.controleCorrecao.create({
      data: {
        tenantId: ctx.tenantId,
        tipo: "RQ",
        registroId: rq.id,
        versao,
        anterior: JSON.parse(JSON.stringify(anterior)) as Prisma.InputJsonValue,
        motivo,
        userId: monitor.userId,
        nome: monitor.nome,
        perfil: monitor.perfil,
        dataHora: agora,
        hash,
        ip: ctx.ip,
      },
    });
    await permitirNaTransacao(tx, "correcao", rq.id);
    const atualizado = await tx.rqExecucao.update({
      where: { id: rq.id },
      data: {
        respostas: avaliacao.respostas as Prisma.InputJsonValue,
        observacoes,
        cabecalho: cabecalho as Prisma.InputJsonValue,
        status: avaliacao.status,
        hashAssinatura: hash,
        userIdAssinatura: monitor.userId,
        nomeAssinatura: monitor.nome,
        perfilAssinatura: monitor.perfil,
        ipOrigem: ctx.ip,
        alteradoEm: agora,
        correcoes: versao,
      },
    });
    if (remover.size) {
      await tx.rqExecucaoFoto.updateMany({ where: { id: { in: [...remover] }, rqExecucaoId: rq.id }, data: { removidaEm: agora, removidaNaCorrecao: versao } });
    }
    if (fotosNovas.length) {
      await tx.rqExecucaoFoto.createMany({ data: fotosNovas.map((f) => ({ ...f, rqExecucaoId: rq.id, incluidaNaCorrecao: versao })) });
    }
    await registrarAuditoria(tx, ctx, { tabela: "rqExecucao", registroId: rq.id, acao: "CORRECAO", antes: anterior, depois: { ...atualizado, fotos: fotosFinais } });
    // item que passou a ser NÃO abre a sua NC (as já abertas seguem o próprio tratamento)
    const jaAbertas = new Set(rq.naoConformidades.map((n) => n.campoId));
    const novas = { ...avaliacao, naoConformidades: avaliacao.naoConformidades.filter((n) => !jaAbertas.has(n.campoId)) };
    const ncs = await abrirNcsDaExecucao(
      tx,
      ctx,
      atualizado,
      rq.modelo,
      novas,
      recebimento ? { fornecedorId: (cabecalhoAntes.fornecedor as { id?: string })?.id, loteReferencia: rq.loteMp?.codigoLoteInterno } : {},
    );
    // na entrada de MP, enquanto o RT não decidiu, o lote acompanha o resultado da avaliação
    if (rq.loteMp && !rq.loteMp.decisaoRtEm) {
      const status = avaliacao.status === "CONFORME" ? "LIBERADO" : "QUARENTENA";
      if (rq.loteMp.status !== status) await tx.loteMateriaPrima.update({ where: { id: rq.loteMp.id }, data: { status } });
    }
    return { execucao: atualizado, ncs };
  });
  if (recebimento && feito.execucao.status === "NAO_CONFORME") {
    const { reprovarSeAtingiuLimite } = await import("./avaliacao-fornecedor");
    const fornecedorId = (cabecalhoAntes.fornecedor as { id?: string })?.id;
    if (fornecedorId) await reprovarSeAtingiuLimite(ctx, fornecedorId, rq.loteMp?.dataRecebimento ?? rq.dataHoraExecucao);
  }
  return feito;
}

// ───────────────────────── Correção da avaliação anual do fornecedor (RQ 1.3) ─────────────────────────

export async function corrigirAvaliacao(
  ctx: Ctx,
  id: string,
  input: { registroMapa: RegistroMapa; criterios: Record<IdCriterio, Nota>; observacoes?: string | null; reprovar?: boolean; motivo: string },
  monitor: Monitor,
  agora = new Date(),
) {
  if (!pode(ctx, "operacao:registrar")) throw new ErroNegocio("Seu perfil não altera avaliações.");
  const motivo = (input.motivo ?? "").trim();
  if (motivo.length < MIN_MOTIVO) throw new ErroNegocio("Escreva o motivo da alteração.");
  const a = await prisma.avaliacaoFornecedor.findFirst({ where: { id, tenantId: ctx.tenantId }, include: { fornecedor: true } });
  if (!a) throw new ErroNegocio("Avaliação não encontrada.");
  if (a.excluidoEm) throw new ErroNegocio("Esta avaliação foi excluída.");
  const v = await prisma.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo: "AVALIACAO_FORNECEDOR", registroId: id } } });
  if (v) throw new ErroNegocio(`Avaliação já assinada pelo verificador (${v.nome}). Para alterar, peça ao RT que libere para correção.`);
  if (!["SIM", "NAO", "NA"].includes(input.registroMapa)) throw new ErroNegocio("Marque se o fornecedor possui registro no MAPA (Sim, Não ou N/A).");
  const criterios = Object.fromEntries(CRITERIOS.map((c) => [c.id, input.criterios?.[c.id]])) as Record<IdCriterio, Nota>;
  const semNota = CRITERIOS.filter((c) => !["OTIMO", "BOM", "REGULAR"].includes(criterios[c.id]));
  if (semNota.length) throw new ErroNegocio(`Marque Ótimo, Bom ou Regular em: ${semNota.map((c) => c.rotulo).join(", ")}.`);
  // as faltas do ano ficam como estavam na assinatura; o critério das 3 faltas continua valendo
  const pelaRegra = (a.itens as unknown as ItemAvaliacao[]).some((i) => i.faltas >= LIMITE_FALTAS);
  const resultado = pelaRegra || input.reprovar ? "REPROVADO" : "APROVADO";
  const observacoes = input.observacoes?.trim() || null;

  return prisma.$transaction(async (tx) => {
    const versao = a.correcoes + 1;
    const anterior = {
      resultado: a.resultado,
      registroMapa: a.registroMapa,
      criterios: a.criterios,
      observacoes: a.observacoes,
      assinatura: { userId: a.userId, nome: a.nome, perfil: a.perfil, registroProfissional: a.registroProfissional, dataHora: a.alteradoEm ?? a.dataHora, hash: a.hash, ip: a.ip },
    };
    const hash = hashAssinatura({
      tenantId: ctx.tenantId,
      rq: "RQ 1.3",
      numero: a.numero,
      correcao: versao,
      hashAnterior: a.hash,
      fornecedor: a.fornecedorId,
      ano: a.ano,
      resultado,
      registroMapa: input.registroMapa,
      criterios,
      observacoes,
      motivo,
      assinante: { id: monitor.userId, nome: monitor.nome, perfil: monitor.perfil },
      dataHora: agora.toISOString(),
    });
    await tx.controleCorrecao.create({
      data: {
        tenantId: ctx.tenantId,
        tipo: "AVALIACAO_FORNECEDOR",
        registroId: a.id,
        versao,
        anterior: JSON.parse(JSON.stringify(anterior)) as Prisma.InputJsonValue,
        motivo,
        userId: monitor.userId,
        nome: monitor.nome,
        perfil: monitor.perfil,
        dataHora: agora,
        hash,
        ip: ctx.ip,
      },
    });
    await permitirNaTransacao(tx, "correcao", a.id);
    const atualizada = await tx.avaliacaoFornecedor.update({
      where: { id: a.id },
      data: {
        resultado,
        registroMapa: input.registroMapa,
        criterios,
        observacoes,
        userId: monitor.userId,
        nome: monitor.nome,
        perfil: monitor.perfil,
        registroProfissional: monitor.registroProfissional ?? null,
        hash,
        ip: ctx.ip,
        sessaoUserId: ctx.userId,
        alteradoEm: agora,
        correcoes: versao,
      },
    });
    await registrarAuditoria(tx, ctx, { tabela: "avaliacaoFornecedor", registroId: a.id, acao: "CORRECAO", antes: anterior, depois: atualizada });
    if (resultado === "REPROVADO" && a.fornecedor.statusQualificacao !== "REPROVADO") {
      await tx.fornecedor.update({ where: { id: a.fornecedorId }, data: { statusQualificacao: "REPROVADO", dataQualificacao: agora } });
      await registrarAuditoria(tx, ctx, { tabela: "fornecedor", registroId: a.fornecedorId, acao: "REPROVACAO_AVALIACAO", antes: { statusQualificacao: a.fornecedor.statusQualificacao }, depois: { statusQualificacao: "REPROVADO", avaliacao: a.id } });
    }
    return atualizada;
  });
}

// ───────────────────────── Lançamentos que o monitor ainda pode alterar ─────────────────────────

/** Registros sem a assinatura do verificador (nunca conferidos ou liberados para correção). */
const comAnexo = (d: DocumentoRq | null, anexada: boolean) => (d ? { ...d, anexada } : null);

export async function lancamentosAlteraveis(ctx: Ctx) {
  const todos = pode(ctx, "rq:verificar");
  const [rqs, avaliacoes, liberadas] = await Promise.all([
    prisma.rqExecucao.findMany({
      where: { tenantId: ctx.tenantId, excluidoEm: null, verificacao: null, ...(todos ? {} : { userIdAssinatura: ctx.userId }) },
      include: { modelo: { select: { titulo: true, campos: true } }, loteMp: { select: { codigoLoteInterno: true } }, _count: { select: { anexos: true } } },
      orderBy: { dataHoraExecucao: "desc" },
      take: 200,
    }),
    prisma.avaliacaoFornecedor.findMany({
      where: { tenantId: ctx.tenantId, excluidoEm: null, ...(todos ? {} : { OR: [{ userId: ctx.userId }, { sessaoUserId: ctx.userId }] }) },
      include: { fornecedor: { select: { razaoSocial: true } } },
      orderBy: { dataHora: "desc" },
      take: 200,
    }),
    prisma.controleLiberacao.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { dataHora: "desc" } }),
  ]);
  const verificadas = new Set(
    (await prisma.controleVerificacao.findMany({ where: { tipo: "AVALIACAO_FORNECEDOR", registroId: { in: avaliacoes.map((a) => a.id) } }, select: { registroId: true } })).map((v) => v.registroId),
  );
  const ultimaLiberacao = new Map<string, ControleLiberacao>();
  for (const l of liberadas) if (!ultimaLiberacao.has(l.registroId)) ultimaLiberacao.set(l.registroId, l);
  // a liberação vale até a próxima alteração do monitor
  const pendente = (id: string, alteradoEm: Date | null) => {
    const l = ultimaLiberacao.get(id);
    return l && (!alteradoEm || alteradoEm < l.dataHora) ? l : null;
  };
  return [
    ...rqs.map((r) => ({
      tipo: "RQ" as const,
      id: r.id,
      titulo: `${r.codigoRq} nº ${pad(r.numero)} · ${r.modelo.titulo}${r.loteMp ? ` · lote ${r.loteMp.codigoLoteInterno}` : ""}`,
      dataHora: r.alteradoEm ?? r.dataHoraExecucao,
      monitor: r.nomeAssinatura,
      alterarHref: `/rqs/${r.id}/alterar`,
      liberacao: pendente(r.id, r.alteradoEm),
      lista: comAnexo(documentoDoRq(r.codigoRq, ((r.campos as unknown as CampoRq[]).length ? r.campos : r.modelo.campos) as unknown as CampoRq[]), r._count.anexos > 0),
    })),
    ...avaliacoes
      .filter((a) => !verificadas.has(a.id))
      .map((a) => ({
        tipo: "AVALIACAO_FORNECEDOR" as const,
        id: a.id,
        titulo: `RQ 1.3 nº ${pad(a.numero)} · Avaliação ${a.ano} · ${a.fornecedor.razaoSocial}`,
        dataHora: a.alteradoEm ?? a.dataHora,
        monitor: a.nome,
        alterarHref: `/avaliacao-fornecedores/${a.id}/alterar`,
        liberacao: pendente(a.id, a.alteradoEm),
        lista: comAnexo(null, false),
      })),
  ].sort((x, y) => y.dataHora.getTime() - x.dataHora.getTime());
}
