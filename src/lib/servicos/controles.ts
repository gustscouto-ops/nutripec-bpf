import type { ControleVerificacao } from "@prisma/client";
import { prisma, num, type Tx } from "../db";
import { registrarAuditoria } from "../audit";
import { ErroNegocio } from "../erros";
import { hashAssinatura } from "../hash";
import { ehAdminRt, pode } from "../permissions";
import type { Ctx } from "../auth";
import { verificarRq } from "./verificacao";
import { CODIGO_RQ_FORNECEDORES } from "../rq/codigos";

/**
 * Conferência (assinatura do verificador, o RT) e exclusão dos controles lançados.
 *
 * - Os RQs (inclusive a Entrada de MP, RQ 1.2) usam a verificação própria (rq_verificacoes).
 * - Ordem do Dia, Produção, Venda Direta e Expedição usam controle_verificacoes.
 * - Excluir não apaga nada: o registro fica guardado com a marca de excluído e o motivo vai para
 *   controle_exclusoes (imutável). Sai das listas, dos saldos de estoque e da rastreabilidade.
 * - Antes da assinatura do verificador, quem lançou ou o RT pode excluir. Depois, somente o RT.
 */

export type TipoControle = "RQ" | "ENTRADA_MP" | "ORDEM_DIA" | "PRODUCAO" | "VENDA_DIRETA" | "EXPEDICAO" | "AVALIACAO_FORNECEDOR" | "FICHA_EPI";
export const TIPOS_CONTROLE: TipoControle[] = ["RQ", "ENTRADA_MP", "ORDEM_DIA", "PRODUCAO", "VENDA_DIRETA", "EXPEDICAO", "AVALIACAO_FORNECEDOR", "FICHA_EPI"];
/** Tipos conferidos em controle_verificacoes (os demais são RQs). */
export const TIPOS_COM_CONFERENCIA_PROPRIA: TipoControle[] = ["ORDEM_DIA", "PRODUCAO", "VENDA_DIRETA", "EXPEDICAO", "AVALIACAO_FORNECEDOR", "FICHA_EPI"];

export const ROTULO_TIPO_CONTROLE: Record<TipoControle, string> = {
  RQ: "Registro (RQ)",
  ENTRADA_MP: "Entrada de MP",
  ORDEM_DIA: "Ordem do Dia",
  PRODUCAO: "Produção",
  VENDA_DIRETA: "Venda Direta de MP",
  EXPEDICAO: "Expedição",
  AVALIACAO_FORNECEDOR: "Avaliação de Fornecedor (RQ 1.3)",
  FICHA_EPI: "Ficha de EPI e Uniformes (RQ 3.2)",
};

/** Rótulo do tipo na tela de conferência (inclui a ficha de fornecedor, RQ 1.1). */
export const rotuloPendente = (tipo: TipoControle | "FORNECEDOR") => (tipo === "FORNECEDOR" ? "Cadastro de Fornecedor" : ROTULO_TIPO_CONTROLE[tipo]);

type Situacao = {
  descricao: string;
  autorId: string;
  /** Já tem a assinatura do verificador. */
  verificado: boolean;
  excluido: boolean;
  /** Motivo que impede a exclusão (ex.: lote já usado em produção). */
  bloqueio?: string;
};

const pad = (n: number) => String(n).padStart(4, "0");

async function conferencia(db: Tx, tipo: TipoControle, registroId: string) {
  return db.controleVerificacao.findUnique({ where: { tipo_registroId: { tipo, registroId } } });
}

