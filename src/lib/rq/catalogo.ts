import type { CampoRq } from "./campos";
import type { Frequencia } from "@prisma/client";

/**
 * Os 9 POPs obrigatórios (IN MAPA 04/2007, item 7.1), na ordem dos manuais de BPF do setor, e suas RQs padrão.
 * Cada item cita entre parênteses o requisito do Anexo I da IN que ele comprova; as orientações são impressas
 * no formulário em branco e no PDF do registro.
 */

const C = (id: string, rotulo: string, extra: Partial<CampoRq> = {}): CampoRq => ({ id, rotulo, tipo: "conformidade", ...extra });
/** Item SIM / NÃO (sem N.A), como nas fichas da fábrica que só têm essas duas colunas. */
const S = (id: string, rotulo: string): CampoRq => ({ id, rotulo, tipo: "conformidade", semNa: true });
/** Item SIM / NÃO com a coluna OBSERVAÇÃO (avaliação da higienização, RQ 2.1). */
const O = (id: string, rotulo: string): CampoRq => ({ id, rotulo, tipo: "conformidade", semNa: true, observacao: true });
const T = (id: string, rotulo: string, extra: Partial<CampoRq> = {}): CampoRq => ({ id, rotulo, tipo: "texto", ...extra });

/**
 * POP 04 de fábrica que usa só água já tratada (concessionária): o RQ 4.1 vira a avaliação mensal da água e das
 * ocorrências no abastecimento, com a foto da conta de água anexada (modelo enviado pelo Gustavo em 12/12/2026).
 */
export const RQ41_AGUA_TRATADA = {
  titulo: "Avaliação da Água e Ocorrências no Abastecimento",
  frequencia: "MENSAL" as const,
  orientacoes:
    "Água já tratada fornecida pela concessionária. Uma vez por mês: avaliar o aspecto da água (cor, turbidez, cheiro e partículas), as tubulações e arquivar a conta de água (anexar a foto ou o PDF). Água com aspecto anormal ou falta de água: suspender o uso no processo, comunicar a concessionária (anotar data/hora e nº do protocolo) e registrar a ocorrência (IN 04/2007, 7.8).",
  campos: [
    O("aspecto", "Aspecto da água normal (cor, turbidez, cheiro, partículas)?"),
    O("tubulacoes", "Tubulações sem vazamento?"),
    { ...O("conta_arquivada", "Conta de água arquivada? (anexar a foto da conta)"), anexo: "CONTA_AGUA" },
    T("ocorrencias", "Ocorrências no abastecimento (água com aspecto anormal ou falta de água): data/hora, ocorrência, comunicado à concessionária (data/hora e nº do protocolo), ação tomada e normalizado em", {
      obrigatorio: false,
      ajuda: "Deixe em branco se não houve ocorrência no mês.",
    }),
  ] as CampoRq[],
};

/** Registro 02 — Controle de Entrada de Matéria-Prima: os 11 itens da ficha da fábrica (SIM / NÃO / N.A) e a umidade. */
export const CAMPOS_RQ_1_2: CampoRq[] = [
  C("veiculo_higiene", "Veículo transportador dentro dos padrões de higiene e conservação?"),
  C("transporte_protegido", "Matéria-prima transportada de forma segura e protegida?"),
  C("cor", "Cor da matéria-prima dentro dos padrões?"),
  C("umidade_padrao", "Umidade da matéria-prima dentro dos padrões?"),
  C("uniformidade", "Uniformidade da matéria-prima?"),
  C("sem_sujidades", "Ausência de sujidades e impurezas?"),
  C("sem_pragas", "Ausência de pragas?"),
  C("validade", "Mercadoria dentro do prazo de validade?"),
  C("laudo", "Mercadoria acompanhada de laudo de análise?"),
  C("espaco", "Espaço disponível para o acondicionamento da matéria-prima?"),
  C("registro_mapa", "Estabelecimento registrado no Mapa?"),
  {
    id: "umidade",
    rotulo: "Umidade",
    tipo: "numerico",
    unidade: "%",
    min: 0,
    max: 14,
    limiteDinamico: "umidadeMaxPct",
    obrigatorio: false,
    aceitaNa: true,
    ajuda: "Limite padrão 14% (ou o definido no cadastro da matéria-prima). N.A para produto que não precisa analisar umidade.",
  },
];

