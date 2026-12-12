/**
 * POP 04 — tipo de abastecimento de água: captação própria, água tratada sem reservatório e água tratada com reservatório.
 * Precisa do PostgreSQL (DATABASE_URL); sem banco, os testes são pulados.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Ctx } from "@/lib/auth";
import { sincronizarCatalogo } from "@/lib/rq/sincronizar";
import type { CampoRq } from "@/lib/rq/campos";
import { modeloEfetivo, modelosEfetivos, registrarExecucaoRq } from "@/lib/servicos/rq";
import { verificarRq } from "@/lib/servicos/verificacao";
import { abastecimentoDaEmpresa, definirAbastecimento } from "@/lib/servicos/agua";
import { anexarDocumentoRq, documentoDoRq } from "@/lib/servicos/treinamento";

const uid = randomUUID().slice(0, 8);
let rt: Ctx;
let mon: Ctx;

beforeAll(async () => {
  await sincronizarCatalogo(prisma);
  const tenant = await prisma.tenant.create({ data: { razaoSocial: `Água ${uid}`, cnpj: `agua-${uid}` } });
  const u1 = await prisma.user.create({ data: { nome: "RT Água", email: `rtag-${uid}@teste`, senhaHash: "x" } });
  const u2 = await prisma.user.create({ data: { nome: "Monitor Água", email: `moag-${uid}@teste`, senhaHash: "x" } });
  await prisma.membership.create({ data: { userId: u1.id, tenantId: tenant.id, perfil: "RT" } });
  await prisma.membership.create({ data: { userId: u2.id, tenantId: tenant.id, perfil: "MONITOR" } });
  rt = { userId: u1.id, nome: "RT Água", tenantId: tenant.id, tenantNome: "Água", perfil: "RT", ip: null };
  mon = { userId: u2.id, nome: "Monitor Água", tenantId: tenant.id, tenantNome: "Água", perfil: "MONITOR", ip: null };
});
afterAll(() => prisma.$disconnect());

const ativos = async () => (await modelosEfetivos(rt.tenantId)).filter((m) => m.codigoRq.startsWith("RQ 4.")).map((m) => m.codigoRq).sort();

describe("POP 04 — tipo de abastecimento de água", () => {
  it("começa como captação própria, com os três RQs", async () => {
    expect(await abastecimentoDaEmpresa(rt.tenantId)).toBe("PROPRIA");
    expect(await ativos()).toEqual(["RQ 4.1", "RQ 4.2", "RQ 4.3"]);
    await expect(definirAbastecimento(mon, "TRATADA")).rejects.toThrow(/Responsável Técnico/);
    await expect(definirAbastecimento({ ...rt, perfil: "CEO" }, "TRATADA")).rejects.toThrow(/Responsável Técnico/);
    await expect(definirAbastecimento(rt, "X")).rejects.toThrow(/inválido/);
  });

  it("água tratada sem reservatório: só o RQ 4.1 mensal, com a conta de água anexada antes do RT", async () => {
    await definirAbastecimento(rt, "TRATADA");
    expect(await abastecimentoDaEmpresa(rt.tenantId)).toBe("TRATADA");
    expect(await ativos()).toEqual(["RQ 4.1"]);
    const m = (await modeloEfetivo(rt.tenantId, "RQ 4.1"))!;
    expect(m).toMatchObject({ titulo: "Avaliação da Água e Ocorrências no Abastecimento", frequencia: "MENSAL" });
    const campos = m.campos as unknown as CampoRq[];
    expect(campos.find((c) => c.id === "conta_arquivada")?.anexo).toBe("CONTA_AGUA");
    const { execucao } = await registrarExecucaoRq(
      mon,
      { modeloId: m.id, referencia: null, respostas: { aspecto: { valor: "C" }, tubulacoes: { valor: "C" }, conta_arquivada: { valor: "C" } }, observacoes: null, fotos: [] },
      { monitor: { userId: mon.userId, nome: mon.nome, perfil: "MONITOR" } },
    );
    await expect(verificarRq(rt, execucao.id, "ok")).rejects.toThrow(/conta de água/);
    const a = await anexarDocumentoRq(mon, execucao.id, { conteudo: Buffer.from("%PDF-1.4\n%conta\n"), mimeType: "application/pdf" });
    expect(a.tipo).toBe("CONTA_AGUA");
    await verificarRq(rt, execucao.id, "ok");
  });

  it("água tratada com reservatório: RQ 4.1 mensal e o reservatório como RQ 4.2; volta para captação própria", async () => {
    await definirAbastecimento(rt, "TRATADA_RESERVATORIO");
    expect(await ativos()).toEqual(["RQ 4.1", "RQ 4.2"]);
    expect((await modeloEfetivo(rt.tenantId, "RQ 4.1"))!.frequencia).toBe("MENSAL");
    const r42 = (await modeloEfetivo(rt.tenantId, "RQ 4.2"))!;
    expect(r42).toMatchObject({ titulo: "Higienização do Reservatório de Água", frequencia: "SEMESTRAL" });
    expect(documentoDoRq(r42.codigoRq, r42.campos as unknown as CampoRq[])?.tipo).toBe("COMPROVANTE");
    await definirAbastecimento(rt, "PROPRIA");
    const m41 = (await modeloEfetivo(rt.tenantId, "RQ 4.1"))!;
    expect(m41).toMatchObject({ frequencia: "SEMANAL", titulo: "Monitoramento Semanal da Água (Cloro e pH)" });
    expect(await ativos()).toEqual(["RQ 4.1", "RQ 4.2", "RQ 4.3"]);
    expect((await modeloEfetivo(rt.tenantId, "RQ 4.2"))!.titulo).toBe("Análise Laboratorial da Água");
    // o histórico de revisões fica guardado
    expect(await prisma.rqModeloRevisao.count({ where: { tenantId: rt.tenantId, codigoRq: "RQ 4.1" } })).toBeGreaterThanOrEqual(2);
  });
});