/** Lê o controle e diz quem lançou, se já foi conferido e se algo impede a exclusão. */
export async function situacaoControle(db: Tx, tenantId: string, tipo: TipoControle, id: string): Promise<Situacao> {
  switch (tipo) {
    case "RQ": {
      const rq = await db.rqExecucao.findFirst({ where: { id, tenantId }, include: { verificacao: true, loteMp: true } });
      if (!rq) throw new ErroNegocio("Registro não encontrado.");
      if (rq.loteMp) return situacaoControle(db, tenantId, "ENTRADA_MP", rq.loteMp.id);
      return { descricao: `${rq.codigoRq} nº ${pad(rq.numero)}`, autorId: rq.userIdAssinatura, verificado: !!rq.verificacao, excluido: !!rq.excluidoEm };
    }
    case "ENTRADA_MP": {
      const lote = await db.loteMateriaPrima.findFirst({
        where: { id, tenantId },
        include: {
          rqExecucao: { include: { verificacao: true } },
          materiaPrima: { select: { nomeComercial: true } },
          consumos: { where: { ordem: { excluidoEm: null } }, select: { id: true } },
          vendasDiretas: { where: { venda: { excluidoEm: null } }, select: { id: true } },
        },
      });
      if (!lote) throw new ErroNegocio("Entrada de matéria-prima não encontrada.");
      const usado = lote.consumos.length || lote.vendasDiretas.length;
      return {
        descricao: `Entrada de MP ${lote.codigoLoteInterno} (${lote.materiaPrima.nomeComercial})`,
        autorId: lote.rqExecucao?.userIdAssinatura ?? "",
        verificado: !!lote.rqExecucao?.verificacao,
        excluido: !!lote.excluidoEm,
        bloqueio: usado ? "Este lote já foi usado em produção ou vendido. Exclua primeiro a produção ou a venda direta que usaram o lote." : undefined,
      };
    }
    case "ORDEM_DIA": {
      const o = await db.ordemDia.findFirst({ where: { id, tenantId }, include: { itens: { include: { producao: { select: { excluidoEm: true } } } } } });
      if (!o) throw new ErroNegocio("Ordem do Dia não encontrada.");
      const produzida = o.itens.some((i) => i.producao && !i.producao.excluidoEm);
      return {
        descricao: `Ordem do Dia nº ${pad(o.numero)} (${o.data.split("-").reverse().join("/")})`,
        autorId: o.userId,
        verificado: !!(await conferencia(db, tipo, o.id)),
        excluido: !!o.excluidoEm,
        bloqueio: produzida ? "Já há produção lançada para esta Ordem do Dia. Exclua primeiro a produção." : undefined,
      };
    }
    case "PRODUCAO": {
      const o = await db.producaoOrdem.findFirst({
        where: { id, tenantId },
        include: { expedicoes: { where: { excluidoEm: null }, select: { id: true } }, produto: { select: { nome: true } } },
      });
      if (!o) throw new ErroNegocio("Produção não encontrada.");
      return {
        descricao: `Produção do lote ${o.codigoLoteProduzido} (${o.produto.nome})`,
        autorId: o.operadorUserId,
        verificado: !!(await conferencia(db, tipo, o.id)),
        excluido: !!o.excluidoEm,
        bloqueio: o.expedicoes.length ? "Este lote já foi expedido. Exclua primeiro a expedição." : undefined,
      };
    }
    case "VENDA_DIRETA": {
      const v = await db.vendaDiretaMp.findFirst({ where: { id, tenantId } });
      if (!v) throw new ErroNegocio("Venda direta não encontrada.");
      return { descricao: `Venda Direta de MP nº ${pad(v.numero)}`, autorId: v.userId, verificado: !!(await conferencia(db, tipo, v.id)), excluido: !!v.excluidoEm };
    }
    case "AVALIACAO_FORNECEDOR": {
      const a = await db.avaliacaoFornecedor.findFirst({ where: { id, tenantId }, include: { fornecedor: { select: { razaoSocial: true } } } });
      if (!a) throw new ErroNegocio("Avaliação de fornecedor não encontrada.");
      return { descricao: `Avaliação de fornecedor nº ${pad(a.numero)} (${a.fornecedor.razaoSocial}, ${a.ano})`, autorId: a.userId, verificado: !!(await conferencia(db, tipo, a.id)), excluido: !!a.excluidoEm };
    }
    case "FICHA_EPI": {
      const f = await db.fichaEpi.findFirst({ where: { id, tenantId } });
      if (!f) throw new ErroNegocio("Ficha de EPI não encontrada.");
      return { descricao: `RQ 3.2 nº ${pad(f.numero)} (${f.nomeColaborador})`, autorId: f.userId, verificado: !!(await conferencia(db, tipo, f.id)), excluido: !!f.excluidoEm };
    }
    case "EXPEDICAO": {
      const e = await db.expedicaoEnvio.findFirst({ where: { id, tenantId } });
      if (!e) throw new ErroNegocio("Expedição não encontrada.");
      return { descricao: `Expedição NF ${e.numeroNf} (${e.clienteNome})`, autorId: e.userId, verificado: !!(await conferencia(db, tipo, e.id)), excluido: !!e.excluidoEm };
    }
  }
}

