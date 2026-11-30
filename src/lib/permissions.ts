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
  | "controles:ver";

/** Quem está agindo na empresa ativa: o perfil do vínculo e a marca de Administrador da fábrica. */
export type Quem = { perfil: Perfil; administrador?: boolean };

/** Ações exclusivas do Administrador da fábrica (marca no vínculo), qualquer que seja o perfil. */
export const SO_ADMINISTRADOR: Permissao[] = ["usuarios:gerenciar", "funcionalidades:liberar"];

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

const MATRIZ: Record<Perfil, Permissao[]> = {
  CEO: ["cadastros:editar", "operacao:registrar", "empresa:configurar"],
  RT: ["cadastros:editar", "operacao:registrar", "empresa:configurar", "formulario:customizar"],
  CONSULTOR: ["cadastros:editar", "operacao:registrar", "empresa:configurar", "formulario:customizar"],
  OPERADOR: ["operacao:registrar"],
  AUDITOR: [],
};

/** Administrador da fábrica ou RT do vínculo: vê, assina e confere os controles. */
export function ehAdminRt(quem: Quem): boolean {
  return !!quem.administrador || quem.perfil === "RT";
}

export function pode(quem: Quem, permissao: Permissao): boolean {
  if (SO_ADMINISTRADOR.includes(permissao)) return !!quem.administrador;
  if (SO_ADMIN_RT.includes(permissao)) return ehAdminRt(quem) || (quem.perfil === "AUDITOR" && LEITURA_AUDITOR.includes(permissao));
  return MATRIZ[quem.perfil].includes(permissao);
}

export const ROTULO_PERFIL: Record<Perfil, string> = {
  CEO: "CEO / Proprietário",
  RT: "Responsável Técnico",
  CONSULTOR: "Consultor de BPF",
  OPERADOR: "Operador",
  AUDITOR: "Auditor Fiscal (leitura)",
};
