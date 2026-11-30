/**
 * Várias empresas no mesmo app: cada uma isolada das outras, e em cada empresa só o Administrador/RT
 * vê, assina e confere os controles; os demais usuários só lançam os dados.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { Perfil } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { Ctx } from "@/lib/auth";
import { atualizarAuditado } from "@/lib/audit";
import { pode } from "@/lib/permissions";
import { sincronizarCatalogo } from "@/lib/rq/sincronizar";
import { modeloEfetivo, registrarExecucaoRq } from "@/lib/servicos/rq";
import { verificarRq } from "@/lib/servicos/verificacao";
import { cadastrarEmpresa, formatarCnpj, podeCadastrarEmpresa } from "@/lib/servicos/empresas";
import type { CampoRq } from "@/lib/rq/campos";

const uid = randomUUID().replace(/\D/g, "").padEnd(12, "7").slice(0, 12);
const cnpj = (n: number) => `${uid}${String(n).padStart(2, "0")}`; // 14 números, único por execução
const AGORA = new Date("2026-10-07T13:00:00Z");

async function usuario(tenantId: string, nome: string, perfil: Perfil, administrador = false): Promise<Ctx> {
  const user = await prisma.user.create({ data: { nome, email: `${nome.replace(/\W/g, "")}-${uid}@teste`, senhaHash: "x" } });
  await prisma.membership.create({ data: { userId: user.id, tenantId, perfil, administrador } });
  return { userId: user.id, nome, tenantId, tenantNome: "Fábrica", perfil, administrador, ip: null };
}

let rt: Ctx;
beforeAll(async () => {
  await sincronizarCatalogo(prisma);
  const tenant = await prisma.tenant.create({ data: { razaoSocial: `Fábrica A ${uid}`, cnpj: formatarCnpj(cnpj(1)) } });
  rt = await usuario(tenant.id, "RT Multi", "RT", true);
});
afterAll(() => prisma.$disconnect());

describe("quem vê, assina e confere os controles", () => {
  it("Administrador ou RT vê e assina; os demais só lançam", () => {
    for (const perfil of ["RT", "CEO", "CONSULTOR", "OPERADOR"] as const) {
      expect(pode({ perfil, administrador: true }, "controles:ver")).toBe(true);
      expect(pode({ perfil, administrador: true }, "rq:verificar")).toBe(true);
    }
    expect(pode({ perfil: "RT" }, "rq:verificar")).toBe(true);
    for (const perfil of ["CEO", "CONSULTOR", "OPERADOR"] as const) {
      expect(pode({ perfil }, "controles:ver")).toBe(false);
      expect(pode({ perfil }, "rq:verificar")).toBe(false);
      expect(pode({ perfil }, "lote:decidir")).toBe(false);
      expect(pode({ perfil }, "nc:encerrar")).toBe(false);
      expect(pode({ perfil }, "operacao:registrar")).toBe(true);
    }
  });

  it("o Auditor Fiscal só lê: vê os controles mas não lança, não assina nem confere", () => {
    expect(pode({ perfil: "AUDITOR" }, "controles:ver")).toBe(true);
    expect(pode({ perfil: "AUDITOR" }, "rq:verificar")).toBe(false);
    expect(pode({ perfil: "AUDITOR" }, "operacao:registrar")).toBe(false);
  });

  it("o operador lança o RQ e só o Administrador/RT confere e assina a verificação", async () => {
    const operador = await usuario(rt.tenantId, "Operador Um", "OPERADOR");
    const consultor = await usuario(rt.tenantId, "Consultor Sem Marca", "CONSULTOR");
    const m = (await modeloEfetivo(rt.tenantId, "RQ 6.3"))!;
    const respostas = Object.fromEntries((m.campos as CampoRq[]).map((c) => [c.id, { valor: c.tipo === "numerico" ? 0.1 : "Peso padrão 20 kg" }]));
    const { execucao } = await registrarExecucaoRq(operador, { modeloId: m.id, respostas, fotos: [] }, { agora: AGORA });
    await expect(verificarRq(operador, execucao.id)).rejects.toThrow(/Administrador\/RT/);
    await expect(verificarRq(consultor, execucao.id)).rejects.toThrow(/Administrador\/RT/);
    const v = await verificarRq(rt, execucao.id, "Conferido.");
    expect(v.nome).toBe("RT Multi");
  });
});

describe("cadastro de várias empresas", () => {
  it("só o Administrador de alguma fábrica cadastra outra", async () => {
    const operador = await usuario(rt.tenantId, "Operador Dois", "OPERADOR");
    expect(await podeCadastrarEmpresa(operador.userId)).toBe(false);
    await expect(cadastrarEmpresa(operador, { razaoSocial: "Não pode Ltda", cnpj: cnpj(9) })).rejects.toThrow(/Administrador\/RT/);
    expect(await podeCadastrarEmpresa(rt.userId)).toBe(true);
  });

  it("cria a empresa nova com quem cadastrou como Administrador, e recusa CNPJ repetido", async () => {
    const nova = await cadastrarEmpresa(rt, { razaoSocial: `Fábrica B ${uid}`, cnpj: cnpj(2), cidadeUf: "Uberaba/MG" });
    expect(nova.cnpj).toBe(formatarCnpj(cnpj(2)));
    const vinculo = await prisma.membership.findUnique({ where: { userId_tenantId: { userId: rt.userId, tenantId: nova.id } } });
    expect(vinculo).toMatchObject({ perfil: "RT", administrador: true, ativo: true });
    await expect(cadastrarEmpresa(rt, { razaoSocial: "Repetida", cnpj: formatarCnpj(cnpj(2)) })).rejects.toThrow(/Já existe/);
    await expect(cadastrarEmpresa(rt, { razaoSocial: "Curto", cnpj: "123" })).rejects.toThrow(/14 números/);
    const log = await prisma.auditLog.findFirst({ where: { tenantId: nova.id, tabelaAfetada: "tenant", acao: "CREATE" } });
    expect(log?.userId).toBe(rt.userId);
  });

  it("uma empresa não vê nem altera os controles e cadastros da outra", async () => {
    const outra = await cadastrarEmpresa(rt, { razaoSocial: `Fábrica C ${uid}`, cnpj: cnpj(3) });
    const rtOutra: Ctx = { ...rt, tenantId: outra.id, tenantNome: "C" };
    // controle lançado na fábrica A
    const operador = await usuario(rt.tenantId, "Operador Tres", "OPERADOR");
    const m = (await modeloEfetivo(rt.tenantId, "RQ 6.3"))!;
    const respostas = Object.fromEntries((m.campos as CampoRq[]).map((c) => [c.id, { valor: c.tipo === "numerico" ? 0.1 : "20 kg" }]));
    const { execucao } = await registrarExecucaoRq(operador, { modeloId: m.id, referencia: "2026-09-30", respostas, fotos: [] }, { agora: AGORA });
    // mesmo sendo RT/Administrador nas duas, na fábrica C não enxerga nem confere o RQ da A
    expect(await prisma.rqExecucao.count({ where: { tenantId: outra.id } })).toBe(0);
    await expect(verificarRq(rtOutra, execucao.id)).rejects.toThrow(/não encontrado/);
    // nem altera cadastro da A pela trilha auditada
    const fornecedor = await prisma.fornecedor.create({ data: { tenantId: rt.tenantId, razaoSocial: "Fornecedor A", cnpj: `f-${uid}` } });
    await expect(prisma.$transaction((tx) => atualizarAuditado(tx, rtOutra, "fornecedor", fornecedor.id, { razaoSocial: "invadido" }))).rejects.toThrow(/não encontrado/);
    await expect(prisma.$transaction((tx) => atualizarAuditado(tx, rtOutra, "tenant", rt.tenantId, { razaoSocial: "invadido" }))).rejects.toThrow(/não encontrado/);
    expect((await prisma.fornecedor.findUniqueOrThrow({ where: { id: fornecedor.id } })).razaoSocial).toBe("Fornecedor A");
  });
});
