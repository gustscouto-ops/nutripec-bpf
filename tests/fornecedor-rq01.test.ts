/** POP 01 — Cadastro de Fornecedores no modelo da ficha RQ 1.1. */
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import type { Ctx } from "@/lib/auth";
import { assinaturasVigentes, excluirFicha, salvarFicha, type FichaInput } from "@/lib/servicos/fornecedor";
import { paresHomologados } from "@/lib/servicos/recebimento";
import { pdfFichasFornecedor } from "@/lib/pdf/fornecedor";
import { pendentesDeConferencia } from "@/lib/servicos/controles";

const uid = randomUUID().slice(0, 8);
const SENHA = "senha-teste";
let tenantId: string;
let rt: Ctx;
let monitor: Ctx;
let consultor: Ctx;
let milho: string;
let soja: string;

async function usuario(nome: string, perfil: Ctx["perfil"], administrador = false): Promise<Ctx> {
  const u = await prisma.user.create({ data: { nome, email: `${nome.toLowerCase()}-${uid}@teste`, senhaHash: await bcrypt.hash(SENHA, 4) } });
  await prisma.membership.create({ data: { userId: u.id, tenantId, perfil, administrador } });
  return { userId: u.id, nome, tenantId, tenantNome: "Teste", perfil, administrador, ip: null };
}

const ficha = (extra: Partial<FichaInput> = {}): FichaInput => ({
  razaoSocial: "Cerealista Teste",
  cnpj: `11.${uid}`,
  endereco: "Rua A",
  numero: "10",
  cidadeUf: "Raul Soares - MG",
  cep: "35350-000",
  email: "a@b.com",
  telefone: "(31) 3351-0000",
  situacao: "APROVADO",
  produtos: [{ materiaPrimaId: milho, registroMapa: "MG-123" }],
  ...extra,
});

beforeAll(async () => {
  tenantId = (await prisma.tenant.create({ data: { razaoSocial: `Fábrica ${uid}`, cnpj: `r3-${uid}` } })).id;
  rt = await usuario("Rt", "RT", true);
  monitor = await usuario("Monitor", "MONITOR");
  consultor = await usuario("Dono", "CEO"); // Proprietário / Responsável Legal
  milho = (await prisma.materiaPrima.create({ data: { tenantId, nomeComercial: "Milho", prefixoLote: "MIL", categoria: "MACROINGREDIENTE" } })).id;
  soja = (await prisma.materiaPrima.create({ data: { tenantId, nomeComercial: "Soja", prefixoLote: "SOJ", categoria: "MACROINGREDIENTE" } })).id;
});

