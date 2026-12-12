/**
 * POP 03 · RQ 3.2 — Ficha de Controle de EPI e Uniformes e cadastro de colaboradores.
 * Precisa do PostgreSQL (DATABASE_URL); sem banco, os testes são pulados.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Ctx } from "@/lib/auth";
import { sincronizarCatalogo } from "@/lib/rq/sincronizar";
import { modeloEfetivo } from "@/lib/servicos/rq";
import { anexarFichaAssinada, corrigirFichaEpi, excluirColaborador, excluirFichasEpiVencidas, registrarFichaEpi, salvarColaborador } from "@/lib/servicos/epi";
import { conferirControle, contarPendentesConferencia, pendentesDeConferencia } from "@/lib/servicos/controles";
import { liberarParaCorrecao } from "@/lib/servicos/correcao";
import { pdfFichaEpi } from "@/lib/pdf/ficha-epi";
import { gruposAutoControles } from "@/lib/menu";

const uid = randomUUID().slice(0, 8);
let rt: Ctx;
let mon: Ctx;
let monitor: { userId: string; nome: string; perfil: Ctx["perfil"] };
const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const itens = () => [
  { motivo: "Admissão", quantidade: 2, data: hoje, tipo: "EPI", equipamento: "Protetor auricular tipo plug", ca: "5745" },
  { motivo: "Admissão", quantidade: 3, data: hoje, tipo: "UNIFORME", equipamento: "Camisa", ca: null },
];
const pdfMinimo = Buffer.from("%PDF-1.4\n%assinado\n");

beforeAll(async () => {
  await sincronizarCatalogo(prisma);
  const tenant = await prisma.tenant.create({ data: { razaoSocial: `RH Nutrição ${uid}`, cnpj: `epi-${uid}`, cidadeUf: "Montanha/ES" } });
  const u1 = await prisma.user.create({ data: { nome: "RT EPI", email: `rtepi-${uid}@teste`, senhaHash: "x" } });
  const u2 = await prisma.user.create({ data: { nome: "Monitor EPI", email: `moepi-${uid}@teste`, senhaHash: "x" } });
  await prisma.membership.create({ data: { userId: u1.id, tenantId: tenant.id, perfil: "RT" } });
  await prisma.membership.create({ data: { userId: u2.id, tenantId: tenant.id, perfil: "MONITOR" } });
  rt = { userId: u1.id, nome: "RT EPI", tenantId: tenant.id, tenantNome: "EPI", perfil: "RT", ip: null };
  mon = { userId: u2.id, nome: "Monitor EPI", tenantId: tenant.id, tenantNome: "EPI", perfil: "MONITOR", ip: null };
  monitor = { userId: u2.id, nome: "Monitor EPI", perfil: "MONITOR" };
});

afterAll(() => prisma.$disconnect());

describe("Cadastro de colaboradores", () => {
  it("cadastra, recusa nome repetido, edita e exclui com motivo sem apagar", async () => {
    const c = await salvarColaborador(mon, { nome: "  Maria   da Silva ", registro: "102", setor: "Produção", funcao: "Ensacadeira" });
    expect(c.nome).toBe("Maria da Silva");
    await expect(salvarColaborador(mon, { nome: "maria da silva" })).rejects.toThrow(/Já existe/);
    const ed = await salvarColaborador(mon, { nome: "Maria da Silva", registro: "102", setor: "Expedição", funcao: "Auxiliar" }, c.id);
    expect(ed.setor).toBe("Expedição");
    await expect(excluirColaborador(mon, c.id, "x")).rejects.toThrow(/motivo/);
    await excluirColaborador(mon, c.id, "Desligada em 10/12/2026");
    expect(await prisma.colaborador.findUnique({ where: { id: c.id } })).toMatchObject({ motivoExclusao: "Desligada em 10/12/2026" });
    await expect(prisma.colaborador.delete({ where: { id: c.id } })).rejects.toThrow();
    await expect(registrarFichaEpi(mon, { colaboradorId: c.id, itens: itens() }, monitor)).rejects.toThrow(/cadastro/);
  });
});

describe("RQ 3.2 — Ficha de Controle de EPI e Uniformes", () => {
  it("tem tela própria no POP 03 e o nome novo", async () => {
    const m = (await modeloEfetivo(rt.tenantId, "RQ 3.2"))!;
    expect(m.titulo).toBe("Ficha de Controle de EPI e Uniformes");
    const pop3 = gruposAutoControles([{ id: m.id, codigoRq: "RQ 3.2", titulo: m.titulo, popNumero: 3 }], { podeRegistrar: true }).find((g) => g.rotulo.includes("03"))!;
    expect(pop3.filhos.map((f) => f.href)).toEqual(expect.arrayContaining(["/colaboradores", "/epi"]));
    expect(pop3.filhos.some((f) => f.href.startsWith("/rqs/novo"))).toBe(false);
  });

  it("valida as linhas: EPI precisa do CA, data não futura", async () => {
    const c = await salvarColaborador(mon, { nome: "João Valida" });
    await expect(registrarFichaEpi(mon, { colaboradorId: c.id, itens: [] }, monitor)).rejects.toThrow(/pelo menos uma/);
    await expect(registrarFichaEpi(mon, { colaboradorId: c.id, itens: [{ ...itens()[0], ca: "" }] }, monitor)).rejects.toThrow(/CA/);
    await expect(registrarFichaEpi(mon, { colaboradorId: c.id, itens: [{ ...itens()[0], data: "2999-01-01" }] }, monitor)).rejects.toThrow(/futura/);
  });

  it("registra, imprime, arquiva com o anexo, o RT confere; depois só com liberação", async () => {
    const c = await salvarColaborador(mon, { nome: "Pedro Santos", registro: "88", setor: "Produção", funcao: "Operador de misturador" });
    const f = await registrarFichaEpi(mon, { colaboradorId: c.id, itens: itens() }, monitor);
    expect(f).toMatchObject({ numero: 1, nomeColaborador: "Pedro Santos", setor: "Produção", nome: "Monitor EPI" });
    expect((await pdfFichaEpi(rt.tenantId, f.id))!.subarray(0, 4).toString()).toBe("%PDF");

    // sem o anexo a ficha não vai para a conferência
    expect((await pendentesDeConferencia(rt.tenantId)).some((p) => p.id === f.id)).toBe(false);
    await expect(conferirControle(rt, "FICHA_EPI", f.id)).rejects.toThrow(/anexe a cópia assinada/);
    await expect(anexarFichaAssinada(mon, f.id, { conteudo: Buffer.from("x"), mimeType: "text/plain" })).rejects.toThrow(/PDF, JPG ou PNG/);
    await anexarFichaAssinada(mon, f.id, { conteudo: pdfMinimo, mimeType: "application/pdf", nome: "ficha-pedro.pdf" });
    expect((await pendentesDeConferencia(rt.tenantId)).some((p) => p.id === f.id && p.tipo === "FICHA_EPI")).toBe(true);
    expect(await contarPendentesConferencia(rt.tenantId)).toBeGreaterThanOrEqual(1);

    // o monitor altera antes do RT: entregas mudaram, o anexo sai e a versão anterior fica guardada
    const alt = await corrigirFichaEpi(mon, f.id, { itens: [...itens(), { motivo: "Troca por desgaste", quantidade: 1, data: hoje, tipo: "EPI", equipamento: "Luva de vaqueta", ca: "12345" }], motivo: "Faltou a luva" }, monitor);
    expect(alt).toMatchObject({ correcoes: 1, anexoUrl: null });
    const cor = await prisma.controleCorrecao.findFirstOrThrow({ where: { tipo: "FICHA_EPI", registroId: f.id } });
    expect((cor.anterior as { anexo: { nome: string } }).anexo.nome).toBe("ficha-pedro.pdf");
    await anexarFichaAssinada(mon, f.id, { conteudo: pdfMinimo, mimeType: "application/pdf" });

    await conferirControle(rt, "FICHA_EPI", f.id, "Conferida com a ficha assinada");
    await expect(corrigirFichaEpi(mon, f.id, { itens: itens(), motivo: "Mais uma" }, monitor)).rejects.toThrow(/libere para correção/);
    await expect(anexarFichaAssinada(mon, f.id, { conteudo: pdfMinimo, mimeType: "application/pdf" })).rejects.toThrow(/libere para correção/);
    await expect(prisma.fichaEpi.update({ where: { id: f.id }, data: { observacoes: "mexido" } })).rejects.toThrow(/não pode ser alterada/);

    await expect(liberarParaCorrecao(mon, "FICHA_EPI", f.id, "Corrigir CA")).rejects.toThrow(/Somente o verificador/);
    await liberarParaCorrecao(rt, "FICHA_EPI", f.id, "CA da luva errado");
    const ok = await corrigirFichaEpi(mon, f.id, { itens: itens(), observacoes: "Luva entregue em outra ficha", motivo: "Retirada a luva" }, monitor);
    expect(ok.correcoes).toBe(2);
  });

  it("guarda a ficha por 2 anos depois de o colaborador sair da equipe e então exclui sozinha", async () => {
    const c = await salvarColaborador(mon, { nome: "Ana Antiga" });
    const f = await registrarFichaEpi(mon, { colaboradorId: c.id, itens: itens() }, monitor);
    await excluirColaborador(mon, c.id, "Desligada há tempo");
    expect(await excluirFichasEpiVencidas()).toBe(0);
    const daqui = new Date();
    daqui.setFullYear(daqui.getFullYear() + 2);
    daqui.setDate(daqui.getDate() + 1);
    await excluirFichasEpiVencidas(daqui);
    expect((await prisma.fichaEpi.findUniqueOrThrow({ where: { id: f.id } })).excluidoEm).not.toBeNull();
    expect(await prisma.controleExclusao.findFirst({ where: { tipo: "FICHA_EPI", registroId: f.id } })).toMatchObject({ nome: "Sistema (prazo de guarda)" });
  });
});
