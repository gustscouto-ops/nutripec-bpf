/**
 * POP 05: PL 01 Matriz de Sensibilidade (só o RT edita), tipos de flushing (FLBO/FLFR/FLBZ) e
 * RQ 5.1 Montagem da Ordem de Produção do Dia (batidas, sacaria, lote automático, flushing pela matriz, guarda de 2 anos).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Ctx } from "@/lib/auth";
import { sincronizarCatalogo } from "@/lib/rq/sincronizar";
import { aprovarFormula, definirGrupoSensibilidade, salvarProduto } from "@/lib/servicos/formula";
import { celulaVermelha, matrizDaEmpresa, salvarMatriz, salvarTipoFlushing, tiposFlushing } from "@/lib/servicos/matriz";
import { criarOrdemDia, excluirOrdensDiaVencidas, ordemDiaArquivadaAte, registrarFlushingReal } from "@/lib/servicos/ordem-dia";
import { conferirControle } from "@/lib/servicos/controles";
import { pdfMatriz } from "@/lib/pdf/matriz";
import { pdfOrdemDia } from "@/lib/pdf/ordem-dia";

const uid = randomUUID().slice(0, 8);
let rt: Ctx;
let monitor: Ctx;
const prod: Record<string, string> = {};

async function usuario(tenantId: string, nome: string, perfil: Ctx["perfil"]): Promise<Ctx> {
  const u = await prisma.user.create({ data: { nome, email: `${nome.toLowerCase()}-pl-${uid}@teste`, senhaHash: "x" } });
  await prisma.membership.create({ data: { userId: u.id, tenantId, perfil } });
  return { userId: u.id, nome, tenantId, tenantNome: "Teste", perfil, administrador: false, ip: null };
}

beforeAll(async () => {
  await sincronizarCatalogo(prisma);
  const t = await prisma.tenant.create({ data: { razaoSocial: `Fábrica PL ${uid}`, cnpj: `pl-${uid}` } });
  rt = await usuario(t.id, "Rt", "RT");
  monitor = await usuario(t.id, "Monitor", "MONITOR");
  const mil = await prisma.materiaPrima.create({ data: { tenantId: t.id, nomeComercial: "Milho", prefixoLote: "MIL", categoria: "MACROINGREDIENTE" } });
  for (const [codigo, batelada, sacaria] of [["FRA1", 1000, 25], ["BEZ2", 500, 30], ["BOV3", 2000, 40]] as const) {
    const p = await salvarProduto(rt, null, { codigo, nome: `Ração ${codigo}`, pesoSacariaKg: sacaria, tamanhoBateladaKg: batelada, niveisGarantia: [], base: "percentual", itens: [{ materiaPrimaId: mil.id, percentual: 100 }] });
    await aprovarFormula(rt, p.id);
    prod[codigo] = p.id;
  }
});

describe("PL 01 · Matriz de Sensibilidade", () => {
  it("cria os tipos de flushing padrão e valida o código", async () => {
    const tipos = await tiposFlushing(rt.tenantId);
    expect(tipos.map((t) => t.codigo).sort()).toEqual(["FLBO", "FLBZ", "FLFR"]);
    await expect(salvarTipoFlushing(rt, { nome: "Outro", codigo: "F1" })).rejects.toThrow(/2 a 6 letras/);
    await expect(salvarTipoFlushing(rt, { nome: "Repetido", codigo: "FLBO" })).rejects.toThrow(/já é/);
    await expect(salvarTipoFlushing(monitor, { nome: "Suínos", codigo: "FLSU" })).rejects.toThrow();
    expect((await salvarTipoFlushing(rt, { nome: "Flushing Suínos", codigo: "flsu" })).codigo).toBe("FLSU");
  });

  it("só o RT edita a matriz e cada gravação vira uma revisão", async () => {
    const tipos = await tiposFlushing(rt.tenantId);
    const id = (c: string) => tipos.find((t) => t.codigo === c)!.id;
    const entrada = [
      { produtoId: prod.FRA1, grupo: 1, tipoFlushingId: id("FLFR") },
      { produtoId: prod.BEZ2, grupo: 2, tipoFlushingId: id("FLBZ") },
      { produtoId: prod.BOV3, grupo: 3, tipoFlushingId: id("FLBO") },
    ];
    await expect(salvarMatriz(monitor, entrada)).rejects.toThrow();
    await salvarMatriz(rt, entrada, "Implantação");
    await salvarMatriz(rt, entrada, "Revisão");
    const m = await matrizDaEmpresa(rt.tenantId);
    expect(m.revisao?.revisao).toBe(2);
    expect(m.itens.map((i) => [i.codigo, i.grupo, i.ordem])).toEqual([["FRA1", 1, 1], ["BEZ2", 2, 2], ["BOV3", 3, 3]]);
    expect(m.itens[2].flushing).toBe("Flushing Bovinos (FLBO)");
    await expect(prisma.plMatrizRevisao.update({ where: { id: m.revisao!.id }, data: { motivo: "x" } })).rejects.toThrow();
  });

  it("célula vermelha quando o grupo da linha é maior que o da coluna", () => {
    expect(celulaVermelha(3, 1)).toBe(true);
    expect(celulaVermelha(1, 3)).toBe(false);
    expect(celulaVermelha(2, 2)).toBe(false);
  });

  it("o grupo do produto só muda pelo RT", async () => {
    await expect(definirGrupoSensibilidade(monitor, prod.FRA1, 2)).rejects.toThrow(/Responsável Técnico/);
  });

  it("gera o PDF do PL 01", async () => {
    const pdf = await pdfMatriz(rt.tenantId);
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  });
});

describe("RQ 5.1 · Montagem da Ordem de Produção do Dia", () => {
  it("calcula total pelas batidas, sacos pela sacaria e o lote do flushing pelo tipo do produto anterior", async () => {
    const o = await criarOrdemDia(
      rt,
      {
        data: "2026-11-19",
        ultimaRacaoAnteriorId: prod.BEZ2,
        itens: [
          { produtoId: prod.FRA1, batidas: 2, fubaKg: 320 },
          { produtoId: prod.BOV3, batidas: 1.5, sacariaKg: 50 },
          { produtoId: prod.BEZ2, batidas: 4 },
        ],
      },
      new Date(),
      { monitor: { userId: monitor.userId, nome: monitor.nome, perfil: monitor.perfil } },
    );
    expect(o.userId).toBe(monitor.userId);
    const [fra, bov, bez] = o.itens.sort((a, b) => a.sequencia - b.sequencia);
    expect(Number(fra.quantidadeKg)).toBe(2000);
    expect(Number(fra.sacos)).toBe(80);
    // nº da ordem conta o flushing: 1 flushing, 2 FRA1, 3 BOV3, 4 flushing, 5 BEZ2
    expect([fra.numeroFlushing, fra.numeroOrdem, bov.numeroFlushing, bov.numeroOrdem, bez.numeroFlushing, bez.numeroOrdem]).toEqual([1, 2, null, 3, 4, 5]);
    expect(fra.loteFlushing).toBe("FLBZ-01-191126");
    expect(Number(fra.fubaKg)).toBe(320);
    expect(Number(bez.fubaKg)).toBe(300);
    expect(fra.tipoFlushingNome).toBe("Flushing Bezerros");
    expect(Number(bov.quantidadeKg)).toBe(3000);
    expect(Number(bov.sacos)).toBe(60);
    expect(bov.limpezaPrevia).toBe(false);
    expect(bez.limpezaPrevia).toBe(true);
    expect(bez.loteFlushing).toBe("FLBO-04-191126");
    expect(bez.tipoFlushingCodigo).toBe("FLBO");

    const pdf = await pdfOrdemDia(rt.tenantId, o.id);
    expect(pdf!.subarray(0, 4).toString()).toBe("%PDF");

    // kg realmente usado no flushing: registrado depois, só até o RT verificar; o resto do item não muda
    await expect(registrarFlushingReal(monitor, bov.id, 350)).rejects.toThrow(/não encontrado/);
    await registrarFlushingReal(monitor, bez.id, 342.5);
    expect(Number((await prisma.ordemDiaItem.findUniqueOrThrow({ where: { id: bez.id } })).fubaRealKg)).toBe(342.5);
    await expect(prisma.ordemDiaItem.update({ where: { id: bez.id }, data: { fubaKg: 1 } })).rejects.toThrow();
    await conferirControle(rt, "ORDEM_DIA", o.id);
    await expect(registrarFlushingReal(monitor, bez.id, 360)).rejects.toThrow(/verificada/);
  });

  it("exige o nº de batidas", async () => {
    await expect(criarOrdemDia(rt, { data: "2026-11-20", itens: [{ produtoId: prod.FRA1 }] })).rejects.toThrow(/batidas/);
  });

  it("guarda 2 anos e exclui automaticamente depois", async () => {
    expect(ordemDiaArquivadaAte("2026-11-19")).toBe("2028-11-19");
    const antiga = await criarOrdemDia(rt, { data: "2024-01-10", itens: [{ produtoId: prod.FRA1, batidas: 1 }] });
    await excluirOrdensDiaVencidas(new Date("2026-12-12T12:00:00-03:00"));
    const o = await prisma.ordemDia.findUniqueOrThrow({ where: { id: antiga.id } });
    expect(o.excluidoEm).not.toBeNull();
    const reg = await prisma.controleExclusao.findFirst({ where: { tipo: "ORDEM_DIA", registroId: antiga.id } });
    expect(reg?.nome).toBe("Sistema (prazo de guarda)");
  });
});
