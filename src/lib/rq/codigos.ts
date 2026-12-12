/** Códigos de RQ com tela própria (sem dependências de servidor, para uso também no menu). */
export const CODIGO_RQ_RECEBIMENTO = "RQ 1.2";
/** Cadastro de Fornecedores (ficha própria, fora dos modelos de RQ). */
export const CODIGO_RQ_FORNECEDORES = "RQ 1.1";
/** Qualificação e Avaliação dos Fornecedores (avaliação anual pelas faltas da Entrada de MP). */
export const CODIGO_RQ_AVALIACAO_FORNECEDOR = "RQ 1.3";
/** Armazenamento de Matérias-Primas e Embalagens. */
/** POP 03: Ficha de Controle de EPI e Uniformes (tela própria /epi, com o cadastro de colaboradores). */
export const CODIGO_RQ_EPI = "RQ 3.2";
/** POP 03: Registro de Treinamento (lista de presença impressa e anexada; guarda definitiva). */
export const CODIGO_RQ_TREINAMENTO = "RQ 3.3";
/** Análise laboratorial da água: o laudo é anexado ao registro. */
export const CODIGO_RQ_ANALISE_AGUA = "RQ 4.2";
/** Higienização do reservatório de água: o comprovante é anexado ao registro. */
export const CODIGO_RQ_RESERVATORIO = "RQ 4.3";

/** RQs com frequência travada: o customizador não deixa mudar. */
export const FREQUENCIA_FIXA: Record<string, { frequencia: "QUANDO_OCORRE" | "SEMESTRAL"; motivo: string }> = {
  [CODIGO_RQ_RECEBIMENTO]: { frequencia: "QUANDO_OCORRE", motivo: "O RQ 1.2 acontece a cada carga recebida: a frequência é sempre 'quando ocorre'." },
  [CODIGO_RQ_TREINAMENTO]: { frequencia: "SEMESTRAL", motivo: "O RQ 3.3 Registro de Treinamento é sempre semestral." },
};
export const CODIGO_RQ_ARMAZENAMENTO = "RQ 1.4";

/**
 * POP 01 numerado como RQ 1.1 a 1.4 (pedido da fábrica em 11/12/2026). A numeração provisória RQ 01 a RQ 04 só existiu
 * antes da publicação; a migration 20261212020000 passou os registros e o histórico para o código do modelo.
 * O mapa abaixo só cobre algum código provisório que ainda apareça.
 */
export const CODIGOS_ANTIGOS: Record<string, string> = { "RQ 01": "RQ 1.1", "RQ 02": "RQ 1.2", "RQ 03": "RQ 1.3", "RQ 04": "RQ 1.4" };

/** O código atual de um RQ (troca o antigo pelo novo). */
export const codigoAtual = (codigo: string) => CODIGOS_ANTIGOS[codigo] ?? codigo;

/** O código e os antigos equivalentes, para consultar o histórico inteiro de um RQ. */
export function codigosEquivalentes(codigo: string): string[] {
  const atual = codigoAtual(codigo);
  return [atual, ...Object.keys(CODIGOS_ANTIGOS).filter((k) => CODIGOS_ANTIGOS[k] === atual)];
}

/** Número do POP a que pertence um código de RQ ("RQ <pop>.<n>"). */
export function popDoCodigo(codigo: string): number | null {
  const m = /^RQ (\d+)\./.exec(codigoAtual(codigo));
  return m ? Number(m[1]) : null;
}

/** Prefixo sugerido para um RQ novo do POP. */
export const prefixoRqDoPop = (numeroPop: number) => `RQ ${numeroPop}.`;
