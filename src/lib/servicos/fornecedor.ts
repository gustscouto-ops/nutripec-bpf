import bcrypt from "bcryptjs";
import type { Fornecedor, FornecedorAssinatura, Perfil, StatusQualificacao } from "@prisma/client";
import { prisma, type Tx } from "../db";
import { registrarAuditoria } from "../audit";
import { ErroNegocio } from "../erros";
import { hashAssinatura } from "../hash";
import { ehAdminRt, pode } from "../permissions";
import { CODIGO_RQ_FORNECEDORES } from "../rq/codigos";
import type { Ctx } from "../auth";

/**
 * POP 01 — Cadastro de Fornecedores no modelo da ficha RQ 1.1:
 * código, nome da empresa, CNPJ/CPF, endereço, nº, cidade, CEP, e-mail, telefones, produtos fornecidos com o
 * nº de registro no MAPA (até 11 linhas), situação cadastral e observações internas.
 *
 * Assinatura eletrônica dupla: "Monitorado por" (supervisor / qualidade) e "Verificado por" (sempre o RT), nesta ordem:
 * o RT confere e assina só depois que o Monitor assinou e salvou a ficha.
 * Cada um assina com a própria senha. Alterar os dados da ficha abre uma nova revisão, e a ficha precisa ser
 * assinada de novo. Sem as duas assinaturas, o PDF sai com a marca d'água "AGUARDANDO ASSINATURA".
 *
 * A ficha nunca é apagada do banco: a exclusão é manual, com motivo, e o fornecedor fica arquivado.
 * Depois da assinatura do RT, só o RT/Administrador exclui.
 */

export const FICHA_RQ01 = { codigo: CODIGO_RQ_FORNECEDORES, titulo: "Cadastro de Fornecedores", revisao: 2, dataPop: "2026-11-18" };
export const MAX_LINHAS_PRODUTO = 11;
export type PapelFicha = "MONITORADO" | "VERIFICADO";
export const ROTULO_PAPEL_FICHA: Record<PapelFicha, string> = { MONITORADO: "Monitorado por", VERIFICADO: "Verificado por (RT)" };

export const codigoFicha = (codigo: number | null | undefined) => (codigo ? String(codigo).padStart(3, "0") : "—");

export type LinhaProduto = { materiaPrimaId: string; registroMapa?: string | null };
export type FichaInput = {
  razaoSocial: string;
  cnpj?: string | null;
  endereco?: string | null;
  numero?: string | null;
  cidadeUf?: string | null;
  cep?: string | null;
  email?: string | null;
  telefone?: string | null;
  produtos: LinhaProduto[];
  situacao: StatusQualificacao;
  observacoes?: string | null;
};
/** Assinatura pedida junto com o salvamento: quem assina e a senha dessa pessoa. */
export type PedidoAssinatura = { papel: PapelFicha; userId: string; senha: string };

const limpo = (v: string | null | undefined) => {
  const t = (v ?? "").trim();
  return t || null;
};

/** Assinaturas que valem: as da revisão atual da ficha. */
export function assinaturasVigentes<T extends Pick<FornecedorAssinatura, "papel" | "revisao">>(f: { revisao: number }, assinaturas: T[]) {
  const atuais = assinaturas.filter((a) => a.revisao === f.revisao);
  return { monitorado: atuais.find((a) => a.papel === "MONITORADO") ?? null, verificado: atuais.find((a) => a.papel === "VERIFICADO") ?? null };
}

/** Quem pode assinar cada papel nesta empresa: Monitorado por (qualquer usuário que lança controles) e Verificado por (RT). */
export async function assinantesDaEmpresa(tenantId: string) {
  const vinculos = await prisma.membership.findMany({
    where: { tenantId, ativo: true, user: { ativo: true }, perfil: { not: "AUDITOR" } },
    include: { user: { select: { id: true, nome: true } } },
    orderBy: { user: { nome: "asc" } },
  });
  const pessoas = vinculos.map((v) => ({ id: v.user.id, nome: v.user.nome, perfil: v.perfil }));
  return { monitores: pessoas, rts: pessoas.filter((p) => p.perfil === "RT") };
}

