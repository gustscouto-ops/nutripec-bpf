/**
 * RQ 1.3 — Qualificação e Avaliação dos Fornecedores: faltas da Entrada de MP (RQ 1.2), reprovação automática
 * com 3 faltas da mesma característica no ano, avaliação anual assinada, conferência do RT e guarda de 2 anos.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Ctx } from "@/lib/auth";
import { sincronizarCatalogo } from "@/lib/rq/sincronizar";
import { registrarRecebimento } from "@/lib/servicos/recebimento";
import { anoBrt, excluirAvaliacoesVencidas, penalidades, registrarAvaliacao, resumoDoAno, sugerirCriterios } from "@/lib/servicos/avaliacao-fornecedor";
import { conferirControle, pendentesDeConferencia } from "@/lib/servicos/controles";
import { pdfAvaliacaoFornecedor } from "@/lib/pdf/avaliacao-fornecedor";

const uid = randomUUID().slice(0, 8);
let ctx: Ctx;
let fornecedorId: string;
let materiaPrimaId: string;
const ano = anoBrt();
const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

const sim = () => ({
  veiculo_higiene: { valor: "C" }, transporte_protegido: { valor: "C" }, cor: { valor: "C" }, umidade_padrao: { valor: "C" },
  uniformidade: { valor: "C" }, sem_sujidades: { valor: "C" }, sem_pragas: { valor: "C" }, validade: { valor: "C" },
  laudo: { valor: "C" }, espaco: { valor: "C" }, registro_mapa: { valor: "C" },
});
let n = 0;
const notas = () => ({ laudo: "OTIMO", qualidade: "REGULAR", conservacao: "BOM", pontualidade: "OTIMO", veiculo: "OTIMO", umidade: "BOM" }) as const;
const entrada = (respostas: Record<string, { valor: unknown }>, dataRecebimento = hoje) =>
  registrarRecebimento(ctx, { fornecedorId, materiaPrimaId, quantidadeKg: 100, loteFornecedor: `AV-${++n}`, dataRecebimento, respostas: respostas as never, observacoes: "Falta registrada no recebimento.", fotos: [] });

beforeAll(async () => {
  await sincronizarCatalogo(prisma);
  const tenant = await prisma.tenant.create({ data: { razaoSocial: `Avaliação ${uid}`, cnpj: `aval-${uid}` } });
  const user = await prisma.user.create({ data: { nome: "RT Avaliação", email: `av-${uid}@teste`, senhaHash: "x" } });
  await prisma.membership.create({ data: { userId: user.id, tenantId: tenant.id, perfil: "RT" } });
  ctx = { userId: user.id, nome: "RT Avaliação", tenantId: tenant.id, tenantNome: "Avaliação", perfil: "RT", ip: null };
  materiaPrimaId = (await prisma.materiaPrima.create({ data: { tenantId: tenant.id, nomeComercial: "Milho", prefixoLote: "MIL", categoria: "MACROINGREDIENTE", umidadeMaxPct: 14 } })).id;
  fornecedorId = (
    await prisma.fornecedor.create({
      data: { tenantId: tenant.id, razaoSocial: "Forn Avaliado", statusQualificacao: "APROVADO", materiasPrimas: { create: [{ materiaPrimaId, homologado: true }] } },
    })
  ).id;
});

afterAll(() => prisma.$disconnect());

describe("RQ 1.3 — avaliação anual dos fornecedores", () => {
  it("falta de ano anterior não conta no ano atual", async () => {
    await entrada({ ...sim(), sem_pragas: { valor: "NC" } }, `${ano - 1}-06-10`);
    const r = await resumoDoAno(prisma, ctx.tenantId, fornecedorId, ano);
    expect(r.entradas).toBe(0);
    expect((await resumoDoAno(prisma, ctx.tenantId, fornecedorId, ano - 1)).itens.find((i) => i.id === "sem_pragas")!.faltas).toBe(1);
  });

  it("faltas de características diferentes não somam", async () => {
    const a = await entrada({ ...sim(), sem_pragas: { valor: "NC" } });
    const b = await entrada({ ...sim(), laudo: { valor: "NC" } });
    expect(a.reprovacao).toBeNull();
    expect(b.reprovacao).toBeNull();
    // umidade alta + NÃO na umidade na mesma entrada = 1 falta de umidade
    const c = await entrada({ ...sim(), umidade_padrao: { valor: "NC" }, umidade: { valor: 16 } });
    expect(c.reprovacao).toBeNull();
    const r = await resumoDoAno(prisma, ctx.tenantId, fornecedorId, ano);
    expect(r.itens.find((i) => i.id === "umidade_padrao")!.faltas).toBe(1);
    expect(r.reprovado).toBe(false);
    expect((await prisma.fornecedor.findUniqueOrThrow({ where: { id: fornecedorId } })).statusQualificacao).toBe("APROVADO");
  });

  it("3ª falta da mesma característica no ano reprova o fornecedor sozinho", async () => {
    const d = await entrada({ ...sim(), sem_pragas: { valor: "NC" } });
    expect(d.reprovacao).toBeNull();
    const e = await entrada({ ...sim(), sem_pragas: { valor: "NC" } });
    expect(e.reprovacao?.motivos).toEqual(["Ausência de pragas?"]);
    expect((await prisma.fornecedor.findUniqueOrThrow({ where: { id: fornecedorId } })).statusQualificacao).toBe("REPROVADO");
    await expect(entrada(sim())).rejects.toThrow(/não homologado/);
    const log = await prisma.auditLog.findFirst({ where: { registroId: fornecedorId, acao: "REPROVACAO_AUTOMATICA" } });
    expect(log).not.toBeNull();
  });

  it("registra a avaliação anual assinada, uma por fornecedor e ano, e o RT confere", async () => {
    const a = await registrarAvaliacao(ctx, { fornecedorId, ano, observacoes: "Reavaliar no próximo ano.", registroMapa: "SIM", criterios: notas() }, { userId: ctx.userId, nome: ctx.nome, perfil: "RT" });
    expect(a.resultado).toBe("REPROVADO");
    expect(a.numero).toBe(1);
    expect(a.entradas).toBe(5);
    expect(a.hash).toHaveLength(64);
    await expect(registrarAvaliacao(ctx, { fornecedorId, ano, registroMapa: "SIM", criterios: notas() }, { userId: ctx.userId, nome: ctx.nome, perfil: "RT" })).rejects.toThrow(/Já existe a avaliação/);
    await expect(prisma.avaliacaoFornecedor.update({ where: { id: a.id }, data: { resultado: "APROVADO" } })).rejects.toThrow();

    expect((await pendentesDeConferencia(ctx.tenantId)).some((p) => p.tipo === "AVALIACAO_FORNECEDOR" && p.id === a.id)).toBe(true);
    await conferirControle(ctx, "AVALIACAO_FORNECEDOR", a.id, "Conferido.");
    expect((await pendentesDeConferencia(ctx.tenantId)).some((p) => p.id === a.id)).toBe(false);

    const pdf = await pdfAvaliacaoFornecedor(ctx.tenantId, a.id);
    expect(pdf!.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("sugere as notas pelas faltas e exige todas marcadas", async () => {
    const r = await resumoDoAno(prisma, ctx.tenantId, fornecedorId, ano);
    const s = sugerirCriterios(r);
    expect(s.qualidade).toBe("REGULAR"); // 3 faltas de pragas
    expect(s.laudo).toBe("BOM");
    expect(s.veiculo).toBe("OTIMO");
    expect(penalidades(r.itens).length).toBe(5);
    await expect(
      registrarAvaliacao(ctx, { fornecedorId, ano: ano - 1, registroMapa: "SIM", criterios: { ...notas(), pontualidade: "" as never } }, { userId: ctx.userId, nome: ctx.nome, perfil: "RT" }),
    ).rejects.toThrow(/Pontualidade/);
  });

  it("depois de 2 anos a avaliação sai do arquivo sozinha", async () => {
    expect(await excluirAvaliacoesVencidas(new Date(), ctx.tenantId)).toBe(0);
    const daqui3Anos = new Date(Date.now() + 3 * 365 * 86400000);
    expect(await excluirAvaliacoesVencidas(daqui3Anos, ctx.tenantId)).toBe(1);
    const a = await prisma.avaliacaoFornecedor.findFirstOrThrow({ where: { tenantId: ctx.tenantId } });
    expect(a.excluidoEm).not.toBeNull();
    const marca = await prisma.controleExclusao.findUniqueOrThrow({ where: { tipo_registroId: { tipo: "AVALIACAO_FORNECEDOR", registroId: a.id } } });
    expect(marca.estavaAssinado).toBe(true);
  });
});