export type RqCatalogo = {
  codigoRq: string;
  titulo: string;
  frequencia: Frequencia;
  campos: CampoRq[];
  orientacoes?: string;
};

export type PopCatalogo = {
  numeroPop: number;
  titulo: string;
  descricao: string;
  rqs: RqCatalogo[];
};

export const CATALOGO_POPS: PopCatalogo[] = [
  {
    numeroPop: 1,
    titulo: "Qualificação de Fornecedores e Controle de Matérias-Primas e Embalagens",
    descricao:
      "Critérios de homologação de fornecedores, inspeção no recebimento, especificações de ingredientes e controle de materiais de embalagem primária e secundária.",
    rqs: [
      {
        codigoRq: "RQ 1.3",
        titulo: "Qualificação e Avaliação dos Fornecedores",
        frequencia: "PERIODICA",
        orientacoes:
          "Qualificar o fornecedor antes da primeira compra e reavaliar no mínimo uma vez ao ano. Fornecedor reprovado não entrega; material não aprovado vai para o local identificado de não aprovados (IN 04/2007, 6.1 e 7.5).",
        campos: [
          T("fornecedor", "Fornecedor avaliado e produtos fornecidos"),
          C("registro_mapa", "Estabelecimento fornecedor com registro vigente no MAPA (6.1.1)"),
          C("produto_registrado", "Produtos fornecidos registrados no MAPA ou dispensados de registro (6.1.1)"),
          C("bpf_implantado", "Programa de BPF implantado e documentado"),
          C("laudos", "Fornece laudos de análise por lote (6.1.3)"),
          C("especificacao", "Especificação técnica acordada (padrão de identidade e qualidade) (6.1.2)"),
          C("embalagem_primeiro_uso", "Embalagens de primeiro uso, íntegras e rotuladas (6.5.2)"),
          C("transporte", "Transporte em veículos limpos e adequados ao produto (6.8.3)"),
          C("historico", "Histórico de entregas sem não conformidades graves"),
          T("parecer", "Parecer: aprovado, aprovado com restrição ou reprovado", { padrao: "Aprovado" }),
        ],
      },
      {
        codigoRq: "RQ 1.2",
        titulo: "Controle de Entrada de Matéria-Prima",
        frequencia: "QUANDO_OCORRE",
        orientacoes:
          "Inspecionar toda carga antes da descarga. Carga não conforme fica em quarentena, identificada, no local de não aprovados, até a decisão do RT (IN 04/2007, 6.1.2, 6.8.3 e 7.5).",
        campos: CAMPOS_RQ_1_2,
      },
      {
        codigoRq: "RQ 1.4",
        titulo: "Armazenamento de Matérias-Primas e Embalagens",
        frequencia: "QUINZENAL",
        orientacoes:
          "Verificar a cada 15 dias os silos, os depósitos de matéria-prima ensacada e de embalagens (IN 04/2007, 4.3.3, 4.4.1, 6.2.5, 6.5 e 6.8).",
        campos: [
          T("local", "Local"),
          S("silos_higiene", "Os silos de estocagem da matéria-prima a granel estão em boas condições de higiene e conservação?"),
          S("silos_identificados", "Os silos de estocagem da matéria-prima a granel estão devidamente identificados, sendo exclusiva a estocagem por variedade?"),
          S("ensacada_arejado", "A matéria-prima ensacada está acondicionada em local arejado e protegido contra contaminações?"),
          S("ensacada_separada", "A matéria-prima ensacada está acondicionada separadamente quanto à sua variedade e seu local identificado?"),
          S("ensacada_organizada", "A matéria-prima ensacada está acondicionada de maneira organizada, afastada do piso e paredes?"),
          S("deposito_mp_higiene", "O depósito de matéria-prima ensacada apresenta condições higiênico-sanitárias satisfatórias?"),
          S("deposito_exclusivo", "Os depósitos de matéria-prima estão sendo utilizados exclusivamente para seu fim, não havendo estocagem de outros produtos ou materiais?"),
          S("pvps", "Os produtos armazenados têm sua liberação preferencial quanto ao PVPS (Primeiro que Vence, Primeiro que Sai)?"),
          S("embalagens_local", "As embalagens estão acondicionadas em local identificado, arejado e protegido contra contaminações?"),
          S("embalagens_organizadas", "As embalagens estão acondicionadas de maneira organizada, afastadas do piso e paredes?"),
          S("deposito_embalagens_higiene", "O depósito de embalagens apresenta condições higiênico-sanitárias satisfatórias?"),
        ],
      },
    ],
  },
  {
    numeroPop: 2,
    titulo: "Limpeza e Higienização de Instalações, Equipamentos e Utensílios",
    descricao:
      "Frequência, métodos, produtos químicos autorizados, diluições e responsáveis pela limpeza das áreas internas, externas, máquinas e ferramentas de produção.",
    rqs: [
      {
        codigoRq: "RQ 2.1",
        titulo: "Registro de Avaliação da Higienização dos Equipamentos, Instalações e Utensílios",
        frequencia: "MENSAL",
        orientacoes:
          "Avaliar se a limpeza de cada equipamento, instalação e utensílio está favorável (SIM) ou não (NÃO), seguindo a IT de limpeza do POP 02. Os itens são mantidos pelo RT no próprio aplicativo (IN 04/2007, 4.5 e 7.6).",
        campos: [
          O("eq01", "Moinho"),
          O("eq02", "Misturador Horizontal"),
          O("eq03", "Elevador de Canecos para o silo de espera do moinho"),
          O("eq04", "Moega (Mataburro)"),
          O("eq05", "Elevador 1 área externa"),
          O("eq06", "Elevador 2 área de Produção"),
          O("eq07", "Elevador 3 área de Produção"),
          O("eq08", "Elevador 4 área externa"),
          O("eq09", "Canecos do Elevador"),
          O("eq10", "Máquina de Costura 1 e 2"),
          O("eq11", "Silo de alvenaria para milho 1, 2 e 3 (Área Externa)"),
          O("eq12", "Silo metálico (Área Externa)"),
          O("eq13", "Silo metálico Sorgo moído (Interno)"),
          O("eq14", "Elevador Silo Sorgo"),
          O("eq15", "Sala de Quadro de Energia"),
          O("eq16", "Almoxarifado"),
          O("eq17", "Balança 1, 2, 3, 4"),
          O("eq18", "Balança Automática (SANGATI BERGA)"),
          O("eq19", "Triturador de Ureia"),
          O("eq20", "Ensacadeira semiautomática 1 e 2"),
          O("eq21", "Máquina de costura semiautomática acoplada à esteira 1 e 2"),
          O("eq22", "Caçamba Balança de Pesagem"),
          O("eq23", "Área de Produção"),
          O("eq24", "Área de matéria-prima ensacada"),
          O("eq25", "Depósito de produto acabado"),
          O("eq26", "Sala de amostra"),
          O("eq27", "Medidor de Umidade"),
          O("eq28", "Conchas manipulação de Rações"),
          O("eq29", "Conchas manipulação de Ingredientes 1, 2, 3, 4"),
          O("eq30", "Sala de materiais de limpeza e utensílios"),
          O("eq31", "Expedição"),
          O("eq32", "Pátio Externo"),
          O("eq33", "Depósito de Embalagens Novas"),
          O("eq34", "Depósito de Embalagens Usadas"),
          O("eq35", "Depósito de Embalagens Devolvidas"),
          O("eq36", "Lixeiras da Produção"),
          O("eq37", "Lixeiras da área externa"),
          O("eq38", "Exaustores Teto da Fábrica 1, 2, 3"),
          O("eq39", "Paletes"),
          O("eq40", "Pás para manipulação das produções 1, 2"),
          O("eq41", "Esteiras 1, 2, 3, 4"),
          O("eq42", "Sariadores 1, 2"),
          O("eq43", "Banheiros"),
          O("eq44", "Teto, Piso e Paredes do Banheiro"),
          O("eq45", "Vestiários"),
          O("eq46", "Teto, Piso e Paredes do Vestiário"),
          O("eq47", "Refeitório"),
          O("eq48", "Teto, Piso e Paredes"),
          O("eq49", "Limpeza interna dos equipamentos quando houver troca de fabricação para espécies sensíveis a certos aditivos utilizados"),
          O("eq50", "Limpeza do caminhão: Placa PWD 5680, Mod.: VW 15-190, Cap.: 9.500 kg"),
          O("eq51", "Limpeza do caminhão: Placa MRH 1F86, Mod.: IVECO TECTOR 170E22, Cap.: 9.500 kg"),
          O("eq52", "Limpeza do caminhão: Placa NYO 8618, Mod.: VW 24250, Cap.: 24.000 kg"),
          O("eq53", "Limpeza do caminhão: Placa QNR 7187, Mod.: VW 17-190, Cap.: 9.500 kg"),
          O("eq54", "Limpeza do caminhão: Placa GOR 1586, Mod.: MERCEDES 708, Cap.: 4.000 kg"),
          O("eq55", "Limpeza do caminhão: Placa MQJ 1499, Mod.: MERCEDES 2013, Cap.: 12.000 kg"),
          O("eq56", "Limpeza do caminhão: Placa CDL 6A70, Mod.: MERCEDES 914, Cap.: 5.000 kg"),
          O("eq57", "Limpeza do caminhão: Placa TXP 9E27, Mod.: VW/17.210 CRM 4x2, Cap.: 10.610 kg"),
        ],
      },
      {
        codigoRq: "RQ 2.2",
        titulo: "Higienização Terminal/Profunda",
        frequencia: "MENSAL",
        orientacoes:
          "Higienização completa das instalações conforme o POP 02, com desmonte dos equipamentos quando aplicável. Anotar produto e concentração usados (IN 04/2007, 4.3, 4.5.4 e 7.6).",
        campos: [
          C("silos", "Silos e roscas higienizados"),
          C("telhado", "Teto e estruturas aéreas limpos, sem mofo ou condensação (4.3.10)"),
          C("paredes", "Paredes, divisórias e pisos limpos e sem frestas (4.3.8 e 4.3.9)"),
          C("luminarias", "Luminárias protegidas e limpas (4.3.21)"),
          C("janelas_telas", "Janelas, telas e aberturas limpas e íntegras (4.3.11)"),
          C("vestiarios", "Vestiários e banheiros limpos e lavatórios abastecidos (4.3.15)"),
          C("area_externa", "Pátios e vias de acesso livres de entulho e lixo (4.3.25)"),
          T("produto_usado", "Produto(s), concentração e tempo de ação utilizados (7.6)"),
        ],
      },
    ],
  },
  {
    numeroPop: 3,
    titulo: "Higiene e Saúde do Pessoal",
    descricao:
      "Padrões de higiene pessoal, uso correto de uniformes e EPIs, controle de saúde dos colaboradores e regras de conduta na área fabril.",
    rqs: [
      {
        codigoRq: "RQ 3.1",
        titulo: "Registro das Condições de Higiene dos Colaboradores",
        frequencia: "DIARIA",
        orientacoes:
          "Controle das Condições de Higiene e Conduta Pessoal. Verificar os colaboradores no início das atividades e marcar SIM (conforme) ou NÃO (não conforme). Em cada NÃO, informar o funcionário fora do padrão, o item não atendido e a medida corretiva (IN 04/2007, 5.2 a 5.6 e 7.7).",
        campos: [
          O("h01", "Boas condições de higiene pessoal?"),
          O("h02", "Unhas aparadas e limpas e barba aparada?"),
          O("h03", "Está sendo feita a entrega dos EPIs com assinatura dos funcionários?"),
          O("h04", "Anualmente são feitos os exames periódicos e os mesmos se encontram arquivados na empresa?"),
          O("h05", "Ausência de adornos?"),
          O("h06", "Não se alimentam, mascam chicletes, palitos etc. ou fumam nas áreas internas do galpão?"),
          O("h07", "Cumprem as recomendações de lavar e sanificar as mãos e antebraços ao realizarem o uso dos sanitários?"),
          O("h08", "Os uniformes são trocados diariamente e se encontram limpos, completos e em bom estado de conservação?"),
          O("h09", "Está sendo realizado o exame médico anual das condições de saúde dos colaboradores?"),
          O("h10", "Há sabonete líquido em quantidade suficiente nos locais de acesso para lavar as mãos?"),
          O("h11", "Há papel toalha e papel higiênico em quantidade suficiente?"),
        ],
      },
      {
        codigoRq: "RQ 3.2",
        titulo: "Ficha de Controle de EPI e Uniformes",
        frequencia: "QUANDO_OCORRE",
        orientacoes:
          "Registrar cada entrega de EPI (com o CA) e de uniforme ao colaborador, imprimir a ficha para a assinatura do colaborador e arquivar anexando a ficha assinada (NR 6 e IN 04/2007, 5.2 e 5.5).",
        campos: [
          T("motivo", "Motivo"),
          { id: "quantidade", rotulo: "Quantidade", tipo: "numerico", min: 1 },
          T("tipo", "Tipo (EPI ou uniforme)"),
          T("equipamento", "Tipo de equipamento / uniforme"),
          T("ca", "CA (Certificado de Aprovação do EPI)"),
        ],
      },
      {
        codigoRq: "RQ 3.3",
        titulo: "Registro de Treinamento",
        frequencia: "SEMESTRAL",
        orientacoes:
          "Integração de novos funcionários e treinamento contínuo em BPF, higiene e nos POPs, inclusive de monitores e verificadores, com cronograma, carga horária, instrutor qualificado e avaliação de eficácia (IN 04/2007, 5.1, 6.4.1, 6.4.2 e 7.3).",
        campos: [
          T("tema", "Tema e conteúdo programático"),
          { id: "carga_horaria", rotulo: "Carga horária", tipo: "numerico", unidade: "h", min: 0.5 },
          T("instrutor", "Instrutor e qualificação"),
          T("participantes", "Participantes", { participantes: true }),
          O("lista_presenca", "Lista de presença assinada e arquivada"),
          O("avaliacao_eficacia", "Avaliação de eficácia realizada (prova ou observação prática)"),
        ],
      },
    ],
  },
  {
    numeroPop: 4,
    titulo: "Potabilidade da Água e Higienização de Reservatórios",
    descricao:
      "Controle da qualidade físico-química e microbiológica da água utilizada na fábrica e rotina de limpeza e desinfecção de caixas d'água e cisternas.",
    rqs: [
      {
        codigoRq: "RQ 4.1",
        titulo: "Monitoramento Semanal da Água (Cloro e pH)",
        frequencia: "SEMANAL",
        orientacoes:
          "Padrão de potabilidade da Portaria GM/MS nº 888/2021: cloro residual livre de 0,2 a 5,0 mg/L (valor máximo permitido; recomendado até 2,0 mg/L) e pH de 6,0 a 9,0. Fora do padrão: suspender o uso da água no processo e corrigir a cloração (IN 04/2007, 6.3.1 e 7.8).",
        campos: [
          { id: "cloro", rotulo: "Cloro residual livre", tipo: "numerico", unidade: "mg/L", min: 0.2, max: 5 },
          { id: "ph", rotulo: "pH", tipo: "numerico", min: 6, max: 9 },
          O("aspecto", "Água sem cor, odor ou turbidez aparente"),
          T("ponto_coleta", "Ponto de coleta"),
        ],
      },
      {
        codigoRq: "RQ 4.2",
        titulo: "Análise Laboratorial da Água",
        frequencia: "ANUAL",
        orientacoes:
          "Coletar nos pontos definidos no POP 04 e enviar a laboratório, no mínimo uma vez por ano. Padrão microbiológico: coliformes totais e Escherichia coli ausentes em 100 mL (Portaria GM/MS nº 888/2021; IN 04/2007, 7.8). Anexar o laudo da análise (PDF ou foto) ao registro.",
        campos: [
          O("coliformes", "Coliformes totais (ausência em 100 mL)"),
          O("ecoli", "Escherichia coli (ausência em 100 mL)"),
          O("fisico_quimico", "Físico-químico dentro do padrão (cor, turbidez, pH)"),
          { ...O("laudo_potavel", "Laudo conclui que a água é potável"), anexo: "LAUDO" },
          T("laboratorio", "Laboratório e número do laudo"),
        ],
      },
      {
        codigoRq: "RQ 4.3",
        titulo: "Higienização do Reservatório de Água",
        frequencia: "SEMESTRAL",
        orientacoes:
          "Limpar e desinfetar caixas d'água e cisternas no mínimo a cada 6 meses e após qualquer suspeita de contaminação; coletar amostra para análise depois da higienização (IN 04/2007, 7.8). Anexar o comprovante da higienização (certificado da empresa, laudo ou foto) ao registro.",
        campos: [
          O("esvaziado", "Reservatório esvaziado e paredes escovadas sem produtos abrasivos"),
          O("desinfeccao", "Desinfecção com solução clorada na concentração e no tempo da IT"),
          T("produto", "Produto, concentração e tempo de contato"),
          O("tampa", "Reservatório tampado, vedado e sem rachaduras"),
          T("executado_por", "Executado por (colaborador ou empresa)", { anexo: "COMPROVANTE" }),
        ],
      },
    ],
  },
  {
    numeroPop: 5,
    titulo: "Prevenção de Contaminação Cruzada",
    descricao:
      "Medidas operacionais para evitar o contato indesejado entre matérias-primas, produtos com medicamentos e rações comuns, abrangendo o fluxo de produção e a limpeza de linhas.",
    rqs: [
      {
        codigoRq: "RQ 5.1",
        titulo: "Montagem da Ordem de Produção do Dia",
        frequencia: "QUANDO_OCORRE",
        orientacoes:
          "Seguir a sequência fixa de fabricação definida no POP 05, considerando ingredientes de origem animal, aditivos, produtos veterinários e a sensibilidade das espécies. É proibido usar proteína de origem animal em produtos para ruminantes (IN 04/2007, 6.2.2).",
        campos: [
          T("produtos_dia", "Produtos e lotes na ordem fabricada"),
          C("sequencia_respeitada", "Sequência de produção respeitada (6.2.2)"),
          C("medicamento_final", "Produtos com medicamento ao final da sequência, seguidos de limpeza/flush (6.2.2)"),
          C("especie_sensivel", "Sensibilidade das espécies respeitada (ex.: ruminantes sem ingrediente de origem animal)"),
        ],
      },
      {
        codigoRq: "RQ 5.2",
        titulo: "Procedimento de Flush / Linha Limpa",
        frequencia: "QUANDO_OCORRE",
        orientacoes:
          "Limpeza de linha entre produtos conforme a sequência do POP 05. O material de flush é identificado e armazenado em local próprio até a destinação (IN 04/2007, 6.2.3).",
        campos: [
          T("produto_anterior", "Produto anterior e produto seguinte"),
          { id: "flush_kg", rotulo: "Quantidade de material de flush", tipo: "numerico", unidade: "kg", min: 0 },
          C("flush_identificado", "Flush identificado e armazenado em local próprio (6.2.3)"),
          C("flush_destinado", "Flush destinado conforme o POP (reprocesso no mesmo produto ou descarte)"),
        ],
      },
      {
        codigoRq: "RQ 5.3",
        titulo: "Verificação da Eficácia da Limpeza de Linha",
        frequencia: "SEMESTRAL",
        orientacoes:
          "Os procedimentos de limpeza entre produtos devem ser validados e verificados periodicamente. Resultado insatisfatório: rever a sequência ou usar linhas separadas (IN 04/2007, 6.2.3 e 6.2.4).",
        campos: [
          T("metodo", "Método usado (traçador, análise da primeira saída etc.)"),
          { id: "arraste", rotulo: "Arraste (carry-over) encontrado", tipo: "numerico", unidade: "%", min: 0 },
          C("eficaz", "Resultado dentro do limite definido pelo RT"),
        ],
      },
    ],
  },
  {
    numeroPop: 6,
    titulo: "Manutenção e Calibração de Equipamentos e Instrumentos",
    descricao:
      "Cronograma de manutenções preventivas e corretivas e calibração periódica de balanças, dosadores e instrumentos críticos para a qualidade do produto final.",
    rqs: [
      {
        codigoRq: "RQ 6.1",
        titulo: "Calibração de Balanças e Instrumentos",
        frequencia: "SEMESTRAL",
        orientacoes:
          "Calibração por empresa ou laboratório com rastreabilidade à RBC/Inmetro, de cada balança e instrumento do processo. Instrumento fora da tolerância fica identificado e fora de uso até o ajuste (IN 04/2007, 7.10).",
        campos: [
          T("instrumento", "Instrumento e número de série/identificação"),
          { id: "erro_balanca", rotulo: "Erro da balança com peso padrão", tipo: "numerico", unidade: "%", min: -0.5, max: 0.5 },
          C("certificado", "Certificado de calibração emitido"),
          C("rbc", "Calibração rastreável à RBC/Inmetro"),
          C("etiqueta", "Instrumento identificado com etiqueta de calibração e validade"),
        ],
      },
      {
        codigoRq: "RQ 6.2",
        titulo: "Manutenção Preventiva de Equipamentos",
        frequencia: "MENSAL",
        orientacoes:
          "Seguir o cronograma de manutenção do POP 06. Equipamento em manutenção fica identificado e só volta à produção limpo e liberado (IN 04/2007, 4.4.3, 4.5.1, 7.6 e 7.10).",
        campos: [
          C("helicoides", "Helicoides/pás sem desgaste excessivo"),
          C("vedacao", "Comporta com vedação adequada"),
          C("lubrificante", "Lubrificantes de grau alimentício onde há contato com o produto (4.5.1)"),
          C("vazamentos", "Sem vazamentos de óleo, peças soltas ou ferrugem sobre o produto (4.4.3)", { padrao: "Ausência" }),
          C("imas", "Ímãs e peneiras limpos e íntegros"),
          C("liberacao", "Equipamento identificado durante a manutenção e liberado limpo (7.6)"),
        ],
      },
      {
        codigoRq: "RQ 6.3",
        titulo: "Aferição das Balanças",
        frequencia: "SEMANAL",
        orientacoes:
          "Aferir cada balança com peso padrão identificado. Erro (%) = (leitura - peso padrão) / peso padrão x 100. Fora da tolerância: suspender o uso, anotar o fator de correção e acionar a calibração. Observar a IT de aferição do POP 06 (IN 04/2007, 7.10).",
        campos: [
          T("peso_padrao", "Peso padrão usado (kg) e identificação"),
          { id: "balanca_macro", rotulo: "Balança de macroingredientes: erro", tipo: "numerico", unidade: "%", min: -0.5, max: 0.5 },
          { id: "balanca_micro", rotulo: "Balança de microingredientes: erro", tipo: "numerico", unidade: "%", min: -0.5, max: 0.5 },
          { id: "balanca_ensaque", rotulo: "Balança de ensaque: erro", tipo: "numerico", unidade: "%", min: -0.5, max: 0.5 },
        ],
      },
    ],
  },
  {
    numeroPop: 7,
    titulo: "Controle Integrado de Pragas",
    descricao:
      "Prevenção da entrada e proliferação de insetos, roedores e aves, com uso seguro de domissanitários e monitoramento de armadilhas.",
    rqs: [
      {
        codigoRq: "RQ 7.1",
        titulo: "Monitoramento de Iscas, Armadilhas e Barreiras",
        frequencia: "SEMANAL",
        orientacoes:
          "Inspecionar todos os porta-iscas do mapa e as barreiras físicas. Captura ou consumo de isca é não conformidade: registrar, acionar a controladora e reforçar as barreiras (IN 04/2007, 4.3.11, 4.5.6, 4.5.7 e 7.11).",
        campos: [
          C("iscas_integras", "Porta-iscas íntegros, fixados e identificados conforme o mapa"),
          { id: "capturas", rotulo: "Capturas/consumo identificados", tipo: "numerico", unidade: "un", min: 0, max: 0 },
          C("portas_telas", "Portas, janelas e aberturas com telas/vedação íntegras (4.3.11)"),
          C("sem_animais", "Ausência de animais domésticos e aves nas áreas internas (4.5.6)", { padrao: "Ausência" }),
          C("area_externa", "Áreas externas sem entulho, mato alto ou água parada (4.3.25)"),
        ],
      },
      {
        codigoRq: "RQ 7.2",
        titulo: "Controle Químico por Empresa Especializada",
        frequencia: "MENSAL",
        orientacoes:
          "Registrar grupo químico, nome, princípio ativo, concentração, local e forma de aplicação e o responsável. A empresa terceirizada deve ter registro próprio no órgão competente; nenhum produto é aplicado sobre ingredientes ou rações (IN 04/2007, 4.5.8 e 7.11).",
        campos: [
          C("certificado_vigente", "Certificado de execução do serviço emitido"),
          C("empresa_licenciada", "Empresa com licença no órgão competente e responsável técnico (7.11)"),
          T("produtos", "Produto, grupo químico, princípio ativo e concentração (7.11)"),
          T("local_aplicacao", "Local e forma de aplicação"),
          C("fispq", "Produtos registrados, com FISPQ disponível e guardados em área própria (4.5.8)"),
          C("mapa_iscas", "Mapa de localização das iscas atualizado"),
        ],
      },
    ],
  },
  {
    numeroPop: 8,
    titulo: "Controle de Resíduos e Efluentes",
    descricao:
      "Manejo, armazenamento temporário e destinação correta de resíduos sólidos (lixo comum, sobras, varreduras e embalagens) e efluentes gerados na fábrica.",
    rqs: [
      {
        codigoRq: "RQ 8.1",
        titulo: "Descarte de Resíduos, Embalagens Vazias e Varreduras",
        frequencia: "SEMANAL",
        orientacoes:
          "Lixo e resíduos removidos de forma a não contaminar produtos e água, guardados em local isolado e identificado até a destinação. Registrar o destino e o responsável (IN 04/2007, 4.3.23, 4.5.5 e 7.12).",
        campos: [
          C("segregacao", "Resíduos segregados e identificados"),
          { id: "varredura_kg", rotulo: "Varredura descartada", tipo: "numerico", unidade: "kg", min: 0 },
          C("local_lixo", "Local de lixo isolado da produção, identificado, tampado e limpo (4.3.23)"),
          T("destinacao", "Destino dos resíduos e responsável pela destinação (7.12)"),
          C("comprovante", "Comprovante de destinação (MTR ou recibo) arquivado"),
        ],
      },
      {
        codigoRq: "RQ 8.2",
        titulo: "Controle de Efluentes e Águas Residuais",
        frequencia: "MENSAL",
        orientacoes:
          "O sistema de tratamento e eliminação de águas residuais deve ser eficaz e aprovado pelo órgão ambiental competente (IN 04/2007, 4.3.20 e 7.12).",
        campos: [
          C("sistema_tratamento", "Sistema de tratamento funcionando e aprovado pelo órgão ambiental (4.3.20)"),
          C("caixas", "Caixas de gordura, fossas e sumidouros limpos e sem transbordo"),
          C("ralos", "Ralos sifonados e fechados, sem poças na área de produção (4.3.8)"),
          T("licenca", "Licença ambiental e validade", { obrigatorio: false }),
        ],
      },
    ],
  },
  {
    numeroPop: 9,
    titulo: "Programa de Rastreabilidade e Recolhimento de Produtos (Recall)",
    descricao:
      "Rastreio de lotes desde a matéria-prima até a expedição e passo a passo para o recolhimento rápido e seguro de produtos no mercado em caso de não conformidade grave.",
    rqs: [
      {
        codigoRq: "RQ 9.1",
        titulo: "Simulado de Recall / Rastreamento de Lote",
        frequencia: "SEMESTRAL",
        orientacoes:
          "Escolher um lote e rastrear da origem das matérias-primas ao destino final do produto acabado. Produtos recolhidos ficam identificados e segregados até a destinação (IN 04/2007, 4.3.24 e 7.13).",
        campos: [
          { id: "tempo_min", rotulo: "Tempo para rastrear o lote", tipo: "numerico", unidade: "min", max: 240 },
          C("rastreio_completo", "Rastreio completo (entrada, produção e saída)"),
        ],
      },
      {
        codigoRq: "RQ 9.2",
        titulo: "Reclamações, Devoluções e Recolhimentos",
        frequencia: "QUANDO_OCORRE",
        orientacoes:
          "Registrar reclamações, sugestões e elogios de funcionários e clientes. Reclamação que indique risco ao animal abre não conformidade e avaliação de recall pelo POP 09 (IN 04/2007, 4.3.24, 7.13 e 8.1).",
        campos: [
          T("tipo", "Tipo: reclamação, sugestão, elogio, devolução ou recolhimento"),
          T("cliente", "Cliente ou funcionário e contato"),
          T("lote", "Produto e lote envolvidos"),
          T("descricao", "Descrição do ocorrido"),
          C("produto_segregado", "Produto devolvido/recolhido identificado e segregado em local próprio (4.3.24)"),
          T("providencia", "Providência tomada e resposta ao cliente"),
        ],
      },
    ],
  },
];

export const ROTULO_FREQUENCIA: Record<Frequencia, string> = {
  DIARIA: "Diária",
  SEMANAL: "Semanal",
  QUINZENAL: "Quinzenal",
  MENSAL: "Mensal",
  SEMESTRAL: "Semestral",
  ANUAL: "Anual",
  PERIODICA: "Periódica",
  QUANDO_OCORRE: "Quando ocorre",
};