describe("Ficha RQ 1.1", () => {
  it("o Monitor preenche e assina a ficha; o Auditor não", async () => {
    const auditor = await usuario("Auditor", "AUDITOR");
    await expect(salvarFicha(auditor, null, ficha({ cnpj: "x0" }))).rejects.toThrow(/não preenche/);
    const f = await salvarFicha(monitor, null, ficha({ razaoSocial: "Feita pelo Monitor", cnpj: "x0" }), [{ papel: "MONITORADO", userId: monitor.userId, senha: SENHA }]);
    expect(f.razaoSocial).toBe("Feita pelo Monitor");
  });


  it("gera o código em sequência e guarda o registro no MAPA por produto", async () => {
    const a = await salvarFicha(consultor, null, ficha());
    const b = await salvarFicha(consultor, null, ficha({ razaoSocial: "Sem CNPJ", cnpj: "", produtos: [{ materiaPrimaId: soja, registroMapa: null }] }));
    expect(b.codigo).toBe((a.codigo ?? 0) + 1);
    expect(b.cnpj).toBeNull();
    expect(a.materiasPrimas[0]).toMatchObject({ materiaPrimaId: milho, registroMapa: "MG-123", homologado: true });
    // homologado: libera a entrada de MP
    const pares = await paresHomologados(tenantId);
    expect(pares.some((p) => p.fornecedorId === a.id && p.materiaPrimaId === milho)).toBe(true);
  });

  it("valida linhas de produto, CNPJ repetido e limite de 11 linhas", async () => {
    await expect(salvarFicha(consultor, null, ficha({ razaoSocial: "Outra" }))).rejects.toThrow(/com este CNPJ/);
    await expect(salvarFicha(consultor, null, ficha({ cnpj: "x1", produtos: [{ materiaPrimaId: milho }, { materiaPrimaId: milho }] }))).rejects.toThrow(/duas linhas/);
    const muitas = Array.from({ length: 12 }, (_, i) => ({ materiaPrimaId: `x${i}` }));
    await expect(salvarFicha(consultor, null, ficha({ cnpj: "x2", produtos: muitas }))).rejects.toThrow(/11 linhas/);
  });

  it("assinatura dupla: Monitorado por e Verificado por (só o RT); senha errada não salva nada", async () => {
    await expect(
      salvarFicha(consultor, null, ficha({ cnpj: "x3" }), [{ papel: "MONITORADO", userId: monitor.userId, senha: "errada" }]),
    ).rejects.toThrow(/Senha incorreta/);
    expect(await prisma.fornecedor.count({ where: { tenantId, cnpj: "x3" } })).toBe(0);
    await expect(
      salvarFicha(consultor, null, ficha({ cnpj: "x3" }), [{ papel: "VERIFICADO", userId: monitor.userId, senha: SENHA }]),
    ).rejects.toThrow(/Responsável Técnico/);

    // o RT não assina junto com o cadastro: só depois que o Monitor assinar e salvar
    await expect(
      salvarFicha(consultor, null, ficha({ cnpj: "x3" }), [
        { papel: "MONITORADO", userId: monitor.userId, senha: SENHA },
        { papel: "VERIFICADO", userId: rt.userId, senha: SENHA },
      ]),
    ).rejects.toThrow(/depois que o Monitor/);
    const f = await salvarFicha(consultor, null, ficha({ cnpj: "x3" }), [{ papel: "MONITORADO", userId: monitor.userId, senha: SENHA }]);
    expect((await pendentesDeConferencia(tenantId)).some((p) => p.tipo === "FORNECEDOR" && p.id === f.id)).toBe(true);
    // o RT confere e assina como verificador
    await salvarFicha(monitor, f.id, null, [{ papel: "VERIFICADO", userId: rt.userId, senha: SENHA }]);
    expect((await pendentesDeConferencia(tenantId)).some((p) => p.id === f.id)).toBe(false);
    let atual = await prisma.fornecedor.findUniqueOrThrow({ where: { id: f.id }, include: { assinaturas: true } });
    let v = assinaturasVigentes(atual, atual.assinaturas);
    expect(v.monitorado?.nome).toBe("Monitor");
    expect(v.verificado?.nome).toBe("Rt");
    await expect(salvarFicha(rt, f.id, null, [{ papel: "VERIFICADO", userId: rt.userId, senha: SENHA }])).rejects.toThrow(/já foi assinada/);

    // salvar sem mudar nada mantém as assinaturas; depois do RT, só o RT altera, e alterar abre nova revisão sem assinaturas
    await salvarFicha(monitor, f.id, ficha({ cnpj: "x3" }));
    expect((await prisma.fornecedor.findUniqueOrThrow({ where: { id: f.id } })).revisao).toBe(1);
    await expect(salvarFicha(monitor, f.id, ficha({ cnpj: "x3", telefone: "(31) 9999-0000" }))).rejects.toThrow(/somente o RT pode alterar/);
    await salvarFicha(rt, f.id, ficha({ cnpj: "x3", telefone: "(31) 9999-0000" }));
    atual = await prisma.fornecedor.findUniqueOrThrow({ where: { id: f.id }, include: { assinaturas: true } });
    v = assinaturasVigentes(atual, atual.assinaturas);
    expect(atual.revisao).toBe(2);
    expect(v.monitorado).toBeNull();
    expect(atual.assinaturas).toHaveLength(2); // as antigas continuam guardadas
    await expect(prisma.fornecedorAssinatura.deleteMany({ where: { fornecedorId: f.id } })).rejects.toThrow();
  });

  it("exclusão manual: arquiva, sai da entrada de MP e, depois da assinatura do RT, só o RT exclui", async () => {
    const f = await salvarFicha(consultor, null, ficha({ cnpj: "x4", produtos: [{ materiaPrimaId: soja, registroMapa: "R" }] }), [
      { papel: "MONITORADO", userId: monitor.userId, senha: SENHA },
    ]);
    await salvarFicha(rt, f.id, null, [{ papel: "VERIFICADO", userId: rt.userId, senha: SENHA }]);
    await expect(excluirFicha(consultor, f.id, "não compramos mais")).rejects.toThrow(/somente o RT/);
    await expect(excluirFicha(rt, f.id, "curto")).rejects.toThrow(/motivo/);
    await excluirFicha(rt, f.id, "fornecedor encerrou as atividades");
    const atual = await prisma.fornecedor.findUniqueOrThrow({ where: { id: f.id } });
    expect(atual.excluidoEm).not.toBeNull();
    expect((await paresHomologados(tenantId)).some((p) => p.fornecedorId === f.id)).toBe(false);
    expect(await prisma.controleExclusao.findUnique({ where: { tipo_registroId: { tipo: "FORNECEDOR", registroId: f.id } } })).toMatchObject({ estavaAssinado: true });
    await expect(prisma.fornecedor.delete({ where: { id: f.id } })).rejects.toThrow();
  });

  it("gera o PDF de uma ficha, de todas e a ficha em branco", async () => {
    const f = await prisma.fornecedor.findFirstOrThrow({ where: { tenantId, excluidoEm: null } });
    for (const ids of [[f.id], null, []]) {
      const pdf = await pdfFichasFornecedor(tenantId, ids);
      expect(pdf?.subarray(0, 5).toString()).toBe("%PDF-");
    }
  });
});
