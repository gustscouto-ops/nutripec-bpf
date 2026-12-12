/**
 * POP 03 · RQ 3.3 — Registro de Treinamento: participantes do cadastro/monitores/incluídos, lista de presença
 * impressa pelo app, anexo da lista assinada antes da conferência do RT e guarda definitiva.
 * Precisa do PostgreSQL (DATABASE_URL); sem banco, os testes são pulados.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Ctx } from "@/lib/auth";
import { sincronizarCatalogo } from "@/lib/rq/sincronizar";
import type { CampoRq } from "@/lib/rq/campos";
import { modeloEfetivo, registrarExecucaoRq, rqTemGuardaDoisAnos } from "@/lib/servicos/rq";
import { verificarRq } from "@/lib/servicos/verificacao";
import { lancamentosAlteraveis, liberarParaCorrecao } from "@/lib/servicos/correcao";
import { salvarColaborador } from "@/lib/servicos/epi";
import { anexarListaPresenca, exigeListaPresenca, listaPresencaAtual, participantesDe, pessoasParaParticipantes } from "@/lib/servicos/treinamento";
import { pdfListaPresenca } from "@/lib/pdf/lista-presenca";
import { salvarModelo } from "@/lib/servicos/modelos";

const uid = randomUUID().slice(0, 8);
let rt: Ctx;
let mon: Ctx;
let monitor: { userId: string; nome: string; perfil: Ctx["perfil"] };
const pdfMinimo = Buffer.from("%PDF-1.4\n%lista assinada\n");

beforeAll(async () => {
  await sincronizarCatalogo(prisma);
  const tenant = await prisma.tenant.create({ data: { razaoSocial: `Treino Rações ${uid}`, cnpj: `trn-${uid}` } });
  const u1 = await prisma.user.create({ data: { nome: "RT Treino", email: `rttr-${uid}@teste`, senhaHash: "x" } });
  const u2 = await prisma.user.create({ data: { nome: "Monitor Treino", email: `motr-${uid}@teste`, senhaHash: "x" } });
  await prisma.membership.create({ data: { userId: u1.id, tenantId: tenant.id, perfil: "RT" } });
  await prisma.membership.create({ data: { userId: u2.id, tenantId: tenant.id, perfil: "MONITOR" } });
  rt = { userId: u1.id, nome: "RT Treino", tenantId: tenant.id, tenantNome: "Treino", perfil: "RT", ip: null };
  mon = { userId: u2.id, nome: "Monitor Treino", tenantId: tenant.id, tenantNome: "Treino", perfil: "MONITOR", ip: null };
  monitor = { userId: u2.id, nome: "Monitor Treino", perfil: "MONITOR" };
});

afterAll(() => prisma.$disconnect());

describe("RQ 3.3 — Registro de Treinamento", () => {
  it("é semestral, mantém o checklist e tem o campo de participantes; guarda definitiva", async () => {
    const m = (await modeloEfetivo(rt.tenantId, "RQ 3.3"))!;
    expect(m.frequencia).toBe("SEMESTRAL");
    const campos = m.campos as unknown as CampoRq[];
    expect(campos.map((c) => c.id)).toEqual(["tema", "carga_horaria", "instrutor", "participantes", "lista_presenca", "avaliacao_eficacia"]);
    expect(exigeListaPresenca(campos)).toBe(true);
    expect(rqTemGuardaDoisAnos("RQ 3.3")).toBe(false);
    // a frequência não pode ser mudada no customizador
    await expect(salvarModelo(rt, m.id, { titulo: m.titulo, frequencia: "QUANDO_OCORRE", ativo: true, campos })).rejects.toThrow(/sempre semestral/);
    const salvo = await salvarModelo(rt, m.id, { titulo: m.titulo, frequencia: "SEMESTRAL", ativo: true, campos, orientacoes: "Treinamento semestral da equipe" });
    expect(salvo.frequencia).toBe("SEMESTRAL");
  });

  it("junta participantes sem repetir e oferece colaboradores e monitores", async () => {
    const campos = [{ id: "participantes", rotulo: "Participantes", tipo: "texto", participantes: true }] as CampoRq[];
    expect(participantesDe(campos, { participantes: { valor: "Ana Lima\n ana  lima ;Bruno\n\nMonitor Treino" } })).toEqual(["Ana Lima", "Bruno", "Monitor Treino"]);
    await salvarColaborador(mon, { nome: "Ana Lima", setor: "Produção" });
    const p = await pessoasParaParticipantes(rt.tenantId);
    expect(p.colaboradores).toEqual([{ nome: "Ana Lima", detalhe: "Produção" }]);
    expect(p.monitores.map((x) => x.nome)).toEqual(["Monitor Treino", "RT Treino"]);
  });

  it("registra, imprime a lista, exige o anexo para o RT conferir e bloqueia troca depois", async () => {
    const m = (await modeloEfetivo(rt.tenantId, "RQ 3.3"))!;
    const { execucao } = await registrarExecucaoRq(
      mon,
      {
        modeloId: m.id,
        referencia: new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }),
        respostas: {
          tema: { valor: "Boas Práticas de Fabricação e higiene pessoal" },
          carga_horaria: { valor: 2 },
          instrutor: { valor: "RT Treino — zootecnista" },
          participantes: { valor: "Ana Lima\nMonitor Treino\nVisitante Carlos" },
          lista_presenca: { valor: "C" },
          avaliacao_eficacia: { valor: "C" },
        },
        observacoes: null,
        fotos: [],
      },
      { monitor },
    );
    const pdf = (await pdfListaPresenca(rt.tenantId, execucao.id))!;
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect((await lancamentosAlteraveis(mon)).find((l) => l.id === execucao.id)?.lista).toMatchObject({ anexada: false });

    await expect(verificarRq(rt, execucao.id, "Conferido")).rejects.toThrow(/lista de presença/);
    await expect(anexarListaPresenca(mon, execucao.id, { conteudo: Buffer.from("x"), mimeType: "text/plain" })).rejects.toThrow(/PDF, JPG ou PNG/);
    await anexarListaPresenca(mon, execucao.id, { conteudo: pdfMinimo, mimeType: "application/pdf", nome: "lista.pdf" });
    expect((await lancamentosAlteraveis(mon)).find((l) => l.id === execucao.id)?.lista).toMatchObject({ anexada: true });

    await verificarRq(rt, execucao.id, "Conferido");
    await expect(anexarListaPresenca(mon, execucao.id, { conteudo: pdfMinimo, mimeType: "application/pdf" })).rejects.toThrow(/libere para correção/);
    const a = (await listaPresencaAtual(execucao.id))!;
    await expect(prisma.rqAnexo.delete({ where: { id: a.id } })).rejects.toThrow();

    // com a liberação do RT, o monitor pode trocar a lista e o RT confere de novo
    await liberarParaCorrecao(rt, "RQ", execucao.id, "Trocar a lista: faltou uma assinatura");
    await anexarListaPresenca(mon, execucao.id, { conteudo: Buffer.from("%PDF-1.4\n%nova\n"), mimeType: "application/pdf" });
    expect((await listaPresencaAtual(execucao.id))!.id).not.toBe(a.id);
    expect(await prisma.rqAnexo.count({ where: { rqExecucaoId: execucao.id } })).toBe(2);
  });
});

describe("POP 04 — RQ 4.1 semanal, RQ 4.2 anual com laudo e RQ 4.3 com comprovante", () => {
  const respostasDe = (campos: CampoRq[]) =>
    Object.fromEntries(campos.map((c) => [c.id, { valor: c.tipo === "conformidade" ? "C" : c.tipo === "numerico" ? (c.min ?? 1) : "Laboratório Água Pura, laudo 123/2026" }]));

  it("frequências e guarda de 2 anos", async () => {
    const [r41, r42, r43] = await Promise.all(["RQ 4.1", "RQ 4.2", "RQ 4.3"].map((c) => modeloEfetivo(rt.tenantId, c)));
    expect(r41!.frequencia).toBe("SEMANAL");
    expect(r41!.titulo).toBe("Monitoramento Semanal da Água (Cloro e pH)");
    expect(r42!.frequencia).toBe("ANUAL");
    expect(r43!.frequencia).toBe("SEMESTRAL");
    for (const c of ["RQ 4.1", "RQ 4.2", "RQ 4.3"]) expect(rqTemGuardaDoisAnos(c)).toBe(true);
  });

  for (const [codigo, padrao] of [["RQ 4.2", /laudo da análise/], ["RQ 4.3", /comprovante da higienização/]] as const) {
    it(`${codigo}: anexo (PDF ou foto) antes da conferência do RT`, async () => {
      const m = (await modeloEfetivo(rt.tenantId, codigo))!;
      const campos = m.campos as unknown as CampoRq[];
      const { execucao } = await registrarExecucaoRq(mon, { modeloId: m.id, referencia: null, respostas: respostasDe(campos), observacoes: null, fotos: [] }, { monitor });
      expect((await lancamentosAlteraveis(mon)).find((l) => l.id === execucao.id)?.lista).toMatchObject({ anexada: false, imprimir: false });
      await expect(verificarRq(rt, execucao.id, "Conferido")).rejects.toThrow(padrao);
      await anexarListaPresenca(mon, execucao.id, { conteudo: pdfMinimo, mimeType: "application/pdf", nome: "laudo.pdf" });
      expect((await listaPresencaAtual(execucao.id))!.tipo).toBe(codigo === "RQ 4.2" ? "LAUDO" : "COMPROVANTE");
      await verificarRq(rt, execucao.id, "Conferido");
      await expect(anexarListaPresenca(mon, execucao.id, { conteudo: pdfMinimo, mimeType: "application/pdf" })).rejects.toThrow(/libere para correção/);
    });
  }
});

describe("RQ 4.1 — cloro residual livre", () => {
  it("aceita de 0,2 a 5,0 mg/L (Portaria GM/MS 888/2021)", async () => {
    const { avaliarRespostas } = await import("@/lib/rq/campos");
    const m = (await modeloEfetivo(rt.tenantId, "RQ 4.1"))!;
    const campos = m.campos as unknown as CampoRq[];
    const r = (cloro: number) => avaliarRespostas(campos, { cloro: { valor: cloro }, ph: { valor: 7 }, aspecto: { valor: "C" }, ponto_coleta: { valor: "Torneira" } } as never);
    expect(r(4.5)).toMatchObject({ status: "CONFORME", erros: {} });
    const fora = r(5.5);
    expect(fora.status === "NAO_CONFORME" || !!fora.erros.cloro).toBe(true);
  });
});
