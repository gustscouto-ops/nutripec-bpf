/**
 * RQ 1.2 — Controle de Entrada de Matéria-Prima (Registro 02): campos da ficha, NÃO descrito em Observações,
 * Monitorado por escolhido e exclusão automática após o prazo de guarda de 2 anos.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Ctx } from "@/lib/auth";
import { sincronizarCatalogo } from "@/lib/rq/sincronizar";
import { arquivadoAte, excluirEntradasVencidas, registrarRecebimento, saldosLotes } from "@/lib/servicos/recebimento";

const uid = randomUUID().slice(0, 8);
let ctx: Ctx;
let fornecedorId: string;
let materiaPrimaId: string;

const sim = () => ({
  veiculo_higiene: { valor: "C" }, transporte_protegido: { valor: "C" }, cor: { valor: "C" }, umidade_padrao: { valor: "C" },
  uniformidade: { valor: "C" }, sem_sujidades: { valor: "C" }, sem_pragas: { valor: "C" }, validade: { valor: "C" },
  laudo: { valor: "C" }, espaco: { valor: "C" }, registro_mapa: { valor: "C" },
});
const base = () => ({ fornecedorId, materiaPrimaId, quantidadeKg: 1000, respostas: sim(), fotos: [] });

beforeAll(async () => {
  await sincronizarCatalogo(prisma);
  const tenant = await prisma.tenant.create({ data: { razaoSocial: `Entrada ${uid}`, cnpj: `entrada-${uid}` } });
  const user = await prisma.user.create({ data: { nome: "Monitor Teste", email: `m-${uid}@teste`, senhaHash: "x" } });
  await prisma.membership.create({ data: { userId: user.id, tenantId: tenant.id, perfil: "MONITOR" } });
  ctx = { userId: user.id, nome: "Monitor Teste", tenantId: tenant.id, tenantNome: "Entrada", perfil: "MONITOR", ip: null };
  materiaPrimaId = (await prisma.materiaPrima.create({ data: { tenantId: tenant.id, nomeComercial: "Milho", prefixoLote: "MIL", categoria: "MACROINGREDIENTE", umidadeMaxPct: 14 } })).id;
  fornecedorId = (
    await prisma.fornecedor.create({
      data: { tenantId: tenant.id, razaoSocial: "Forn", statusQualificacao: "APROVADO", materiasPrimas: { create: [{ materiaPrimaId, homologado: true }] } },
    })
  ).id;
});

afterAll(() => prisma.$disconnect());

describe("Entrada de MP (Registro 02)", () => {
  it("registra sem NF, com tipo, data informada e umidade opcional", async () => {
    const { execucao, lote } = await registrarRecebimento(ctx, { ...base(), loteFornecedor: "lt-1", dataRecebimento: "2026-11-20", tipo: "ENSACADO" });
    const c = execucao.cabecalho as { tipo: string; dataRecebimento: string; numeroNf: string };
    expect(c.tipo).toBe("ENSACADO");
    expect(c.dataRecebimento).toBe("2026-11-20");
    expect(c.numeroNf).toBe("");
    expect(lote.status).toBe("LIBERADO");
    expect(lote.dataRecebimento.toISOString()).toBe("2026-11-20T15:00:00.000Z");
    expect(arquivadoAte(lote.dataRecebimento).getUTCFullYear()).toBe(2028);
  });

  it("guarda até 5 fotos da entrada", async () => {
    const jpg = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");
    const foto = (descricao: string) => ({ conteudo: jpg, mimeType: "image/jpeg", descricao });
    const { execucao } = await registrarRecebimento(ctx, { ...base(), loteFornecedor: "LT-FOTO", fotos: [foto("Carga"), foto("Nota fiscal")] });
    expect((await prisma.rqExecucaoFoto.findMany({ where: { rqExecucaoId: execucao.id } })).map((f) => f.descricao).sort()).toEqual(["Carga", "Nota fiscal"]);
    await expect(registrarRecebimento(ctx, { ...base(), loteFornecedor: "LT-FOTO2", fotos: Array.from({ length: 6 }, (_, i) => foto(String(i))) })).rejects.toThrow(/no máximo 5 fotos/);
  });

  it("recusa tipo fora da lista e data futura", async () => {
    await expect(registrarRecebimento(ctx, { ...base(), loteFornecedor: "LT-2", tipo: "CAIXA" as never })).rejects.toThrow(/Ensacado ou A granel/);
    await expect(registrarRecebimento(ctx, { ...base(), loteFornecedor: "LT-2", dataRecebimento: "2999-01-01" })).rejects.toThrow(/futura/);
  });

  it("item com NÃO exige Observações e põe o lote em quarentena", async () => {
    const respostas = { ...sim(), sem_pragas: { valor: "NC" } };
    await expect(registrarRecebimento(ctx, { ...base(), loteFornecedor: "LT-3", respostas })).rejects.toThrow(/Observações/);
    const { lote, ncs } = await registrarRecebimento(ctx, { ...base(), loteFornecedor: "LT-3", respostas, observacoes: "Carunchos na parte de cima da carga." });
    expect(lote.status).toBe("QUARENTENA");
    expect(ncs.length).toBe(1);
  });

  it("umidade acima do limite também é NÃO", async () => {
    const { lote } = await registrarRecebimento(ctx, { ...base(), loteFornecedor: "LT-4", respostas: { ...sim(), umidade: { valor: 16 } }, observacoes: "Umidade 16%, segregado." });
    expect(lote.status).toBe("QUARENTENA");
  });

  it("umidade aceita N.A e guarda placa / motorista", async () => {
    const { execucao, lote } = await registrarRecebimento(ctx, {
      ...base(), loteFornecedor: "LT-NA", respostas: { ...sim(), umidade: { valor: "NA" } }, placaVeiculo: "abc1d23", motorista: "José",
    });
    expect(lote.status).toBe("LIBERADO");
    expect((execucao.respostas as Record<string, { valor: unknown }>).umidade.valor).toBe("NA");
    const c = execucao.cabecalho as { placaVeiculo: string; motorista: string };
    expect(c.placaVeiculo).toBe("ABC1D23");
    expect(c.motorista).toBe("José");
  });

  it("Monitorado por pode ser outra pessoa (que digitou a própria senha)", async () => {
    const { execucao } = await registrarRecebimento(ctx, { ...base(), loteFornecedor: "LT-5" }, { userId: "outro-id", nome: "Maria Monitora", perfil: "MONITOR" });
    expect(execucao.nomeAssinatura).toBe("Maria Monitora");
    expect(execucao.userIdAssinatura).toBe("outro-id");
  });

  it("depois de 2 anos, exclui sozinho só as entradas sem saldo", async () => {
    const zerado = (await registrarRecebimento(ctx, { ...base(), loteFornecedor: "LT-ZERO", quantidadeKg: 500 })).lote;
    const venda = await prisma.vendaDiretaMp.create({
      data: {
        tenantId: ctx.tenantId, numero: 1, data: "2026-12-01", materiaPrimaId, modoBaixa: "LOTE", clienteNome: "Cliente", quantidadeKg: 500,
        userId: ctx.userId, userNome: ctx.nome, perfil: "MONITOR", hash: "h", lotes: { create: [{ loteMateriaPrimaId: zerado.id, quantidadeKg: 500 }] },
      },
    });
    expect(venda.id).toBeTruthy();
    expect((await saldosLotes(ctx.tenantId, [zerado.id])).get(zerado.id)).toBe(500);

    // antes do prazo: nada sai
    expect(await excluirEntradasVencidas(new Date(), ctx.tenantId)).toEqual([]);

    const daqui3Anos = new Date(Date.now() + 3 * 365 * 86400000);
    const excluidos = await excluirEntradasVencidas(daqui3Anos, ctx.tenantId);
    expect(excluidos.map((e) => e.codigo)).toEqual(["LT-ZERO"]);
    const l = await prisma.loteMateriaPrima.findUniqueOrThrow({ where: { id: zerado.id }, include: { rqExecucao: true } });
    expect(l.excluidoEm).not.toBeNull();
    expect(l.rqExecucao?.excluidoEm).not.toBeNull();
    const marca = await prisma.controleExclusao.findUniqueOrThrow({ where: { tipo_registroId: { tipo: "ENTRADA_MP", registroId: zerado.id } } });
    expect(marca.perfil).toBeNull();
    expect(marca.motivo).toMatch(/Prazo de guarda de 2 anos/);
    // os lotes com saldo continuam no arquivo
    expect(await prisma.loteMateriaPrima.count({ where: { tenantId: ctx.tenantId, excluidoEm: null } })).toBeGreaterThan(0);
  });
});
