/**
 * Administrador da fábrica (RT): único que libera usuários e funcionalidades; funcionalidade nova chega desligada.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Ctx } from "@/lib/auth";
import { pode } from "@/lib/permissions";
import { estadoEfetivo, FUNCIONALIDADES, funcionalidadeDaRota } from "@/lib/funcionalidades";
import { alterarFuncionalidade, funcionalidadeAtiva, funcionalidadesDesligadas, painelFuncionalidades } from "@/lib/servicos/funcionalidades";

const uid = randomUUID().slice(0, 8);
let ctx: Ctx;

beforeAll(async () => {
  const tenant = await prisma.tenant.create({ data: { razaoSocial: `Admin ${uid}`, cnpj: `adm-${uid}` } });
  const user = await prisma.user.create({ data: { nome: "RT Admin", email: `adm-${uid}@teste`, senhaHash: "x" } });
  await prisma.membership.create({ data: { userId: user.id, tenantId: tenant.id, perfil: "RT", administrador: true } });
  ctx = { userId: user.id, nome: "RT Admin", tenantId: tenant.id, tenantNome: "Admin", perfil: "RT", administrador: true, ip: null };
});
afterAll(() => prisma.$disconnect());

describe("permissões do Administrador", () => {
  it("usuários e funcionalidades dependem só da marca de Administrador, não do perfil", () => {
    for (const perfil of ["CEO", "RT", "CONSULTOR", "OPERADOR", "AUDITOR"] as const) {
      expect(pode({ perfil }, "usuarios:gerenciar")).toBe(false);
      expect(pode({ perfil }, "funcionalidades:liberar")).toBe(false);
      expect(pode({ perfil, administrador: true }, "usuarios:gerenciar")).toBe(true);
    }
    expect(pode({ perfil: "RT", administrador: false }, "formula:aprovar")).toBe(true);
  });
});

describe("catálogo de funcionalidades", () => {
  it("acha a funcionalidade pela rota, inclusive subtelas e downloads", () => {
    expect(funcionalidadeDaRota("/recall/novo")?.chave).toBe("recall");
    expect(funcionalidadeDaRota("/api/manual-bpf/abc")?.chave).toBe("manual-bpf");
    expect(funcionalidadeDaRota("/recebimento")).toBeUndefined();
    expect(funcionalidadeDaRota("/recallx")).toBeUndefined();
  });

  it("sem escolha do Administrador vale o padrão; nova (padrao false) chega desligada", () => {
    expect(estadoEfetivo("recall", new Map())).toBe(true);
    expect(estadoEfetivo("recall", new Map([["recall", false]]))).toBe(false);
    FUNCIONALIDADES.push({ chave: "teste-nova", nome: "Nova", descricao: "", rotas: ["/nova"], padrao: false, desde: "2026-11" });
    try {
      expect(estadoEfetivo("teste-nova", new Map())).toBe(false);
      expect(estadoEfetivo("teste-nova", new Map([["teste-nova", true]]))).toBe(true);
    } finally {
      FUNCIONALIDADES.pop();
    }
  });

  it("chaves são únicas", () => {
    expect(new Set(FUNCIONALIDADES.map((f) => f.chave)).size).toBe(FUNCIONALIDADES.length);
  });
});

describe("liberação por fábrica", () => {
  it("desliga e religa uma funcionalidade, registra quem fez e audita", async () => {
    expect(await funcionalidadeAtiva(ctx.tenantId, "recall")).toBe(true);
    await alterarFuncionalidade(ctx, "recall", false);
    expect(await funcionalidadeAtiva(ctx.tenantId, "recall")).toBe(false);
    expect((await funcionalidadesDesligadas(ctx.tenantId)).has("recall")).toBe(true);
    const painel = await painelFuncionalidades(ctx.tenantId);
    expect(painel.find((f) => f.chave === "recall")?.escolha?.por).toBe("RT Admin");

    await alterarFuncionalidade(ctx, "recall", true);
    expect(await funcionalidadeAtiva(ctx.tenantId, "recall")).toBe(true);
    const logs = await prisma.auditLog.findMany({ where: { tenantId: ctx.tenantId, tabelaAfetada: "funcionalidadeEmpresa" }, orderBy: { createdAt: "asc" } });
    expect(logs.map((l) => l.acao)).toEqual(["FUNCIONALIDADE_DESATIVADA", "FUNCIONALIDADE_ATIVADA"]);
  });

  it("a escolha de uma fábrica não afeta outra", async () => {
    const outra = await prisma.tenant.create({ data: { razaoSocial: `Outra ${uid}`, cnpj: `out-${uid}` } });
    await alterarFuncionalidade(ctx, "dossie", false);
    expect(await funcionalidadeAtiva(outra.id, "dossie")).toBe(true);
  });

  it("recusa chave desconhecida", async () => {
    await expect(alterarFuncionalidade(ctx, "nao-existe", true)).rejects.toThrow("desconhecida");
  });
});
