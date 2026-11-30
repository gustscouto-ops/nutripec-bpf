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
  | "funcionalidades:liberar";

/** Ações exclusivas do Administrador da fábrica (marca no vínculo), qualquer que seja o perfil. */
export const SO_ADMINISTRADOR: Permissao[] = ["usuarios:gerenciar", "funcionalidades:liberar"];

const MATRIZ: Record<Perfil, Permissao[]> = {
  CEO: ["cadastros:editar", "operacao:registrar", "empresa:configurar", "auditoria:ver", "nc:tratar", "dossie:gerar"],
  RT: [
    "cadastros:editar",
    "formula:aprovar",
    "lote:decidir",
    "operacao:registrar",
    "empresa:configurar",
    "auditoria:ver",
    "nc:tratar",
    "nc:encerrar",
    "formulario:customizar",
    "recall:registrar",
    "dossie:gerar",
    "rq:verificar",
  ],
  CONSULTOR: [
    "cadastros:editar",
    "formula:aprovar",
    "lote:decidir",
    "operacao:registrar",
    "empresa:configurar",
    "auditoria:ver",
    "nc:tratar",
    "nc:encerrar",
    "formulario:customizar",
    "recall:registrar",
    "dossie:gerar",
    "rq:verificar",
  ],
  OPERADOR: ["operacao:registrar"],
  AUDITOR: ["auditoria:ver", "dossie:gerar"],
};

export function pode(perfil: Perfil, permissao: Permissao, administrador = false): boolean {
  if (SO_ADMINISTRADOR.includes(permissao)) return administrador;
  return MATRIZ[perfil].includes(permissao);
}

export const ROTULO_PERFIL: Record<Perfil, string> = {
  CEO: "CEO / Proprietário",
  RT: "Responsável Técnico",
  CONSULTOR: "Consultor de BPF",
  OPERADOR: "Operador",
  AUDITOR: "Auditor Fiscal (leitura)",
};