/** Quem pode excluir: antes da conferência, quem lançou ou o RT; depois da assinatura do verificador, somente o RT. */
export function podeExcluir(ctx: Pick<Ctx, "userId" | "perfil" | "administrador">, s: Pick<Situacao, "autorId" | "verificado" | "excluido">) {
  if (s.excluido) return false;
  if (ehAdminRt(ctx)) return true;
  return !s.verificado && s.autorId === ctx.userId;
}

/** Exclui um controle lançado (com motivo). Nada é apagado do banco. */
export async function excluirControle(ctx: Ctx, tipo: TipoControle, id: string, motivo: string, agora = new Date()) {
  if (!TIPOS_CONTROLE.includes(tipo)) throw new ErroNegocio("Tipo de controle inválido.");
  const texto = (motivo ?? "").trim();
  if (texto.length < 10) throw new ErroNegocio("Escreva o motivo da exclusão (mínimo 10 caracteres).");
  return prisma.$transaction(async (tx) => {
    const s = await situacaoControle(tx, ctx.tenantId, tipo, id);
    // RQ 1.2 é a Entrada de MP: exclui o lote junto
    if (tipo === "RQ") {
      const lote = await tx.loteMateriaPrima.findFirst({ where: { rqExecucaoId: id, tenantId: ctx.tenantId } });
      if (lote) return excluirNaTransacao(tx, ctx, "ENTRADA_MP", lote.id, texto, agora, s);
    }
    return excluirNaTransacao(tx, ctx, tipo, id, texto, agora, s);
  });
}

async function excluirNaTransacao(tx: Tx, ctx: Ctx, tipo: TipoControle, id: string, motivo: string, agora: Date, s: Situacao) {
  if (s.excluido) throw new ErroNegocio("Este controle já foi excluído.");
  if (!podeExcluir(ctx, s)) {
    throw new ErroNegocio(
      s.verificado
        ? "Controle já assinado pelo verificador: somente o RT pode excluir."
        : "Somente quem lançou este controle ou o RT pode excluir.",
    );
  }
  if (s.bloqueio) throw new ErroNegocio(s.bloqueio);

  switch (tipo) {
    case "RQ":
      await tx.rqExecucao.update({ where: { id }, data: { excluidoEm: agora } });
      break;
    case "ENTRADA_MP": {
      const lote = await tx.loteMateriaPrima.update({ where: { id }, data: { excluidoEm: agora } });
      if (lote.rqExecucaoId) await tx.rqExecucao.update({ where: { id: lote.rqExecucaoId }, data: { excluidoEm: agora } });
      break;
    }
    case "ORDEM_DIA":
      await tx.ordemDia.update({ where: { id }, data: { excluidoEm: agora } });
      break;
    case "PRODUCAO":
      // libera o item da Ordem do Dia para ser produzido de novo; os consumos deixam de contar no saldo dos lotes
      await tx.producaoOrdem.update({ where: { id }, data: { excluidoEm: agora, ordemDiaItemId: null } });
      break;
    case "VENDA_DIRETA":
      await tx.vendaDiretaMp.update({ where: { id }, data: { excluidoEm: agora } });
      break;
    case "EXPEDICAO":
      await tx.expedicaoEnvio.update({ where: { id }, data: { excluidoEm: agora } });
      break;
    case "AVALIACAO_FORNECEDOR":
      await tx.avaliacaoFornecedor.update({ where: { id }, data: { excluidoEm: agora } });
      break;
    case "FICHA_EPI":
      await tx.fichaEpi.update({ where: { id }, data: { excluidoEm: agora } });
      break;
  }
  const conteudo = { tipo, registroId: id, descricao: s.descricao, motivo, estavaAssinado: s.verificado, por: { id: ctx.userId, nome: ctx.nome, perfil: ctx.perfil }, dataHora: agora.toISOString() };
  const exclusao = await tx.controleExclusao.create({
    data: {
      tenantId: ctx.tenantId,
      tipo,
      registroId: id,
      descricao: s.descricao,
      motivo,
      estavaAssinado: s.verificado,
      userId: ctx.userId,
      nome: ctx.nome,
      perfil: ctx.perfil,
      dataHora: agora,
      hash: hashAssinatura(conteudo),
      ip: ctx.ip,
    },
  });
  await registrarAuditoria(tx, ctx, { tabela: tipo, registroId: id, acao: "EXCLUSAO", depois: exclusao });
  return exclusao;
}