/** Confere a senha de quem vai assinar (pode ser outra pessoa digitando a própria senha no mesmo computador). */
export async function conferirAssinante(ctx: Ctx, pedido: PedidoAssinatura) {
  if (pedido.papel !== "MONITORADO" && pedido.papel !== "VERIFICADO") throw new ErroNegocio("Papel de assinatura inválido.");
  if (!pedido.userId) throw new ErroNegocio(`Escolha quem assina como ${ROTULO_PAPEL_FICHA[pedido.papel]}.`);
  if (!pedido.senha) throw new ErroNegocio(`Digite a senha de quem assina como ${ROTULO_PAPEL_FICHA[pedido.papel]}.`);
  const vinculo = await prisma.membership.findUnique({ where: { userId_tenantId: { userId: pedido.userId, tenantId: ctx.tenantId } }, include: { user: true } });
  if (!vinculo || !vinculo.ativo || !vinculo.user.ativo || vinculo.perfil === "AUDITOR") throw new ErroNegocio("Este usuário não assina fichas nesta empresa.");
  if (pedido.papel === "VERIFICADO" && vinculo.perfil !== "RT") throw new ErroNegocio("O Verificado por é sempre o Responsável Técnico.");
  const ok = await bcrypt.compare(pedido.senha, vinculo.user.senhaHash);
  if (!ok) {
    await prisma.auditLog.create({
      data: { tenantId: ctx.tenantId, userId: ctx.userId, userNome: ctx.nome, tabelaAfetada: "fornecedor_assinaturas", registroId: pedido.userId, acao: "ASSINATURA_RECUSADA", ip: ctx.ip },
    });
    throw new ErroNegocio(`Senha incorreta de ${vinculo.user.nome}. Assinatura não realizada.`);
  }
  return { papel: pedido.papel, userId: vinculo.user.id, nome: vinculo.user.nome, perfil: vinculo.perfil as Perfil, registroProfissional: vinculo.user.registroProfissional };
}

type Assinante = Awaited<ReturnType<typeof conferirAssinante>>;

async function gravarAssinatura(tx: Tx, ctx: Ctx, f: Fornecedor & { materiasPrimas: { materiaPrimaId: string; registroMapa: string | null }[] }, a: Assinante, agora: Date) {
  const ja = await tx.fornecedorAssinatura.findUnique({ where: { fornecedorId_papel_revisao: { fornecedorId: f.id, papel: a.papel, revisao: f.revisao } } });
  if (ja) throw new ErroNegocio(`Esta ficha já foi assinada como ${ROTULO_PAPEL_FICHA[a.papel]} por ${ja.nome}.`);
  const conteudo = {
    fornecedorId: f.id,
    tenantId: f.tenantId,
    codigo: f.codigo,
    revisao: f.revisao,
    ficha: {
      razaoSocial: f.razaoSocial,
      cnpj: f.cnpj,
      endereco: f.endereco,
      numero: f.numero,
      cidadeUf: f.cidadeUf,
      cep: f.cep,
      email: f.email,
      telefone: f.telefone,
      situacao: f.statusQualificacao,
      produtos: f.materiasPrimas.map((m) => ({ materiaPrimaId: m.materiaPrimaId, registroMapa: m.registroMapa })),
    },
    papel: a.papel,
    assinante: { id: a.userId, nome: a.nome, perfil: a.perfil, registroProfissional: a.registroProfissional },
    dataHora: agora.toISOString(),
  };
  const criada = await tx.fornecedorAssinatura.create({
    data: {
      fornecedorId: f.id,
      papel: a.papel,
      revisao: f.revisao,
      userId: a.userId,
      nome: a.nome,
      perfil: a.perfil,
      registroProfissional: a.registroProfissional,
      dataHora: agora,
      hash: hashAssinatura(conteudo),
      ip: ctx.ip,
      sessaoUserId: ctx.userId,
    },
  });
  await registrarAuditoria(tx, ctx, { tabela: "fornecedor", registroId: f.id, acao: "ASSINATURA", depois: criada });
  return criada;
}

