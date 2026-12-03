/** Códigos de RQ com tela própria (sem dependências de servidor, para uso também no menu). */
export const CODIGO_RQ_RECEBIMENTO = "RQ 02";
/** Cadastro de Fornecedores (ficha própria, fora dos modelos de RQ). */
export const CODIGO_RQ_FORNECEDORES = "RQ 01";
/** Qualificação e Avaliação dos Fornecedores (avaliação anual pelas faltas da Entrada de MP). */
export const CODIGO_RQ_AVALIACAO_FORNECEDOR = "RQ 03";

/**
 * Códigos antigos do POP 01 (renumerados em 30/11/2026 a pedido da fábrica). Registros assinados guardam o código
 * com que foram assinados; as consultas e a numeração tratam o código antigo como o mesmo RQ.
 */
export const CODIGOS_ANTIGOS: Record<string, string> = { "RQ 1.1": "RQ 03", "RQ 1.2": "RQ 02", "RQ 1.3": "RQ 04" };

/** O código atual de um RQ (troca o antigo pelo novo). */
export const codigoAtual = (codigo: string) => CODIGOS_ANTIGOS[codigo] ?? codigo;

/** O código e os antigos equivalentes, para consultar o histórico inteiro de um RQ. */
export function codigosEquivalentes(codigo: string): string[] {
  const atual = codigoAtual(codigo);
  return [atual, ...Object.keys(CODIGOS_ANTIGOS).filter((k) => CODIGOS_ANTIGOS[k] === atual)];
}

/** POP 01 numera os RQs em sequência própria (RQ 01, RQ 02…); os demais POPs usam "RQ <pop>.<n>". */
export const RQ_SEQUENCIAL_POP01 = /^RQ \d{2}$/;

/** Número do POP a que pertence um código de RQ. */
export function popDoCodigo(codigo: string): number | null {
  const c = codigoAtual(codigo);
  if (RQ_SEQUENCIAL_POP01.test(c)) return 1;
  const m = /^RQ (\d+)\./.exec(c);
  return m ? Number(m[1]) : null;
}

/** Prefixo sugerido para um RQ novo do POP. */
export const prefixoRqDoPop = (numeroPop: number) => (numeroPop === 1 ? "RQ 0" : `RQ ${numeroPop}.`);