/** Assinatura do verificador (RT). RQs e Entrada de MP vão para a verificação do RQ. */
export async function conferirControle(ctx: Ctx, tipo: TipoControle, id: string, parecer?: string | null, agora = new Date()): Promise<{ id: string }> {
  if (!pode(ctx, "rq:verificar")) throw new ErroNegocio("Somente o RT (verificador) confere e assina os controles.");
  if (tipo === "RQ") return verificarRq(ctx, id, parecer, agora);
  if (tipo === "ENTRADA_MP") {
    const lote = await prisma.loteMateriaPrima.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!lote?.rqExecucaoId) throw new ErroNegocio("Entrada de matéria-prima não encontrada.");
    return verificarRq(ctx, lote.rqExecucaoId, parecer, agora);
  }
  if (!TIPOS_COM_CONFERENCIA_PROPRIA.includes(tipo)) throw new ErroNegocio("Tipo de controle inválido.");
  const s = await situacaoControle(prisma, ctx.tenantId, tipo, id);
  if (s.excluido) throw new ErroNegocio("Este controle foi excluído.");
  const ja = await conferencia(prisma, tipo, id);
  if (ja) throw new ErroNegocio(`Este controle já foi conferido por ${ja.nome}.`);
  if (tipo === "FICHA_EPI") {
    const f = await prisma.fichaEpi.findFirst({ where: { id, tenantId: ctx.tenantId }, select: { anexoUrl: true } });
    if (!f?.anexoUrl) throw new ErroNegocio("A ficha ainda não foi arquivada: anexe a cópia assinada pelo colaborador antes da conferência.");
  }
  const texto = parecer?.trim() || null;
  const usuario = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { registroProfissional: true } });
  const conteudo = { tipo, registroId: id, descricao: s.descricao, verificador: { id: ctx.userId, nome: ctx.nome, perfil: ctx.perfil }, dataHora: agora.toISOString(), parecer: texto };
  return prisma.$transaction(async (tx) => {
    const v = await tx.controleVerificacao.create({
      data: {
        tenantId: ctx.tenantId,
        tipo,
        registroId: id,
        userId: ctx.userId,
        nome: ctx.nome,
        perfil: ctx.perfil,
        registroProfissional: usuario?.registroProfissional ?? null,
        dataHora: agora,
        parecer: texto,
        hash: hashAssinatura(conteudo),
        ip: ctx.ip,
      },
    });
    await registrarAuditoria(tx, ctx, { tabela: "controleVerificacao", registroId: v.id, acao: "VERIFICACAO", depois: v });
    return v;
  });
}

export async function verificacaoDe(tipo: TipoControle, registroId: string): Promise<ControleVerificacao | null> {
  return conferencia(prisma, tipo, registroId);
}

export async function exclusaoDe(tipo: TipoControle, registroId: string) {
  return prisma.controleExclusao.findUnique({ where: { tipo_registroId: { tipo, registroId } } });
}

// ───────────────────────── Estoque dos lotes de MP ─────────────────────────

