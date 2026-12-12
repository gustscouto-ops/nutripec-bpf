/**
 * Regras da Ordem do Dia (POP 05), sem dependências de servidor: usadas na tela (prévia) e no serviço (assinatura).
 * Matriz de sensibilidade: grupo 1 = mais sensível, produzido primeiro. Voltar de um grupo maior para um menor
 * exige limpeza prévia com fubá (flushing).
 */

export const FUBA_POR_LIMPEZA_PADRAO_KG = 300;

export type ItemPlanejado = {
  sequencia: number;
  produtoId: string;
  quantidadeKg: number;
  sacos: number;
  grupo: number | null;
  limpezaObrigatoria: boolean;
  limpezaPrevia: boolean;
  fubaKg: number;
  grupoFlushing: number | null;
};

/** Limpeza obrigatória quando a ração anterior é de grupo maior (menos sensível) que a próxima. */
export function exigeLimpeza(grupoAnterior: number | null | undefined, grupo: number | null | undefined) {
  return grupoAnterior != null && grupo != null && grupoAnterior > grupo;
}

/** Ordena pela matriz (grupo crescente, mantendo a ordem digitada dentro do grupo; sem grupo vai para o fim). */
export function ordenarPelaMatriz<T extends { grupo: number | null }>(itens: T[]): T[] {
  return itens
    .map((x, i) => ({ x, i }))
    .sort((a, b) => (a.x.grupo ?? 999) - (b.x.grupo ?? 999) || a.i - b.i)
    .map(({ x }) => x);
}

/** Calcula sacos, limpezas e fubá de cada item na sequência informada. */
export function planejar(
  itens: { produtoId: string; quantidadeKg: number; limpezaPrevia?: boolean; grupo: number | null; pesoSacariaKg: number }[],
  grupoAnterior: number | null,
  fubaPorLimpezaKg: number,
): ItemPlanejado[] {
  let anterior = grupoAnterior;
  return itens.map((it, i) => {
    const obrigatoria = exigeLimpeza(anterior, it.grupo);
    const limpeza = obrigatoria || !!it.limpezaPrevia;
    const r: ItemPlanejado = {
      sequencia: i + 1,
      produtoId: it.produtoId,
      quantidadeKg: it.quantidadeKg,
      sacos: Math.round((it.quantidadeKg / (it.pesoSacariaKg || 1)) * 100) / 100,
      grupo: it.grupo,
      limpezaObrigatoria: obrigatoria,
      limpezaPrevia: limpeza,
      fubaKg: limpeza ? fubaPorLimpezaKg : 0,
      grupoFlushing: limpeza ? anterior : null,
    };
    if (it.grupo != null) anterior = it.grupo;
    return r;
  });
}


/** Lote do flushing: código do tipo (ex.: FLBO) + nº da ordem (duas casas) + data de fabricação (DDMMAA). Ex.: FLBO-03-191126. */
export const codigoLoteFlushing = (codigoTipo: string, sequencia: number, DD: string, MM: string, AA: string) =>
  `${codigoTipo}-${String(sequencia).padStart(2, "0")}-${DD}${MM}${AA}`;