function validarFicha(input: FichaInput) {
  const razaoSocial = limpo(input.razaoSocial);
  if (!razaoSocial) throw new ErroNegocio("Informe o nome da empresa.");
  const situacoes: StatusQualificacao[] = ["APROVADO", "EM_AVALIACAO", "REPROVADO"];
  if (!situacoes.includes(input.situacao)) throw new ErroNegocio("Escolha a situação cadastral.");
  const produtos = (input.produtos ?? [])
    .map((p) => ({ materiaPrimaId: (p.materiaPrimaId ?? "").trim(), registroMapa: limpo(p.registroMapa) }))
    .filter((p) => p.materiaPrimaId || p.registroMapa);
  if (produtos.some((p) => !p.materiaPrimaId)) throw new ErroNegocio("Escolha o produto em cada linha que tem nº de registro no MAPA.");
  if (produtos.length > MAX_LINHAS_PRODUTO) throw new ErroNegocio(`A ficha tem no máximo ${MAX_LINHAS_PRODUTO} linhas de produto.`);
  if (new Set(produtos.map((p) => p.materiaPrimaId)).size !== produtos.length) throw new ErroNegocio("O mesmo produto aparece em duas linhas.");
  const email = limpo(input.email);
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new ErroNegocio("E-mail inválido.");
  return {
    dados: {
      razaoSocial,
      cnpj: limpo(input.cnpj),
      endereco: limpo(input.endereco),
      numero: limpo(input.numero),
      cidadeUf: limpo(input.cidadeUf),
      cep: limpo(input.cep),
      email,
      telefone: limpo(input.telefone),
      statusQualificacao: input.situacao,
      observacoes: limpo(input.observacoes),
      registroMapa: [...new Set(produtos.map((p) => p.registroMapa).filter(Boolean))].join(", ") || null,
    },
    produtos,
  };
}

/**
 * Salva a ficha (nova ou alterada) e grava as assinaturas pedidas, tudo de uma vez: se uma senha estiver
 * errada, nada é salvo. O Monitor (ou quem lança controles) preenche a ficha; depois que o RT assinou, só o RT altera.
 * O Auditor não preenche nem assina.
 */
export async function salvarFicha(ctx: Ctx, id: string | null, input: FichaInput | null, pedidos: PedidoAssinatura[] = [], agora = new Date()) {
  if (!pode(ctx, "operacao:registrar")) throw new ErroNegocio("Seu perfil não preenche a ficha de fornecedor.");
  if (!input && !pedidos.length) throw new ErroNegocio("Digite a senha de quem assina.");
  if (new Set(pedidos.map((p) => p.papel)).size !== pedidos.length) throw new ErroNegocio("Assinatura repetida.");
  const validado = input ? validarFicha(input) : null;
  if (validado) {
    const mps = validado.produtos.map((p) => p.materiaPrimaId);
    const validas = await prisma.materiaPrima.count({ where: { tenantId: ctx.tenantId, id: { in: mps } } });
    if (validas !== mps.length) throw new ErroNegocio("Produto (matéria-prima) inválido.");
    if (validado.dados.cnpj) {
      const outro = await prisma.fornecedor.findFirst({ where: { tenantId: ctx.tenantId, cnpj: validado.dados.cnpj, NOT: id ? { id } : undefined } });
      if (outro) throw new ErroNegocio(`Já existe a ficha ${codigoFicha(outro.codigo)} (${outro.razaoSocial}) com este CNPJ/CPF.`);
    }
  }
  const assinantes: Assinante[] = [];
  for (const p of pedidos) assinantes.push(await conferirAssinante(ctx, p));

  return prisma.$transaction(async (tx) => {
    let f: Fornecedor;
    if (id) {
      const atual = await tx.fornecedor.findFirst({ where: { id, tenantId: ctx.tenantId }, include: { materiasPrimas: { orderBy: { ordem: "asc" } } } });
      if (!atual || atual.excluidoEm) throw new ErroNegocio("Fornecedor não encontrado.");
      f = atual;
      if (validado) {
        const antesProdutos = atual.materiasPrimas.map((m) => ({ materiaPrimaId: m.materiaPrimaId, registroMapa: m.registroMapa }));
        const campos = Object.keys(validado.dados) as (keyof typeof validado.dados)[];
        const mudou =
          campos.some((k) => (atual[k] ?? null) !== (validado.dados[k] ?? null)) || JSON.stringify(antesProdutos) !== JSON.stringify(validado.produtos);
        if (mudou) {
          const rtJaAssinou = await tx.fornecedorAssinatura.findUnique({ where: { fornecedorId_papel_revisao: { fornecedorId: id, papel: "VERIFICADO", revisao: atual.revisao } } });
          if (rtJaAssinou && !ehAdminRt(ctx)) throw new ErroNegocio("Ficha já verificada pelo RT: somente o RT pode alterar.");
          f = await tx.fornecedor.update({
            where: { id },
            data: {
              ...validado.dados,
              revisao: atual.revisao + 1,
              dataQualificacao: validado.dados.statusQualificacao !== atual.statusQualificacao ? agora : atual.dataQualificacao,
            },
          });
          await tx.fornecedorMateriaPrima.deleteMany({ where: { fornecedorId: id } });
          await tx.fornecedorMateriaPrima.createMany({ data: validado.produtos.map((p, i) => ({ fornecedorId: id, materiaPrimaId: p.materiaPrimaId, registroMapa: p.registroMapa, homologado: true, ordem: i })) });
          await registrarAuditoria(tx, ctx, { tabela: "fornecedor", registroId: id, acao: "UPDATE", antes: { ...atual, produtos: antesProdutos }, depois: { ...f, produtos: validado.produtos } });
        }
      }
    } else {
      f = await tx.fornecedor.create({
        data: {
          ...validado!.dados,
          tenantId: ctx.tenantId,
          dataQualificacao: validado!.dados.statusQualificacao === "EM_AVALIACAO" ? null : agora,
          materiasPrimas: { create: validado!.produtos.map((p, i) => ({ materiaPrimaId: p.materiaPrimaId, registroMapa: p.registroMapa, homologado: true, ordem: i })) },
        },
      });
      await registrarAuditoria(tx, ctx, { tabela: "fornecedor", registroId: f.id, acao: "CREATE", depois: { ...f, produtos: validado!.produtos } });
    }
    const completo = await tx.fornecedor.findUniqueOrThrow({ where: { id: f.id }, include: { materiasPrimas: { orderBy: { ordem: "asc" } } } });
    // o RT (verificador) só confere e assina depois que o Monitor assinou e salvou esta revisão da ficha
    if (assinantes.some((a) => a.papel === "VERIFICADO")) {
      const monitor = await tx.fornecedorAssinatura.findUnique({ where: { fornecedorId_papel_revisao: { fornecedorId: f.id, papel: "MONITORADO", revisao: completo.revisao } } });
      if (!monitor) throw new ErroNegocio("O Verificado por (RT) só assina depois que o Monitor assinar e salvar a ficha.");
    }
    for (const a of assinantes) await gravarAssinatura(tx, ctx, completo, a, agora);
    return completo;
  });
}