/**
 * Saldo de cada lote de MP = entrada − dosado em produções não excluídas − vendido diretamente (vendas não excluídas).
 */
export async function saldosMp(db: Tx, tenantId: string, loteIds?: string[]) {
  const filtroLote = loteIds ? { in: loteIds } : undefined;
  const [consumos, vendas] = await Promise.all([
    db.producaoConsumoLote.groupBy({
      by: ["loteMateriaPrimaId"],
      where: { lote: { tenantId }, ordem: { excluidoEm: null }, ...(filtroLote ? { loteMateriaPrimaId: filtroLote } : {}) },
      _sum: { quantidadeUtilizadaKg: true },
    }),
    db.vendaDiretaMpLote.groupBy({
      by: ["loteMateriaPrimaId"],
      where: { venda: { tenantId, excluidoEm: null }, ...(filtroLote ? { loteMateriaPrimaId: filtroLote } : {}) },
      _sum: { quantidadeKg: true },
    }),
  ]);
  const saida = new Map<string, { producao: number; venda: number }>();
  for (const c of consumos) saida.set(c.loteMateriaPrimaId, { producao: num(c._sum.quantidadeUtilizadaKg), venda: 0 });
  for (const v of vendas) {
    const atual = saida.get(v.loteMateriaPrimaId) ?? { producao: 0, venda: 0 };
    atual.venda = num(v._sum.quantidadeKg);
    saida.set(v.loteMateriaPrimaId, atual);
  }
  return saida;
}

