import type { Perfil, Tenant } from "@prisma/client";
import { prisma } from "../db";
import { registrarAuditoria } from "../audit";
import { ErroNegocio } from "../erros";

/** Perfis com que quem cadastra a empresa pode entrar nela (sempre como Administrador). */
export const PERFIS_CADASTRANTE: Perfil[] = ["RT", "CONSULTOR", "CEO"];

export type NovaEmpresa = {
  razaoSocial: string;
  cnpj: string;
  nomeFantasia?: string | null;
  registroMapa?: string | null;
  endereco?: string | null;
  cidadeUf?: string | null;
  perfil?: Perfil;
};

/** CNPJ só com números, no formato 00.000.000/0000-00. */
export function formatarCnpj(cnpj: string): string {
  const d = cnpj.replace(/\D/g, "");
  if (d.length !== 14) throw new ErroNegocio("Informe o CNPJ com 14 números.");
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

/** Só quem já é Administrador de alguma fábrica cadastra uma nova (ex.: o RT que atende várias fábricas). */
export async function podeCadastrarEmpresa(userId: string): Promise<boolean> {
  const n = await prisma.membership.count({ where: { userId, ativo: true, administrador: true, user: { ativo: true } } });
  return n > 0;
}

/**
 * Cadastra uma nova fábrica, isolada das demais: nenhum usuário, cadastro ou controle de outra empresa
 * passa para ela. Quem cadastra entra como Administrador e depois libera os próprios usuários.
 */
export async function cadastrarEmpresa(quem: { userId: string; nome: string; ip: string | null }, dados: NovaEmpresa): Promise<Tenant> {
  if (!(await podeCadastrarEmpresa(quem.userId))) throw new ErroNegocio("Somente o Administrador/RT de uma fábrica pode cadastrar outra empresa.");
  const razaoSocial = dados.razaoSocial.trim();
  if (razaoSocial.length < 3) throw new ErroNegocio("Informe a razão social.");
  const cnpj = formatarCnpj(dados.cnpj);
  const perfil = dados.perfil ?? "RT";
  if (!PERFIS_CADASTRANTE.includes(perfil)) throw new ErroNegocio("Perfil inválido.");
  const limpo = (v?: string | null) => v?.trim() || null;

  return prisma.$transaction(async (tx) => {
    const repetida = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM tenants WHERE regexp_replace(cnpj, '\\D', '', 'g') = ${cnpj.replace(/\D/g, "")} LIMIT 1`;
    if (repetida.length) throw new ErroNegocio("Já existe uma empresa com este CNPJ. Peça ao Administrador dela para liberar o seu acesso.");
    const tenant = await tx.tenant.create({
      data: {
        razaoSocial,
        cnpj,
        nomeFantasia: limpo(dados.nomeFantasia),
        registroMapa: limpo(dados.registroMapa),
        endereco: limpo(dados.endereco),
        cidadeUf: limpo(dados.cidadeUf),
      },
    });
    const vinculo = await tx.membership.create({
      data: { userId: quem.userId, tenantId: tenant.id, perfil, administrador: true, receberAlertas: true },
    });
    const ctx = { tenantId: tenant.id, userId: quem.userId, nome: quem.nome, ip: quem.ip };
    await registrarAuditoria(tx, ctx, { tabela: "tenant", registroId: tenant.id, acao: "CREATE", depois: tenant });
    await registrarAuditoria(tx, ctx, { tabela: "membership", registroId: vinculo.id, acao: "CREATE", depois: vinculo });
    return tenant;
  });
}
