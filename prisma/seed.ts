/**
 * Seed: 9 POPs obrigatórios + RQs padrão (globais) e duas fábricas de demonstração.
 * Senha de todos os usuários de demonstração: nutripec123
 */
import { PrismaClient, type Perfil } from "@prisma/client";
import bcrypt from "bcryptjs";
import { sincronizarCatalogo } from "../src/lib/rq/sincronizar";
import { registrarExecucaoRq, modeloEfetivo } from "../src/lib/servicos/rq";
import { chaveDia, meiaNoite, partesBrt } from "../src/lib/agenda";
import { salvarProduto, aprovarFormula } from "../src/lib/servicos/formula";
import { salvarMatriz, tiposFlushing } from "../src/lib/servicos/matriz";
import { criarOrdemDia, flushingDisponivel } from "../src/lib/servicos/ordem-dia";
import { registrarVendaDireta } from "../src/lib/servicos/venda-direta";
import { salvarFicha } from "../src/lib/servicos/fornecedor";
import { registrarRecebimento } from "../src/lib/servicos/recebimento";
import { registrarOrdem, registrarExpedicao, lotesDisponiveis } from "../src/lib/servicos/producao";
import type { Ctx } from "../src/lib/auth";
import { salvarColaborador } from "../src/lib/servicos/epi";

const prisma = new PrismaClient();