/** Controles aguardando a assinatura do verificador (RT), do mais antigo para o mais novo. */
export async function pendentesDeConferencia(tenantId: string) {
  const [rqs, ordensDia, producoes, vendas, expedicoes, conferidos, fornecedores, avaliacoes, fichasEpi] = await Promise.all([
    prisma.rqExecucao.findMany({
      where: { tenantId, excluidoEm: null, verificacao: null },
      select: { id: true, codigoRq: true, numero: true, status: true, nomeAssinatura: true, dataHoraExecucao: true, modelo: { select: { titulo: true } }, loteMp: { select: { id: true, codigoLoteInterno: true } } },
      orderBy: { dataHoraExecucao: "asc" },
      take: 300,
    }),
    prisma.ordemDia.findMany({ where: { tenantId, excluidoEm: null }, select: { id: true, numero: true, data: true, userNome: true, createdAt: true }, orderBy: { createdAt: "asc" } }),
    prisma.producaoOrdem.findMany({
      where: { tenantId, excluidoEm: null },
      select: { id: true, codigoLoteProduzido: true, operadorNome: true, dataHoraInicio: true, produto: { select: { nome: true } } },
      orderBy: { dataHoraInicio: "asc" },
    }),
    prisma.vendaDiretaMp.findMany({
      where: { tenantId, excluidoEm: null },
      select: { id: true, numero: true, clienteNome: true, userNome: true, dataHora: true, materiaPrima: { select: { nomeComercial: true } } },
      orderBy: { dataHora: "asc" },
    }),
    prisma.expedicaoEnvio.findMany({ where: { tenantId, excluidoEm: null }, select: { id: true, numeroNf: true, clienteNome: true, userNome: true, dataHora: true }, orderBy: { dataHora: "asc" } }),
    prisma.controleVerificacao.findMany({ where: { tenantId }, select: { tipo: true, registroId: true } }),
    // fichas de fornecedor (RQ 1.1) já assinadas pelo Monitor e aguardando o Verificado por (RT)
    prisma.fornecedor.findMany({
      where: { tenantId, excluidoEm: null, assinaturas: { some: { papel: "MONITORADO" } } },
      select: { id: true, codigo: true, razaoSocial: true, revisao: true, assinaturas: { select: { papel: true, revisao: true, nome: true, dataHora: true } } },
    }),
    prisma.avaliacaoFornecedor.findMany({
      where: { tenantId, excluidoEm: null },
      select: { id: true, numero: true, ano: true, nome: true, dataHora: true, resultado: true, fornecedor: { select: { razaoSocial: true } } },
      orderBy: { dataHora: "asc" },
    }),
    // fichas de EPI só entram na conferência depois de arquivadas (anexo assinado pelo colaborador)
    prisma.fichaEpi.findMany({
      where: { tenantId, excluidoEm: null, anexoUrl: { not: null } },
      select: { id: true, numero: true, nomeColaborador: true, nome: true, anexadoEm: true, dataHora: true },
      orderBy: { dataHora: "asc" },
    }),
  ]);
  const feito = new Set(conferidos.map((c) => `${c.tipo}|${c.registroId}`));
  type Pendente = { tipo: TipoControle | "FORNECEDOR"; id: string; titulo: string; detalhe: string; por: string; quando: Date; href: string; naoConforme?: boolean };
  const lista: Pendente[] = [
    ...rqs.map<Pendente>((r) =>
      r.loteMp
        ? { tipo: "ENTRADA_MP", id: r.loteMp.id, titulo: `Entrada de MP · ${r.codigoRq} nº ${pad(r.numero)}`, detalhe: `Lote ${r.loteMp.codigoLoteInterno}`, por: r.nomeAssinatura, quando: r.dataHoraExecucao, href: `/recebimento/${r.id}`, naoConforme: r.status === "NAO_CONFORME" }
        : { tipo: "RQ", id: r.id, titulo: `${r.codigoRq} nº ${pad(r.numero)}`, detalhe: r.modelo.titulo, por: r.nomeAssinatura, quando: r.dataHoraExecucao, href: `/rqs/${r.id}`, naoConforme: r.status === "NAO_CONFORME" },
    ),
    ...ordensDia
      .filter((o) => !feito.has(`ORDEM_DIA|${o.id}`))
      .map<Pendente>((o) => ({ tipo: "ORDEM_DIA", id: o.id, titulo: `Ordem do Dia nº ${pad(o.numero)}`, detalhe: `Produção de ${o.data.split("-").reverse().join("/")}`, por: o.userNome, quando: o.createdAt, href: `/ordem-do-dia/${o.id}` })),
    ...producoes
      .filter((o) => !feito.has(`PRODUCAO|${o.id}`))
      .map<Pendente>((o) => ({ tipo: "PRODUCAO", id: o.id, titulo: `Produção · lote ${o.codigoLoteProduzido}`, detalhe: o.produto.nome, por: o.operadorNome, quando: o.dataHoraInicio, href: `/producao/${o.id}` })),
    ...vendas
      .filter((v) => !feito.has(`VENDA_DIRETA|${v.id}`))
      .map<Pendente>((v) => ({ tipo: "VENDA_DIRETA", id: v.id, titulo: `Venda Direta de MP nº ${pad(v.numero)}`, detalhe: `${v.clienteNome} · ${v.materiaPrima.nomeComercial}`, por: v.userNome, quando: v.dataHora, href: `/venda-direta/${v.id}` })),
    ...expedicoes
      .filter((e) => !feito.has(`EXPEDICAO|${e.id}`))
      .map<Pendente>((e) => ({ tipo: "EXPEDICAO", id: e.id, titulo: `Expedição · NF ${e.numeroNf}`, detalhe: e.clienteNome, por: e.userNome, quando: e.dataHora, href: `/expedicao/${e.id}` })),
    ...avaliacoes
      .filter((a) => !feito.has(`AVALIACAO_FORNECEDOR|${a.id}`))
      .map<Pendente>((a) => ({
        tipo: "AVALIACAO_FORNECEDOR",
        id: a.id,
        titulo: `RQ 1.3 · Avaliação de fornecedor nº ${pad(a.numero)}`,
        detalhe: `${a.fornecedor.razaoSocial} · ${a.ano}`,
        por: a.nome,
        quando: a.dataHora,
        href: `/avaliacao-fornecedores/${a.id}`,
        naoConforme: a.resultado === "REPROVADO",
      })),
    ...fichasEpi
      .filter((f) => !feito.has(`FICHA_EPI|${f.id}`))
      .map<Pendente>((f) => ({ tipo: "FICHA_EPI", id: f.id, titulo: `RQ 3.2 · Ficha de EPI e Uniformes nº ${pad(f.numero)}`, detalhe: f.nomeColaborador, por: f.nome, quando: f.anexadoEm ?? f.dataHora, href: `/epi/${f.id}` })),
    ...fornecedores.flatMap<Pendente>((f) => {
      const atuais = f.assinaturas.filter((a) => a.revisao === f.revisao);
      const monitor = atuais.find((a) => a.papel === "MONITORADO");
      if (!monitor || atuais.some((a) => a.papel === "VERIFICADO")) return [];
      const codigo = f.codigo ? String(f.codigo).padStart(3, "0") : "—";
      return [{ tipo: "FORNECEDOR", id: f.id, titulo: `${CODIGO_RQ_FORNECEDORES} · Ficha de fornecedor ${codigo}`, detalhe: f.razaoSocial, por: monitor.nome, quando: monitor.dataHora, href: `/fornecedores?editar=${f.id}#assinaturas` }];
    }),
  ];
  return lista.sort((a, b) => a.quando.getTime() - b.quando.getTime());
}

