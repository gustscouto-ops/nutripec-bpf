/**
 * Regras puras do RQ 1.3 (sem banco), usadas no servidor e na tela.
 */

export type Ocorrencia = { lote: string; data: string; produto: string; rq: string };
export type ItemAvaliacao = { id: string; rotulo: string; faltas: number; ocorrencias: Ocorrencia[] };
export const LIMITE_FALTAS = 3;

/** Critérios do modelo da fábrica ("Avaliação de Fornecedores Anualmente") e os itens do RQ 1.2 que alimentam cada um. */
export const CRITERIOS = [
  { id: "laudo", rotulo: "Envio do Laudo de Análise", itens: ["laudo"] },
  { id: "qualidade", rotulo: "Qualidade da matéria prima", itens: ["cor", "uniformidade", "sem_sujidades", "sem_pragas", "validade"] },
  { id: "conservacao", rotulo: "Condições de Conservação", itens: ["transporte_protegido", "espaco"] },
  { id: "pontualidade", rotulo: "Pontualidade", itens: [] as string[] },
  { id: "veiculo", rotulo: "Condições do Veículo de entrega", itens: ["veiculo_higiene"] },
  { id: "umidade", rotulo: "Umidade da matéria prima", itens: ["umidade_padrao"] },
] as const;
export type IdCriterio = (typeof CRITERIOS)[number]["id"];
export type Nota = "OTIMO" | "BOM" | "REGULAR";
export const ROTULO_NOTA: Record<Nota, string> = { OTIMO: "Ótimo", BOM: "Bom", REGULAR: "Regular" };
export type RegistroMapa = "SIM" | "NAO" | "NA";
export const ROTULO_REGISTRO_MAPA: Record<RegistroMapa, string> = { SIM: "Sim", NAO: "Não", NA: "N/A" };

/** Sugestão das notas pelas faltas do ano: sem falta = Ótimo, 1 falta = Bom, 2 ou mais = Regular. O Monitor pode mudar. */
export function sugerirCriterios(resumo: { itens: ItemAvaliacao[] }): Record<IdCriterio, Nota> {
  const faltas = new Map(resumo.itens.map((i) => [i.id, i.faltas]));
  return Object.fromEntries(
    CRITERIOS.map((c) => {
      const n = c.itens.reduce((s, id) => s + (faltas.get(id) ?? 0), 0);
      return [c.id, n === 0 ? "OTIMO" : n === 1 ? "BOM" : "REGULAR"];
    }),
  ) as Record<IdCriterio, Nota>;
}

/** Penalidades do ano (uma linha por falta), na ordem das datas, para o quadro do modelo. */
export function penalidades(itens: ItemAvaliacao[]) {
  return itens
    .flatMap((i) => i.ocorrencias.map((o) => ({ nome: `${i.rotulo.replace(/\?$/, "")}: NÃO (lote ${o.lote}, ${o.produto})`, data: o.data })))
    .sort((a, b) => a.data.split("/").reverse().join("").localeCompare(b.data.split("/").reverse().join("")));
}