/** Exclusão manual da ficha (quando o fornecedor não é mais usado). Fica arquivada; o motivo vai para controle_exclusoes. */
export async function excluirFicha(ctx: Ctx, id: string, motivo: string, agora = new Date()) {
  const texto = (motivo ?? "").trim();
  if (texto.length < 10) throw new ErroNegocio("Escreva o motivo da exclusão (mínimo 10 caracteres).");
  return prisma.$transaction(async (tx) => {
    const f = await tx.fornecedor.findFirst({ where: { id, tenantId: ctx.tenantId }, include: { assinaturas: true } });
    if (!f) throw new ErroNegocio("Fornecedor não encontrado.");
    if (f.excluidoEm) throw new ErroNegocio("Este fornecedor já foi excluído.");
    const verificado = !!assinaturasVigentes(f, f.assinaturas).verificado;
    if (verificado ? !ehAdminRt(ctx) : !pode(ctx, "operacao:registrar")) {
      throw new ErroNegocio(verificado ? "Ficha já assinada pelo RT: somente o RT pode excluir." : "Seu perfil não pode excluir fornecedores.");
    }
    await tx.fornecedor.update({ where: { id }, data: { excluidoEm: agora, ativo: false } });
    const descricao = `Ficha de fornecedor ${codigoFicha(f.codigo)} (${f.razaoSocial})`;
    const conteudo = { tipo: "FORNECEDOR", registroId: id, descricao, motivo: texto, estavaAssinado: verificado, por: { id: ctx.userId, nome: ctx.nome, perfil: ctx.perfil }, dataHora: agora.toISOString() };
    const e = await tx.controleExclusao.create({
      data: {
        tenantId: ctx.tenantId,
        tipo: "FORNECEDOR",
        registroId: id,
        descricao,
        motivo: texto,
        estavaAssinado: verificado,
        userId: ctx.userId,
        nome: ctx.nome,
        perfil: ctx.perfil,
        dataHora: agora,
        hash: hashAssinatura(conteudo),
        ip: ctx.ip,
      },
    });
    await registrarAuditoria(tx, ctx, { tabela: "fornecedor", registroId: id, acao: "EXCLUSAO", depois: e });
    return e;
  });
}