/** Quantos controles aguardam a conferência do RT (contador do menu). */
export async function contarPendentesConferencia(tenantId: string): Promise<number> {
  const [r] = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT
      (SELECT count(*) FROM rq_execucoes e WHERE e.tenant_id = ${tenantId} AND e.excluido_em IS NULL
         AND NOT EXISTS (SELECT 1 FROM rq_verificacoes v WHERE v.rq_execucao_id = e.id))
    + (SELECT count(*) FROM ordens_dia o WHERE o.tenant_id = ${tenantId} AND o.excluido_em IS NULL
         AND NOT EXISTS (SELECT 1 FROM controle_verificacoes v WHERE v.tipo = 'ORDEM_DIA' AND v.registro_id = o.id))
    + (SELECT count(*) FROM producao_ordens o WHERE o.tenant_id = ${tenantId} AND o.excluido_em IS NULL
         AND NOT EXISTS (SELECT 1 FROM controle_verificacoes v WHERE v.tipo = 'PRODUCAO' AND v.registro_id = o.id))
    + (SELECT count(*) FROM vendas_diretas_mp o WHERE o.tenant_id = ${tenantId} AND o.excluido_em IS NULL
         AND NOT EXISTS (SELECT 1 FROM controle_verificacoes v WHERE v.tipo = 'VENDA_DIRETA' AND v.registro_id = o.id))
    + (SELECT count(*) FROM expedicao_envios o WHERE o.tenant_id = ${tenantId} AND o.excluido_em IS NULL
         AND NOT EXISTS (SELECT 1 FROM controle_verificacoes v WHERE v.tipo = 'EXPEDICAO' AND v.registro_id = o.id))
    + (SELECT count(*) FROM avaliacoes_fornecedor o WHERE o.tenant_id = ${tenantId} AND o.excluido_em IS NULL
         AND NOT EXISTS (SELECT 1 FROM controle_verificacoes v WHERE v.tipo = 'AVALIACAO_FORNECEDOR' AND v.registro_id = o.id))
    + (SELECT count(*) FROM fichas_epi o WHERE o.tenant_id = ${tenantId} AND o.excluido_em IS NULL AND o.anexo_url IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM controle_verificacoes v WHERE v.tipo = 'FICHA_EPI' AND v.registro_id = o.id))
    + (SELECT count(*) FROM fornecedores f WHERE f.tenant_id = ${tenantId} AND f.excluido_em IS NULL
         AND EXISTS (SELECT 1 FROM fornecedor_assinaturas a WHERE a.fornecedor_id = f.id AND a.papel = 'MONITORADO' AND a.revisao = f.revisao)
         AND NOT EXISTS (SELECT 1 FROM fornecedor_assinaturas a WHERE a.fornecedor_id = f.id AND a.papel = 'VERIFICADO' AND a.revisao = f.revisao)) AS n`;
  return Number(r?.n ?? 0);
}
