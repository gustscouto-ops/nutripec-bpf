/**
 * Motor de checklists (RQs). Os campos de cada RQ ficam em rq_modelos.campos (JSON),
 * o que já prepara o customizador de formulários da Fase 2.
 * Este módulo é puro (sem banco) e roda no cliente e no servidor.
 */

export type TipoCampo = "conformidade" | "numerico" | "texto";
export type TipoAnexoCampo = "CONTA_AGUA" | "LAUDO" | "COMPROVANTE";
export const TIPOS_ANEXO_CAMPO: TipoAnexoCampo[] = ["CONTA_AGUA", "LAUDO", "COMPROVANTE"];

export type CampoRq = {
  id: string;
  rotulo: string;
  tipo: TipoCampo;
  obrigatorio?: boolean;
  ajuda?: string;
  /** Critério de conformidade impresso no formulário (ex.: "Ausência"). Numéricos sem padrão mostram a faixa min–max. */
  padrao?: string;
  unidade?: string;
  min?: number;
  max?: number;
  /** Para numéricos: nome do limite que pode vir do cadastro da matéria-prima. */
  limiteDinamico?: "umidadeMaxPct" | "temperaturaMaxC";
  /** Numérico que pode ser respondido com N.A (ex.: umidade de produto que não precisa ser analisado). */
  aceitaNa?: boolean;
  /** Conformidade respondida só com SIM / NÃO (a ficha da fábrica não tem a coluna N.A). */
  semNa?: boolean;
  /** Coluna OBSERVAÇÃO na frente do item (ex.: avaliação da higienização dos equipamentos, RQ 2.1). */
  observacao?: boolean;
  /** Texto escolhido na lista de participantes (cadastro de colaboradores + monitores + nomes novos), um por linha.
   *  O RQ com este campo imprime a lista de presença e só é conferido depois de anexada a lista assinada (RQ 3.3). */
  participantes?: boolean;
  /** Item ligado a um documento anexado ao registro: conta de água (RQ 4.1 de água tratada), laudo da análise
   *  ou comprovante da higienização do reservatório. O RQ com este campo só é conferido pelo RT depois do anexo. */
  anexo?: TipoAnexoCampo;
};

export type Resposta = {
  valor?: string | number | null; // "C" | "NC" | "NA" para conformidade
  conforme?: boolean;
  descricaoNc?: string;
  acaoCorretiva?: string;
  /** Observação livre do item (campos com `observacao`). */
  observacao?: string;
};

export type Respostas = Record<string, Resposta>;

export type Limites = Partial<Record<NonNullable<CampoRq["limiteDinamico"]>, number | null>>;

export type ResultadoAvaliacao = {
  status: "CONFORME" | "NAO_CONFORME";
  erros: Record<string, string>;
  respostas: Respostas;
  naoConformidades: { campoId: string; rotulo: string; descricaoNc: string; acaoCorretiva: string }[];
};

export function faixaDoCampo(campo: CampoRq, limites: Limites = {}) {
  const maxDinamico = campo.limiteDinamico ? limites[campo.limiteDinamico] : undefined;
  return {
    min: campo.min,
    max: maxDinamico ?? campo.max,
  };
}

/** Texto do padrão/limite de um item, para o formulário impresso e o PDF do registro. */
export function padraoDoCampo(campo: CampoRq): string {
  if (campo.padrao) return campo.padrao;
  if (campo.tipo !== "numerico") return campo.tipo === "conformidade" ? "Conforme" : "";
  const u = campo.unidade ? ` ${campo.unidade}` : "";
  const n = (v: number) => v.toLocaleString("pt-BR");
  if (campo.limiteDinamico) return `Limite do cadastro da MP${campo.max !== undefined ? ` (padrão máx. ${n(campo.max)}${u})` : ""}`;
  if (campo.min !== undefined && campo.max !== undefined) return campo.min === campo.max ? `${n(campo.min)}${u}` : `${n(campo.min)} a ${n(campo.max)}${u}`;
  if (campo.min !== undefined) return `Mín. ${n(campo.min)}${u}`;
  if (campo.max !== undefined) return `Máx. ${n(campo.max)}${u}`;
  return campo.unidade ? `Anotar (${campo.unidade})` : "Anotar";
}

/** Indica se a resposta de um campo é não conforme (sem considerar descrição). */
export function respostaNaoConforme(campo: CampoRq, r: Resposta | undefined, limites: Limites = {}): boolean {
  if (!r || r.valor === undefined || r.valor === null || r.valor === "") return false;
  if (campo.tipo === "conformidade") return r.valor === "NC";
  if (campo.tipo === "numerico") {
    const v = Number(r.valor);
    if (Number.isNaN(v)) return false;
    const { min, max } = faixaDoCampo(campo, limites);
    return (min !== undefined && v < min) || (max !== undefined && max !== null && v > max);
  }
  return false;
}

const MIN_TEXTO_NC = 5;

/**
 * Valida o preenchimento. Uma não conformidade bloqueia o fechamento até que
 * a descrição do ocorrido e a ação corretiva imediata sejam informadas.
 */
export function avaliarRespostas(campos: CampoRq[], entrada: Respostas, limites: Limites = {}): ResultadoAvaliacao {
  const erros: Record<string, string> = {};
  const respostas: Respostas = {};
  const naoConformidades: ResultadoAvaliacao["naoConformidades"] = [];

  for (const campo of campos) {
    const r = entrada[campo.id] ?? {};
    const vazio = r.valor === undefined || r.valor === null || r.valor === "";
    if (vazio) {
      if (campo.obrigatorio !== false) erros[campo.id] = "Preenchimento obrigatório";
      continue;
    }
    if (campo.tipo === "conformidade" && !["C", "NC", "NA"].includes(String(r.valor))) {
      erros[campo.id] = "Resposta inválida";
      continue;
    }
    if (campo.tipo === "conformidade" && campo.semNa && r.valor === "NA") {
      erros[campo.id] = "Responda SIM ou NÃO";
      continue;
    }
    if (campo.tipo === "numerico" && campo.aceitaNa && String(r.valor).trim().toUpperCase().replace(/[./]/g, "") === "NA") {
      respostas[campo.id] = { valor: "NA", conforme: true };
      continue;
    }
    if (campo.tipo === "numerico" && Number.isNaN(Number(r.valor))) {
      erros[campo.id] = "Informe um número";
      continue;
    }
    const nc = respostaNaoConforme(campo, r, limites);
    const normal: Resposta = {
      valor: campo.tipo === "numerico" ? Number(r.valor) : String(r.valor).trim(),
      conforme: !nc,
    };
    if (campo.observacao && r.observacao?.trim()) normal.observacao = r.observacao.trim().slice(0, 300);
    if (nc) {
      const descricaoNc = (r.descricaoNc ?? "").trim();
      const acaoCorretiva = (r.acaoCorretiva ?? "").trim();
      if (descricaoNc.length < MIN_TEXTO_NC || acaoCorretiva.length < MIN_TEXTO_NC) {
        erros[campo.id] = "Não conformidade: descreva o ocorrido e a ação corretiva imediata";
        continue;
      }
      normal.descricaoNc = descricaoNc;
      normal.acaoCorretiva = acaoCorretiva;
      naoConformidades.push({ campoId: campo.id, rotulo: campo.rotulo, descricaoNc, acaoCorretiva });
    }
    respostas[campo.id] = normal;
  }

  return {
    status: naoConformidades.length ? "NAO_CONFORME" : "CONFORME",
    erros,
    respostas,
    naoConformidades,
  };
}
