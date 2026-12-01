/**
 * POP 01 (Venda Direta), POP 05 (Ordem do Dia), POP 09 (Produção amarrada à Ordem do Dia),
 * conferência do RT, exclusão de controles e Manual de BPF anexado.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { prisma } from "@/lib/db";
import type { Ctx } from "@/lib/auth";
import { sincronizarCatalogo } from "@/lib/rq/sincronizar";
import { aprovarFormula, definirGrupoSensibilidade, salvarProduto } from "@/lib/servicos/formula";
import { registrarRecebimento } from "@/lib/servicos/recebimento";
import { lotesDisponiveis, registrarOrdem } from "@/lib/servicos/producao";
import { criarOrdemDia, flushingDisponivel, itensParaProduzir } from "@/lib/servicos/ordem-dia";
import { exigeLimpeza, ordenarPelaMatriz, planejar } from "@/lib/ordem-dia-regras";
import { registrarVendaDireta } from "@/lib/servicos/venda-direta";
import { conferirControle, excluirControle, pendentesDeConferencia } from "@/lib/servicos/controles";
import { rastrearParaFrente, rastrearParaTras } from "@/lib/servicos/rastreabilidade";
import { anexarManual, assinarManualAnexo, excluirManualAnexo, pdfManualAnexo } from "@/lib/servicos/manual-anexo";
import { pode } from "@/lib/permissions";

const uid = randomUUID().slice(0, 8);
let rt: Ctx;
let monitor: Ctx;
let dono: Ctx;
let fornecedorId: string;
const mp: Record<string, string> = {};
const prod: Record<string, string> = {};
const lote: Record<string, string> = {};

const checklistOk = () => ({
  veiculo_limpo: { valor: "C" }, lona_integra: { valor: "C" }, sem_pragas: { valor: "C" }, sem_mofo: { valor: "C" },
  embalagem_integra: { valor: "NA" }, rotulagem: { valor: "C" }, carga_exclusiva: { valor: "C" }, laudo: { valor: "C" },
  ingrediente_registrado: { valor: "C" }, validade: { valor: "C" }, descarga_coberta: { valor: "C" },
  nf_confere: { valor: "C" }, umidade: { valor: 12 }, temperatura: { valor: 25 },
});

async function usuario(tenantId: string, nome: string, perfil: Ctx["perfil"], administrador = false): Promise<Ctx> {
  const u = await prisma.user.create({ data: { nome, email: `${nome.toLowerCase()}-${uid}@teste`, senhaHash: "x" } });
  await prisma.membership.create({ data: { userId: u.id, tenantId, perfil, administrador } });
  return { userId: u.id, nome, tenantId, tenantNome: "Teste", perfil, administrador, ip: null };
}

beforeAll(async () => {
  await sincronizarCatalogo(prisma);
  const tenant = await prisma.tenant.create({ data: { razaoSocial: `Fábrica ${uid}`, cnpj: `od-${uid}` } });
  rt = await usuario(tenant.id, "Rt", "RT", true);
  monitor = await usuario(tenant.id, "Monitor", "MONITOR");
  dono = await usuario(tenant.id, "Dono", "CEO");
  for (const [prefixo, nome] of [["MIL", "Milho"], ["SOJ", "Soja"]]) {
    mp[prefixo] = (await prisma.materiaPrima.create({ data: { tenantId: tenant.id, nomeComercial: nome, prefixoLote: prefixo, categoria: "MACROINGREDIENTE" } })).id;
  }
  fornecedorId = (
    await prisma.fornecedor.create({
      data: {
        tenantId: tenant.id, razaoSocial: "Forn", cnpj: "1", statusQualificacao: "APROVADO",
        materiasPrimas: { create: [{ materiaPrimaId: mp.MIL, homologado: true }, { materiaPrimaId: mp.SOJ, homologado: true }] },
      },
    })
  ).id;
  lote.MIL = (await registrarRecebimento(monitor, { fornecedorId, materiaPrimaId: mp.MIL, numeroNf: "10", loteFornecedor: "LT-10", quantidadeKg: 10000, respostas: checklistOk(), fotos: [] })).lote.id;
  lote.SOJ = (await registrarRecebimento(monitor, { fornecedorId, materiaPrimaId: mp.SOJ, numeroNf: "11", loteFornecedor: "LT-11", quantidadeKg: 5000, respostas: checklistOk(), fotos: [] })).lote.id;
  // grupo 1: mais sensível (ex.: equinos); grupo 3: com aditivo (ex.: bovinos com monensina)
  for (const [codigo, grupo] of [["EQ1", 1], ["BOV3", 3]] as const) {
    const p = await salvarProduto(rt, null, {
      codigo, nome: `Ração ${codigo}`, pesoSacariaKg: 25, tamanhoBateladaKg: 1000, validadeDias: 90, niveisGarantia: [], base: "percentual",
      itens: [{ materiaPrimaId: mp.MIL, percentual: 70 }, { materiaPrimaId: mp.SOJ, percentual: 30 }],
    });
    await aprovarFormula(rt, p.id);
    // definir o grupo não derruba a aprovação da fórmula
    const g = await definirGrupoSensibilidade(rt, p.id, grupo);
    expect(g.statusFormula).toBe("APROVADA");
    prod[codigo] = p.id;
  }
});

afterAll(() => prisma.$disconnect());

describe("Entrada de MP pelo Nº do Lote", () => {
  it("exige o Nº do Lote e usa ele como lote da matéria-prima", async () => {
    await expect(registrarRecebimento(monitor, { fornecedorId, materiaPrimaId: mp.MIL, numeroNf: "12", quantidadeKg: 100, respostas: checklistOk(), fotos: [] })).rejects.toThrow(/Nº do Lote/);
    const l = await prisma.loteMateriaPrima.findUniqueOrThrow({ where: { id: lote.MIL } });
    expect(l.codigoLoteInterno).toBe("LT-10");
  });
});

describe("regras da matriz de sensibilidade", () => {
  it("exige limpeza só ao voltar de um grupo maior para um menor", () => {
    expect(exigeLimpeza(3, 1)).toBe(true);
    expect(exigeLimpeza(1, 3)).toBe(false);
    expect(exigeLimpeza(null, 1)).toBe(false);
  });
  it("ordena do mais sensível para o menos sensível", () => {
    expect(ordenarPelaMatriz([{ grupo: 3 }, { grupo: null }, { grupo: 1 }]).map((i) => i.grupo)).toEqual([1, 3, null]);
  });
  it("planeja sacos, limpeza e lote de flushing do grupo que deixou o resíduo", () => {
    const p = planejar([{ produtoId: "a", quantidadeKg: 2000, grupo: 1, pesoSacariaKg: 25 }], 3, 300);
    expect(p[0]).toMatchObject({ sequencia: 1, sacos: 80, limpezaPrevia: true, fubaKg: 300, grupoFlushing: 3 });
  });
});

describe("Ordem do Dia → Produção → Venda Direta → rastreabilidade", () => {
  let ordemDiaId: string;
  let itemEq: string;
  let itemBov: string;
  let producaoId: string;

  it("o Monitor monta a Ordem do Dia; a 1ª ração exige limpeza porque o dia anterior terminou no grupo 3", async () => {
    const o = await criarOrdemDia(monitor, {
      data: new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }),
      ultimaRacaoAnteriorId: prod.BOV3,
      itens: [{ produtoId: prod.EQ1, quantidadeKg: 2000 }, { produtoId: prod.BOV3, quantidadeKg: 1000 }],
    });
    ordemDiaId = o.id;
    expect(o.numero).toBe(1);
    expect(o.hash).toHaveLength(64);
    const [eq, bov] = o.itens.sort((a, b) => a.sequencia - b.sequencia);
    expect(eq.limpezaPrevia).toBe(true);
    expect(eq.loteFlushing).toMatch(/^FLS-\d{6}-1\.1$/);
    expect(bov.limpezaPrevia).toBe(false);
    itemEq = eq.id;
    itemBov = bov.id;
    expect((await itensParaProduzir(rt.tenantId)).map((i) => i.id)).toEqual([itemEq, itemBov]);
  });

  it("não aceita ração com fórmula sem aprovação do RT", async () => {
    const p = await salvarProduto(rt, null, { codigo: "RASC", nome: "Rascunho", pesoSacariaKg: 25, tamanhoBateladaKg: 1000, niveisGarantia: [], base: "percentual", itens: [{ materiaPrimaId: mp.MIL, percentual: 100 }] });
    await expect(criarOrdemDia(monitor, { data: "2026-12-01", itens: [{ produtoId: p.id, quantidadeKg: 100 }] })).rejects.toThrow(/aprovação do RT/);
  });

  it("produção amarrada ao item: total, batidas e validade automáticos", async () => {
    const o = await registrarOrdem(monitor, {
      produtoId: prod.EQ1, turno: "MANHA", ordemDiaItemId: itemEq, tempoMisturaMin: 5,
      consumos: [{ loteMateriaPrimaId: lote.MIL, quantidadeKg: 1400 }, { loteMateriaPrimaId: lote.SOJ, quantidadeKg: 600 }],
    });
    producaoId = o.id;
    expect(o.numeroBateladas).toBe(2);
    expect(o.quantidadeSacasProduzidas).toBe(80);
    expect(o.dataValidade).not.toBeNull();
    // lote do produto = nº da ordem com 2 casas + data da produção (DDMMAA)
    const [a, m, d] = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).split("-");
    expect(o.codigoLoteProduzido).toBe(`01-${d}${m}${a.slice(2)}`);
    await expect(
      registrarOrdem(monitor, { produtoId: prod.EQ1, turno: "MANHA", ordemDiaItemId: itemEq, consumos: [{ loteMateriaPrimaId: lote.MIL, quantidadeKg: 1400 }, { loteMateriaPrimaId: lote.SOJ, quantidadeKg: 600 }] }),
    ).rejects.toThrow(/já foi produzid/);
  });

  it("flushing só é reaproveitado em ração do grupo que deixou o resíduo, no lugar do milho", async () => {
    const fls = (await flushingDisponivel(prisma, rt.tenantId))[0];
    expect(fls).toMatchObject({ grupo: 3, saldoKg: 300 });
    const o = await registrarOrdem(monitor, {
      produtoId: prod.BOV3, turno: "MANHA", ordemDiaItemId: itemBov, flushing: { itemId: fls.id, kg: 300, substituiMpId: mp.MIL },
      consumos: [{ loteMateriaPrimaId: lote.MIL, quantidadeKg: 400 }, { loteMateriaPrimaId: lote.SOJ, quantidadeKg: 300 }],
    });
    expect(o.numeroBateladas).toBe(1);
    expect(await flushingDisponivel(prisma, rt.tenantId)).toHaveLength(0);
    const tras = await rastrearParaTras(rt.tenantId, o.id);
    expect(tras!.ordem.ordemDiaItem?.ordemDia.id).toBe(ordemDiaId);
    expect(tras!.ordem.flushingItem?.id).toBe(fls.id);
  });

  it("venda direta só dá baixa no saldo do lote (não entra na rastreabilidade até o cliente)", async () => {
    const antes = (await lotesDisponiveis(rt.tenantId, [mp.MIL]))[0].saldoKg;
    expect(antes).toBe(10000 - 1400 - 400);
    const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    await expect(registrarVendaDireta(monitor, { data: hoje, materiaPrimaId: mp.MIL, modoBaixa: "LOTE", loteMateriaPrimaId: lote.MIL, clienteNome: "Sítio A", numeroNf: "500", quantidadeKg: 9000 })).rejects.toThrow(/Saldo insuficiente/);
    await expect(registrarVendaDireta(monitor, { data: hoje, materiaPrimaId: mp.MIL, modoBaixa: "LOTE", loteMateriaPrimaId: lote.SOJ, clienteNome: "Sítio A", quantidadeKg: 10 })).rejects.toThrow(/Lote sem saldo/);
    const v = await registrarVendaDireta(monitor, { data: hoje, materiaPrimaId: mp.MIL, modoBaixa: "LOTE", loteMateriaPrimaId: lote.MIL, clienteNome: "Sítio A", numeroNf: "500", quantidadeKg: 1000 });
    expect(v.numero).toBe(1);
    expect(v.lotes.map((l) => l.loteMateriaPrimaId)).toEqual([lote.MIL]);
    expect((await lotesDisponiveis(rt.tenantId, [mp.MIL]))[0].saldoKg).toBe(antes - 1000);
    const frente = await rastrearParaFrente(rt.tenantId, lote.MIL);
    expect(frente!.vendidoKg).toBe(1000);
    expect(frente!.baixasVendaDireta.map((b) => b.kg)).toEqual([1000]);
    expect(frente!.clientes.map((c) => c.cliente)).not.toContain("Sítio A");
  });

  it("FIFO baixa primeiro o lote mais antigo e passa para o seguinte", async () => {
    const novo = (await registrarRecebimento(monitor, { fornecedorId, materiaPrimaId: mp.MIL, numeroNf: "13", loteFornecedor: "LT-13", quantidadeKg: 2000, respostas: checklistOk(), fotos: [] })).lote.id;
    const antigo = (await lotesDisponiveis(rt.tenantId, [mp.MIL])).find((l) => l.id === lote.MIL)!.saldoKg;
    const v = await registrarVendaDireta(monitor, { data: new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }), materiaPrimaId: mp.MIL, modoBaixa: "FIFO", clienteNome: "Eduardo", quantidadeKg: antigo + 500 });
    expect(v.lotes.map((l) => [l.loteMateriaPrimaId, Number(l.quantidadeKg)])).toEqual([[lote.MIL, antigo], [novo, 500]]);
    await expect(registrarVendaDireta(monitor, { data: new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }), materiaPrimaId: mp.MIL, modoBaixa: "FIFO", clienteNome: "X", quantidadeKg: 1600 })).rejects.toThrow(/Saldo insuficiente/);
    // estorno devolve o saldo aos dois lotes
    await excluirControle(rt, "VENDA_DIRETA", v.id, "Venda lançada em duplicidade");
    expect((await lotesDisponiveis(rt.tenantId, [mp.MIL])).find((l) => l.id === lote.MIL)!.saldoKg).toBe(antigo);
  });

  it("o RT confere e assina os controles, inclusive os que ele mesmo lançou", async () => {
    const pend = await pendentesDeConferencia(rt.tenantId);
    expect(pend.map((p) => p.tipo)).toEqual(expect.arrayContaining(["ORDEM_DIA", "PRODUCAO", "VENDA_DIRETA"]));
    await expect(conferirControle(monitor, "ORDEM_DIA", ordemDiaId, null)).rejects.toThrow(/Somente o RT/);
    await conferirControle(rt, "ORDEM_DIA", ordemDiaId, "Sequência conforme a matriz.");
    await expect(conferirControle(rt, "ORDEM_DIA", ordemDiaId, null)).rejects.toThrow(/já foi conferido/);
  });

  it("exclusão: bloqueada se o controle já tem saídas; depois da conferência só o RT exclui", async () => {
    await expect(excluirControle(rt, "ORDEM_DIA", ordemDiaId, "Ordem montada em duplicidade")).rejects.toThrow();
    const v = await registrarVendaDireta(monitor, { data: new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }), materiaPrimaId: mp.SOJ, modoBaixa: "FIFO", clienteNome: "Sítio B", numeroNf: "501", quantidadeKg: 100 });
    await conferirControle(rt, "VENDA_DIRETA", v.id, null);
    await expect(excluirControle(monitor, "VENDA_DIRETA", v.id, "Lançada com a NF errada")).rejects.toThrow(/RT/);
    await expect(excluirControle(rt, "VENDA_DIRETA", v.id, "curto")).rejects.toThrow(/motivo/);
    const e = await excluirControle(rt, "VENDA_DIRETA", v.id, "Lançada com a NF errada");
    expect(e.estavaAssinado).toBe(true);
    const frente = await rastrearParaFrente(rt.tenantId, lote.SOJ);
    expect(frente!.vendidoKg).toBe(0);
    // excluído não volta: o banco impede desfazer
    await expect(prisma.vendaDiretaMp.update({ where: { id: v.id }, data: { excluidoEm: null } })).rejects.toThrow();
  });

  it("excluir a produção libera o item da Ordem do Dia e devolve o saldo", async () => {
    const antes = (await lotesDisponiveis(rt.tenantId, [mp.MIL]))[0].saldoKg;
    await excluirControle(monitor, "PRODUCAO", producaoId, "Batida lançada no item errado");
    expect((await lotesDisponiveis(rt.tenantId, [mp.MIL]))[0].saldoKg).toBe(antes + 1400);
    expect((await itensParaProduzir(rt.tenantId)).map((i) => i.id)).toContain(itemEq);
  });
});

describe("permissões", () => {
  it("só o Administrador acessa usuários, funcionalidades e configurações", () => {
    for (const p of ["usuarios:gerenciar", "funcionalidades:liberar", "empresa:configurar"] as const) {
      expect(pode(rt, p)).toBe(true);
      expect(pode({ ...rt, administrador: false }, p)).toBe(false);
      expect(pode(dono, p)).toBe(false);
    }
  });
  it("o Monitor preenche e assina, mas não vê nem confere os controles", () => {
    expect(pode(monitor, "operacao:registrar")).toBe(true);
    expect(pode(monitor, "controles:ver")).toBe(false);
    expect(pode(monitor, "rq:verificar")).toBe(false);
  });
});

describe("Manual de BPF anexado em PDF", () => {
  let anexoId: string;
  const pdf = async () => {
    const d = await PDFDocument.create();
    d.addPage().drawText("Manual de BPF");
    return Buffer.from(await d.save());
  };

  it("só aceita PDF, anexado pelo Administrador", async () => {
    await expect(anexarManual(dono, { titulo: "Manual", nomeArquivo: "m.pdf", conteudo: await pdf() })).rejects.toThrow(/Administrador/);
    await expect(anexarManual(rt, { titulo: "Manual", nomeArquivo: "m.txt", conteudo: Buffer.from("texto") })).rejects.toThrow(/PDF/);
    const a = await anexarManual(rt, { titulo: "Manual de BPF", nomeArquivo: "manual.pdf", conteudo: await pdf() });
    expect(a.hashPdf).toHaveLength(64);
    anexoId = a.id;
  });

  it("RT e Proprietário assinam; o PDF assinado ganha a folha de assinaturas", async () => {
    await expect(assinarManualAnexo(dono, anexoId, "RT")).rejects.toThrow(/Responsável Técnico/);
    await expect(assinarManualAnexo(rt, anexoId, "PROPRIETARIO")).rejects.toThrow(/Proprietário/);
    await assinarManualAnexo(rt, anexoId, "RT");
    await assinarManualAnexo(dono, anexoId, "PROPRIETARIO");
    await expect(assinarManualAnexo(rt, anexoId, "RT")).rejects.toThrow(/já foi assinado/);
    const r = await pdfManualAnexo(rt.tenantId, anexoId);
    expect(r!.nome).toBe("manual-assinado.pdf");
    expect((await PDFDocument.load(r!.pdf)).getPageCount()).toBe(2);
  });

  it("depois de assinado, só o RT exclui", async () => {
    await expect(excluirManualAnexo(dono, anexoId, "Versão substituída pela revisão 2")).rejects.toThrow(/somente o RT/);
    await excluirManualAnexo(rt, anexoId, "Versão substituída pela revisão 2");
    await expect(assinarManualAnexo(dono, anexoId, "PROPRIETARIO")).rejects.toThrow(/não encontrado/);
  });
});
