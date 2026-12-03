import type { Perfil } from "@prisma/client";

export type Permissao =
  | "cadastros:editar"
  | "formula:aprovar"
  | "lote:decidir"
  | "operacao:registrar"
  | "usuarios:gerenciar"
  | "empresa:configurar"
  | "auditoria:ver"
  | "nc:tratar"
  | "nc:encerrar"
  | "formulario:customizar"
  | "recall:registrar"
  | "dossie:gerar"
  | "rq:verificar"
  | "funcionalidades:liberar"
  | "controles:ver"
  | "manual:ver";

/** Quem está agindo na empresa ativa: o perfil do vínculo e a marca de Administrador da fábrica. */
export type Quem = { perfil: Perfil; administrador?: boolean };

/**
 * Ações exclusivas do Administrador da fábrica (o RT administrador, marca no vínculo): abas Usuários,
 * Funcionalidades e Configurações.
 */
export const SO_ADMINISTRADOR: Permissao[] = ["usuarios:gerenciar", "funcionalidades:liberar", "empresa:configurar"];

/**
 * Ações do Administrador/RT da fábrica: ver os controles já lançados, assinar e conferir.
 * Os demais usuários só lançam os dados de cada controle.
 */
export const SO_ADMIN_RT: Permissao[] = [
  "controles:ver",
  "auditoria:ver",
  "dossie:gerar",
  "rq:verificar",
  "formula:aprovar",
  "lote:decidir",
  "nc:tratar",
  "nc:encerrar",
  "recall:registrar",
];

/** O Auditor Fiscal, cadastrado pelo Administrador, só lê os controles (não assina nem confere). */
const LEITURA_AUDITOR: Permissao[] = ["controles:ver", "auditoria:ver", "dossie:gerar"];

/**
 * Perfis que podem ser dados a um usuário: Proprietário / Responsável Legal, RT, Monitor e Auditor Fiscal.
 * Operador e Consultor de BPF foram eliminados em 01/12/2026 (os acessos existentes viraram Monitor); continuam no
 * banco só porque registros já assinados guardam o perfil de quem assinou.
 */
export const PERFIS_ATIVOS: Perfil[] = ["CEO", "RT", "MONITOR", "AUDITOR"];

const MATRIZ: Record<Perfil, Permissao[]> = {
  CEO: ["cadastros:editar", "operacao:registrar", "manual:ver"],
  RT: ["cadastros:editar", "operacao:registrar", "formulario:customizar", "manual:ver"],
  CONSULTOR: ["cadastros:editar", "operacao:registrar", "formulario:customizar", "manual:ver"],
  OPERADOR: ["operacao:registrar"],
  // Monitor: preenche e assina os controles; o RT (verificador) confere
  MONITOR: ["operacao:registrar"],
  AUDITOR: ["manual:ver"],
};

/** Administrador da fábrica ou RT do vínculo: vê, assina e confere os controles. */
export function ehAdminRt(quem: Quem): boolean {
  return !!quem.administrador || quem.perfil === "RT";
}

export function pode(quem: Quem, permissao: Permissao): boolean {
  if (SO_ADMINISTRADOR.includes(permissao)) return !!quem.administrador;
  if (permissao === "manual:ver" && quem.administrador) return true;
  if (SO_ADMIN_RT.includes(permissao)) return ehAdminRt(quem) || (quem.perfil === "AUDITOR" && LEITURA_AUDITOR.includes(permissao));
  return MATRIZ[quem.perfil].includes(permissao);
}

export const ROTULO_PERFIL: Record<Perfil, string> = {
  CEO: "Proprietário / Responsável Legal",
  RT: "Responsável Técnico",
  CONSULTOR: "Consultor de BPF (perfil antigo)",
  OPERADOR: "Operador (perfil antigo)",
  MONITOR: "Monitor (preenche e assina os controles)",
  AUDITOR: "Auditor Fiscal (leitura)",
};