async function main() {
  await sincronizarCatalogo(prisma);
  if (await prisma.tenant.count()) {
    console.log("POPs atualizados. Empresas já existem — demonstração não recriada.");
    return;
  }

  const senhaHash = await bcrypt.hash("nutripec123", 10);
  const fabrica = await prisma.tenant.create({
    data: {
      razaoSocial: "Nutripec Indústria de Rações Ltda",
      nomeFantasia: "Nutripec Rações",
      cnpj: "12.345.678/0001-90",
      registroMapa: "SP-12345-1",
      endereco: "Rodovia Anhanguera, km 312, Distrito Industrial",
      cidadeUf: "Ribeirão Preto/SP",
      tipoPlano: "PROFISSIONAL",
      createdAt: new Date(Date.now() - 14 * 86400_000), // demonstração com duas semanas de histórico
    },
  });
  const fabrica2 = await prisma.tenant.create({
    data: {
      razaoSocial: "Boa Vista Nutrição Animal Ltda",
      nomeFantasia: "Boa Vista Nutrição",
      cnpj: "98.765.432/0001-10",
      registroMapa: "MG-54321-0",
      cidadeUf: "Uberaba/MG",
    },
  });

  // dados do Manual de BPF da fábrica de demonstração (o PDF é gerado em /manual-bpf)
  await prisma.manualBpfConfig.create({
    data: {
      tenantId: fabrica.id,
      inscricaoEstadual: "582.123.456.789",
      logradouro: "Rodovia Anhanguera, km 312",
      bairro: "Distrito Industrial",
      cidade: "Ribeirão Preto",
      uf: "SP",
      cep: "14.000-000",
      telefone: "(16)99999-0000",
      email: "qualidade@nutripec.demo",
      atividade: "Fabricação de Ração Balanceada, Concentrado e Suplemento Mineral Proteico.",
      cabecalhoLinha1: "NUTRIPEC",
      cabecalhoLinha2: "Rações",
      rtNome: "Dra. Ana Ribeiro",
      rtRegistro: "CRMV-SP 12345",
      responsavelLegal: "Carlos Mendes",
      responsavelFabrica: "Carlos Mendes",
      controleQualidade: "Dra. Ana Ribeiro",
      dataEmissao: new Date().toISOString().slice(0, 10),
      revisao: "01",
    },
  });

  const usuarios: { nome: string; email: string; perfil: Perfil; reg?: string; cargo: string; tenants: string[]; alertas?: boolean }[] = [
    { nome: "Carlos Mendes", email: "ceo@nutripec.demo", perfil: "CEO", cargo: "Proprietário / Responsável Legal", tenants: [fabrica.id] },
    { nome: "Dra. Ana Ribeiro", email: "rt@nutripec.demo", perfil: "RT", reg: "CRMV-SP 12345", cargo: "Médica Veterinária RT", tenants: [fabrica.id], alertas: true },
    { nome: "João Silva", email: "recebimento@nutripec.demo", perfil: "MONITOR", cargo: "Monitor de recebimento e expedição", tenants: [fabrica.id] },
    { nome: "Paula Souza", email: "monitor@nutripec.demo", perfil: "MONITOR", cargo: "Monitora de BPF", tenants: [fabrica.id] },
    { nome: "Marina Costa", email: "rt2@nutripec.demo", perfil: "RT", reg: "CRZ 4567", cargo: "Zootecnista RT", tenants: [fabrica2.id] },
    { nome: "Fiscal MAPA", email: "auditor@nutripec.demo", perfil: "AUDITOR", cargo: "Auditor Fiscal Federal Agropecuário", tenants: [fabrica.id] },
  ];
  const ids: Record<string, string> = {}; // primeiro usuário de cada perfil
  const porEmail: Record<string, string> = {};
  for (const u of usuarios) {
    const user = await prisma.user.create({
      data: { nome: u.nome, email: u.email, senhaHash, registroProfissional: u.reg, telefone: u.alertas ? "5516999990000" : null },
    });
    ids[u.perfil] ??= user.id;
    porEmail[u.email] = user.id;
    for (const tenantId of u.tenants) {
      await prisma.membership.create({
        data: { userId: user.id, tenantId, perfil: u.perfil, cargo: u.cargo, receberAlertas: !!u.alertas, administrador: u.perfil === "RT" },
      });
    }
  }

  // João Silva: Monitor do recebimento e da expedição
  const joao = (): Ctx => ({ userId: porEmail["recebimento@nutripec.demo"], nome: "João Silva", tenantId: fabrica.id, tenantNome: "Nutripec Rações", perfil: "MONITOR", ip: "seed" });
  const ctx = (perfil: Perfil): Ctx => ({
    userId: ids[perfil],
    nome: usuarios.find((u) => u.perfil === perfil)!.nome,
    tenantId: fabrica.id,
    tenantNome: "Nutripec Rações",
    perfil,
    ip: "seed",
  });

  const mps = [
    { nomeComercial: "Milho moído", nomeTecnico: "Zea mays (grão moído)", prefixoLote: "MIL", categoria: "MACROINGREDIENTE", umidadeMaxPct: 14 },
    { nomeComercial: "Farelo de soja 46%", nomeTecnico: "Farelo de soja", prefixoLote: "FSO", categoria: "MACROINGREDIENTE", umidadeMaxPct: 12.5 },
    { nomeComercial: "Calcário calcítico", nomeTecnico: "Carbonato de cálcio", prefixoLote: "CAL", categoria: "MACROMINERAL" },
    { nomeComercial: "Fosfato bicálcico", nomeTecnico: "Fosfato bicálcico (18% P)", prefixoLote: "BIC", categoria: "MACROMINERAL" },
    { nomeComercial: "Sal comum", nomeTecnico: "Cloreto de sódio", prefixoLote: "SAL", categoria: "MACROMINERAL" },
    { nomeComercial: "Premix mineral bovinos", nomeTecnico: "Premix mineral e vitamínico", prefixoLote: "PMX", categoria: "PREMIX" },
    { nomeComercial: "Ureia pecuária", nomeTecnico: "Ureia (45% N)", prefixoLote: "URE", categoria: "ADITIVO" },
  ] as const;
  const mp: Record<string, string> = {};
  for (const m of mps) {
    const criado = await prisma.materiaPrima.create({ data: { ...m, tenantId: fabrica.id, temperaturaMaxC: 40 } });
    mp[m.prefixoLote] = criado.id;
  }

  // Cadastro de Fornecedores no modelo da ficha RQ 1.1 (com o nº de registro no MAPA de cada produto)
  const fornecedores = [
    { razaoSocial: "Cerealista Vale Verde Ltda", cnpj: "11.111.111/0001-11", endereco: "Rodovia Anhanguera, km 372", numero: "s/n", cidadeUf: "Orlândia - SP", cep: "14620-000", email: "vendas@valeverde.demo", telefone: "(16) 3820-1100", situacao: "APROVADO", mps: [["MIL", "SP-00011-9"]], assina: ["MONITORADO", "VERIFICADO"] },
    { razaoSocial: "Agro Soja Comércio S.A.", cnpj: "22.222.222/0001-22", endereco: "Av. Colombo", numero: "5790", cidadeUf: "Maringá - PR", cep: "87020-900", email: "comercial@agrosoja.demo", telefone: "(44) 3011-2200", situacao: "APROVADO", mps: [["FSO", "PR-00022-8"]], assina: ["MONITORADO", "VERIFICADO"] },
    { razaoSocial: "Mineração Calcário Paulista", cnpj: "33.333.333/0001-33", endereco: "Estrada Municipal SOR-120", numero: "800", cidadeUf: "Sorocaba - SP", cep: "18087-000", email: "calcario@mcp.demo", telefone: "(15) 3224-3300", situacao: "APROVADO", mps: [["CAL", "SP-00033-7"], ["SAL", "SP-00033-8"]], assina: ["MONITORADO", "VERIFICADO"] },
    { razaoSocial: "FosfaBrasil Nutrição Animal", cnpj: "44.444.444/0001-44", endereco: "Distrito Industrial III, Rua 4", numero: "120", cidadeUf: "Uberaba - MG", cep: "38064-750", email: "pedidos@fosfabrasil.demo", telefone: "(34) 3319-4400 / (34) 99800-4400", situacao: "APROVADO", mps: [["BIC", "MG-00044-6"], ["PMX", "MG-00044-7"], ["URE", "MG-00044-9"]], assina: ["MONITORADO"] },
    { razaoSocial: "Insumos Rápidos ME", cnpj: "55.555.555/0001-55", endereco: "Rua Major Claudiano", numero: "1500", cidadeUf: "Franca - SP", cep: "14400-690", email: null, telefone: "(16) 3722-5500", situacao: "EM_AVALIACAO", mps: [["MIL", null]], assina: [] },
  ] as const;
  const forn: Record<string, string> = {};
  for (const f of fornecedores) {
    const criado = await salvarFicha(
      ctx("RT"),
      null,
      { ...f, produtos: f.mps.map(([p, reg]) => ({ materiaPrimaId: mp[p], registroMapa: reg })) },
      (f.assina as readonly string[]).includes("MONITORADO") ? [{ papel: "MONITORADO", userId: ids.MONITOR, senha: "nutripec123" }] : [],
      new Date("2026-01-15T13:00:00Z"),
    );
    // o RT confere e assina depois que o Monitor assinou e salvou
    if ((f.assina as readonly string[]).includes("VERIFICADO")) await salvarFicha(ctx("RT"), criado.id, null, [{ papel: "VERIFICADO", userId: ids.RT, senha: "nutripec123" }], new Date("2026-01-16T12:00:00Z"));
    for (const [p] of f.mps) forn[p] ??= criado.id;
  }

  const c130 = await salvarProduto(ctx("RT"), null, {
    codigo: "C130",
    nome: "Concentrado 130 Bovinos de Corte",
    especieDestino: "Bovinos de corte",
    categoria: "Concentrado",
    tipoEmbalagem: "Saco de ráfia 25 kg",
    pesoSacariaKg: 25,
    tamanhoBateladaKg: 1000,
    indicacaoUso: "Suplemento concentrado para bovinos de corte em terminação.",
    modoUso: "Fornecer 1% do peso vivo/dia, misturado ao volumoso. Adaptação gradual de 14 dias.",
    composicaoBasica: "Milho moído, farelo de soja, calcário calcítico, fosfato bicálcico, cloreto de sódio, premix mineral e vitamínico, ureia pecuária.",
    restricoes: "Contém ureia: não fornecer a equinos, aves e suínos. Proibido o uso na alimentação de ruminantes de proteínas de origem animal.",
    registroProduto: "SP-12345 00130-3",
    validadeDias: 90,
    conservacao: "Conservar em local seco, arejado e ao abrigo da luz solar, sobre estrados.",
    niveisGarantia: [
      { nutriente: "Umidade (máx.)", valor: 130, unidade: "g/kg", tipo: "max" },
      { nutriente: "Proteína Bruta (mín.)", valor: 220, unidade: "g/kg", tipo: "min" },
      { nutriente: "Extrato Etéreo (mín.)", valor: 25, unidade: "g/kg", tipo: "min" },
      { nutriente: "Fibra Bruta (máx.)", valor: 60, unidade: "g/kg", tipo: "max" },
      { nutriente: "Cálcio (mín./máx.)", valor: 12, unidade: "g/kg" },
      { nutriente: "Fósforo (mín.)", valor: 6, unidade: "g/kg", tipo: "min" },
    ],
    base: "percentual",
    itens: [
      { materiaPrimaId: mp.MIL, percentual: 62 },
      { materiaPrimaId: mp.FSO, percentual: 28 },
      { materiaPrimaId: mp.CAL, percentual: 3 },
      { materiaPrimaId: mp.BIC, percentual: 2 },
      { materiaPrimaId: mp.SAL, percentual: 1.5 },
      { materiaPrimaId: mp.PMX, percentual: 2 },
      { materiaPrimaId: mp.URE, percentual: 1.5 },
    ],
  });
  await aprovarFormula(ctx("RT"), c130.id);

  const sm80 = await salvarProduto(ctx("RT"), null, {
    codigo: "SM80",
    nome: "Sal Mineral 80 P",
    especieDestino: "Bovinos",
    categoria: "Suplemento mineral",
    tipoEmbalagem: "Saco 30 kg",
    pesoSacariaKg: 30,
    tamanhoBateladaKg: 1500,
    niveisGarantia: [{ nutriente: "Fósforo (mín.)", valor: 80, unidade: "g/kg", tipo: "min" }],
    base: "batelada",
    itens: [
      { materiaPrimaId: mp.BIC, quantidadeBateladaKg: 675 },
      { materiaPrimaId: mp.SAL, quantidadeBateladaKg: 525 },
      { materiaPrimaId: mp.CAL, quantidadeBateladaKg: 180 },
      { materiaPrimaId: mp.PMX, quantidadeBateladaKg: 120 },
    ],
  });

  await aprovarFormula(ctx("RT"), sm80.id);
  // POP 05 — PL 01 matriz de sensibilidade: o sal mineral (grupo 2) vem antes do concentrado com ureia (grupo 3);
  // depois do concentrado de bovinos, o flushing é o de bovinos (FLBO)
  const flbo = (await tiposFlushing(fabrica.id)).find((t) => t.codigo === "FLBO")!;
  await salvarMatriz(ctx("RT"), [
    { produtoId: sm80.id, grupo: 2, tipoFlushingId: flbo.id },
    { produtoId: c130.id, grupo: 3, tipoFlushingId: flbo.id },
  ], "Implantação do PL 01");

  // Recebimentos de demonstração (todos conformes, exceto um milho com umidade alta → quarentena)
  const conforme = (umidade: number) => ({
    veiculo_higiene: { valor: "C" }, transporte_protegido: { valor: "C" }, cor: { valor: "C" }, umidade_padrao: { valor: "C" },
    uniformidade: { valor: "C" }, sem_sujidades: { valor: "C" }, sem_pragas: { valor: "C" }, validade: { valor: "C" },
    laudo: { valor: "C" }, espaco: { valor: "C" }, registro_mapa: { valor: "C" },
    umidade: { valor: umidade },
  });
  const cargas: [string, string, number, string][] = [
    ["MIL", "100231", 30000, "VV-2209"],
    ["FSO", "55410", 14000, "AS-8812"],
    ["CAL", "9921", 3000, "MCP-110"],
    ["BIC", "7781", 2000, "FOS-882"],
    ["SAL", "9922", 1500, "MCP-111"],
    ["PMX", "7782", 2000, "PMX-2026-09"],
    ["URE", "7783", 1500, "URE-4410"],
  ];
  const diaBrt = (diasAtras: number) => new Date(Date.now() - diasAtras * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  for (const [i, [p, nf, kg, loteForn]] of cargas.entries()) {
    await registrarRecebimento(joao(), {
      fornecedorId: forn[p], materiaPrimaId: mp[p], numeroNf: nf, quantidadeKg: kg, loteFornecedor: loteForn,
      dataRecebimento: diaBrt(cargas.length - i), tipo: p === "MIL" || p === "FSO" ? "A_GRANEL" : "ENSACADO",
      dataFabricacao: diaBrt(cargas.length - i + 10), dataValidade: diaBrt(cargas.length - i - 180),
      respostas: conforme(p === "FSO" ? 11.8 : 12.1), fotos: [],
    });
  }
  const r = conforme(16.2);
  await registrarRecebimento(joao(), {
    fornecedorId: forn.MIL, materiaPrimaId: mp.MIL, numeroNf: "100245", quantidadeKg: 28000, loteFornecedor: "VV-2215", tipo: "A_GRANEL",
    respostas: { ...r, umidade_padrao: { valor: "NC" }, umidade: { valor: 16.2 } },
    observacoes: "Umidade de 16,2% acima do limite de 14% e cheiro de abafado na parte traseira. Carga segregada no silo pulmão 3 para secagem; RT acionado.",
    fotos: [],
  });

  // POP 05 — RQ 5.1 de hoje: ontem terminou no C130 (grupo 3), então o SM80 (grupo 2) exige Flushing Bovinos (FLBO-02-DDMMAA)
  const ordemDia = await criarOrdemDia(ctx("MONITOR"), {
    data: chaveDia(new Date()),
    ultimaRacaoAnteriorId: c130.id,
    itens: [{ produtoId: c130.id, batidas: 4 }, { produtoId: sm80.id, batidas: 1 }],
  });
  const itemC130 = ordemDia.itens.find((i) => i.produtoId === c130.id)!;

  // POP 09 — Produção do C130 amarrada à Ordem do Dia, reaproveitando o flushing do grupo 3 no lugar do milho
  const produto = await prisma.produto.findUniqueOrThrow({ where: { id: c130.id }, include: { itens: true } });
  const disp = await lotesDisponiveis(fabrica.id, produto.itens.map((i) => i.materiaPrimaId));
  const flushing = (await flushingDisponivel(prisma, fabrica.id)).find((f) => f.grupo === 3);
  const consumos = produto.itens.map((i) => ({
    loteMateriaPrimaId: disp.find((l) => l.materiaPrimaId === i.materiaPrimaId)!.id,
    quantidadeKg: Number(i.quantidadeBateladaKg) * 4 - (flushing && i.materiaPrimaId === mp.MIL ? flushing.saldoKg : 0),
  }));
  const ordem = await registrarOrdem(ctx("MONITOR"), {
    produtoId: c130.id, turno: "MANHA", misturador: "Misturador horizontal 1 t", ordemDiaItemId: itemC130.id, tempoMisturaMin: 5,
    flushing: flushing ? { itemId: flushing.id, kg: flushing.saldoKg, substituiMpId: mp.MIL } : null,
    consumos,
  });

  // POP 01 — Venda direta de milho: uma por FIFO e outra num lote específico
  const loteMilho = disp.find((l) => l.materiaPrimaId === mp.MIL)!;
  await registrarVendaDireta(ctx("MONITOR"), { data: chaveDia(new Date()), materiaPrimaId: mp.MIL, clienteNome: "Eduardo", quantidadeKg: 500, modoBaixa: "FIFO" });
  await registrarVendaDireta(ctx("MONITOR"), {
    data: chaveDia(new Date()), materiaPrimaId: mp.MIL, clienteNome: "Sítio Boa Esperança", numeroNf: "45100", quantidadeKg: 2000, modoBaixa: "LOTE", loteMateriaPrimaId: loteMilho.id,
  });
  await registrarExpedicao(joao(), {
    producaoOrdemId: ordem.id, clienteNome: "Fazenda Santa Luzia", clienteDocumento: "123.456.789-00", clienteCidadeUf: "Barretos/SP",
    numeroNf: "45001", placaVeiculo: "QWE4R56", quantidadeSacas: 100,
  });
  await registrarExpedicao(joao(), {
    producaoOrdemId: ordem.id, clienteNome: "Agropecuária Três Irmãos", clienteDocumento: "66.777.888/0001-99", clienteCidadeUf: "Bebedouro/SP",
    numeroNf: "45002", quantidadeSacas: 40,
  });

  // Histórico dos RQs de rotina nos últimos dias (com algumas falhas para a agenda mostrar atrasos)
  const ok = (campos: { id: string; tipo: string; min?: number; max?: number }[]) =>
    Object.fromEntries(
      campos.map((c) => [c.id, { valor: c.tipo === "conformidade" ? "C" : c.tipo === "numerico" ? (c.min ?? 0) + ((c.max ?? (c.min ?? 0) + 2) - (c.min ?? 0)) / 2 : "ok" }]),
    );
  const hoje = partesBrt(new Date());
  for (let diasAtras = 13; diasAtras >= 1; diasAtras--) {
    const dia = meiaNoite(hoje.a, hoje.m, hoje.d - diasAtras);
    for (const codigo of ["RQ 3.1", "RQ 4.1"]) {
      // RQ 4.1 é semanal: um registro em cada uma das duas semanas anteriores (a atual fica pendente)
      if (codigo === "RQ 4.1" && diasAtras !== 13 && diasAtras !== 6) continue;
      const m = (await modeloEfetivo(fabrica.id, codigo))!;
      await registrarExecucaoRq(
        joao(),
        { modeloId: m.id, referencia: chaveDia(dia), respostas: ok(m.campos as never), fotos: [] },
        { agora: new Date(dia.getTime() + 8 * 3600_000) },
      );
    }
  }
  // POP 03: colaboradores para a Ficha de EPI e Uniformes (RQ 3.2)
  for (const c of [
    { nome: "Pedro Santos", registro: "0012", setor: "Produção", funcao: "Operador de misturador", admissao: "2024-03-04" },
    { nome: "Ana Paula Rocha", registro: "0015", setor: "Ensaque", funcao: "Auxiliar de produção", admissao: "2025-07-21" },
    { nome: "Marcos Lima", registro: "0019", setor: "Expedição", funcao: "Conferente", admissao: "2026-02-02" },
  ])
    await salvarColaborador(joao(), c);
  const m71 = (await modeloEfetivo(fabrica.id, "RQ 7.1"))!;
  await registrarExecucaoRq(
    joao(),
    {
      modeloId: m71.id,
      referencia: chaveDia(meiaNoite(hoje.a, hoje.m, hoje.d - 10)),
      respostas: {
        iscas_integras: { valor: "NC", descricaoNc: "Porta-isca nº 14 (doca) quebrado e sem tampa.", acaoCorretiva: "Porta-isca substituído e empresa controladora acionada." },
        capturas: { valor: 0 },
        portas_telas: { valor: "C" },
        sem_animais: { valor: "C" },
        area_externa: { valor: "C" },
      },
      fotos: [],
    },
    { agora: new Date(meiaNoite(hoje.a, hoje.m, hoje.d - 10).getTime() + 10 * 3600_000) },
  );

  console.log("Demonstração criada. Usuários (senha nutripec123):");
  for (const u of usuarios) console.log(`  ${u.perfil.padEnd(9)} ${u.email}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
