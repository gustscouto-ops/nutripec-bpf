/**
 * Catálogo de funcionalidades que o Administrador (RT) de cada fábrica liga ou desliga em /funcionalidades.
 * Funcionalidade nova entra aqui com `padrao: false`: chega desligada em todas as fábricas até o Administrador ativar.
 * As que já estavam em uso quando o controle foi criado ficam com `padrao: true`.
 */
export type Funcionalidade = {
  chave: string;
  nome: string;
  descricao: string;
  /** Telas e downloads que deixam de abrir quando a funcionalidade está desligada (prefixo do caminho). */
  rotas: string[];
  padrao: boolean;
  /** Mês em que entrou no sistema (AAAA-MM). */
  desde: string;
};

export const FUNCIONALIDADES: Funcionalidade[] = [
  {
    chave: "recall",
    nome: "Recall e simulados (POP 09)",
    descricao: "Recall em 1 clique a partir de um lote, recolhimento real e simulado semestral que registra o RQ 9.1.",
    rotas: ["/recall", "/api/recall"],
    padrao: true,
    desde: "2026-10",
  },
  {
    chave: "rotulo",
    nome: "Rótulo MAPA e etiquetas Zebra",
    descricao: "Rótulo gerado da fórmula aprovada e arquivo ZPL para impressora de etiquetas.",
    rotas: ["/api/rotulo"],
    padrao: true,
    desde: "2026-10",
  },
  {
    chave: "dossie",
    nome: "Preparar Auditoria MAPA",
    descricao: "Pacote ZIP com os PDFs dos RQs, NCs, recalls, planilhas e trilha de auditoria do período.",
    rotas: ["/dossie", "/api/dossie"],
    padrao: true,
    desde: "2026-10",
  },
  {
    chave: "manual-bpf",
    nome: "Manual de BPF em PDF",
    descricao: "Emissão anual do MB01 e POPs 01 a 09 no layout do modelo da consultoria.",
    rotas: ["/manual-bpf", "/api/manual-bpf"],
    padrao: true,
    desde: "2026-10",
  },
  {
    chave: "alertas",
    nome: "Alertas diários por e-mail e WhatsApp",
    descricao: "Resumo de RQs atrasados e NCs vencidas enviado todo dia às 7h para quem estiver marcado em Usuários.",
    rotas: [],
    padrao: true,
    desde: "2026-10",
  },
];

export const CHAVES = FUNCIONALIDADES.map((f) => f.chave);

export function buscarFuncionalidade(chave: string) {
  return FUNCIONALIDADES.find((f) => f.chave === chave);
}

/** Funcionalidade que controla o caminho, se houver. */
export function funcionalidadeDaRota(caminho: string) {
  return FUNCIONALIDADES.find((f) => f.rotas.some((r) => caminho === r || caminho.startsWith(`${r}/`)));
}

/** Estado efetivo: escolha do Administrador quando existir, senão o padrão do catálogo. */
export function estadoEfetivo(chave: string, escolhas: Map<string, boolean>): boolean {
  const f = buscarFuncionalidade(chave);
  if (!f) return true;
  return escolhas.get(chave) ?? f.padrao;
}
