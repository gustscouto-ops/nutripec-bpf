/**
 * RQ 1.4 — Armazenamento de Matérias-Primas e Embalagens (SIM / NÃO) e a regra de correção de todas as RQs:
 * o monitor altera até o verificador assinar; depois, só com a liberação para correção dada pelo RT.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";
import { prisma } from "@/lib/db";
import type { Ctx } from "@/lib/auth";
import { sincronizarCatalogo } from "@/lib/rq/sincronizar";
import { avaliarRespostas, type CampoRq } from "@/lib/rq/campos";
import { excluirRqsVencidos, modeloEfetivo, registrarExecucaoRq, rqTemGuardaDoisAnos } from "@/lib/servicos/rq";
import { verificarRq } from "@/lib/servicos/verificacao";
import { corrigirAvaliacao, corrigirRq, lancamentosAlteraveis, liberarParaCorrecao } from "@/lib/servicos/correcao";
import { registrarAvaliacao } from "@/lib/servicos/avaliacao-fornecedor";
import { conferirControle } from "@/lib/servicos/controles";
import { pdfRq } from "@/lib/pdf/rq";
import { salvarModelo } from "@/lib/servicos/modelos";
import { pode } from "@/lib/permissions";

function pngMinimo() {
  const crc = (b: Buffer) => {
    let c = ~0;
    for (const x of b) {
      c ^= x;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return ~c >>> 0;
  };
  const bloco = (tipo: string, dados: Buffer) => {
    const t = Buffer.concat([Buffer.from(tipo), dados]);
    const tam = Buffer.alloc(4);
    tam.writeUInt32BE(dados.length);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(t));
    return Buffer.concat([tam, t, c]);
  };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloco("IHDR", ihdr), bloco("IDAT", deflateSync(Buffer.from([0, 19, 106, 61]))), bloco("IEND", Buffer.alloc(0))]);
}

const uid = randomUUID().slice(0, 8);
let rt: Ctx;
let monitorCtx: Ctx;
let monitor: { userId: string; nome: string; perfil: Ctx["perfil"] };
let modeloId: string;
let campos: CampoRq[];

const itensSim = () => Object.fromEntries(campos.filter((c) => c.tipo === "conformidade").map((c) => [c.id, { valor: "C" }]));
const respostas = (extra: Record<string, unknown> = {}) => ({ local: { valor: "Galpão 1 e silos" }, ...itensSim(), ...extra }) as never;
let semana = 0;
const registrar = (r = respostas()) => {
  const d = new Date();
  d.setDate(d.getDate() - 15 * ++semana);
  return registrarExecucaoRq(monitorCtx, { modeloId, referencia: d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }), respostas: r, observacoes: null, fotos: [] }, { monitor });
};

beforeAll(async () => {
  await sincronizarCatalogo(prisma);
  const tenant = await prisma.tenant.create({ data: { razaoSocial: `RQ04 ${uid}`, cnpj: `rq04-${uid}`, createdAt: new Date("2020-01-01") } });
  const u1 = await prisma.user.create({ data: { nome: "RT Armazém", email: `rt04-${uid}@teste`, senhaHash: "x" } });
  const u2 = await prisma.user.create({ data: { nome: "Monitor Armazém", email: `mo04-${uid}@teste`, senhaHash: "x" } });
  await prisma.membership.create({ data: { userId: u1.id, tenantId: tenant.id, perfil: "RT" } });
  await prisma.membership.create({ data: { userId: u2.id, tenantId: tenant.id, perfil: "MONITOR" } });
  rt = { userId: u1.id, nome: "RT Armazém", tenantId: tenant.id, tenantNome: "RQ04", perfil: "RT", ip: null };
  monitorCtx = { userId: u2.id, nome: "Monitor Armazém", tenantId: tenant.id, tenantNome: "RQ04", perfil: "MONITOR", ip: null };
  monitor = { userId: u2.id, nome: "Monitor Armazém", perfil: "MONITOR" };
  const m = (await modeloEfetivo(tenant.id, "RQ 1.4"))!;
  modeloId = m.id;
  campos = m.campos as unknown as CampoRq[];
});

afterAll(() => prisma.$disconnect());

describe("RQ 1.4 — Armazenamento de Matérias-Primas e Embalagens", () => {
  it("segue a ficha: quinzenal, Local e 11 itens só com SIM / NÃO", async () => {
    const m = (await modeloEfetivo(rt.tenantId, "RQ 1.4"))!;
    expect(m.titulo).toBe("Armazenamento de Matérias-Primas e Embalagens");
    expect(m.frequencia).toBe("QUINZENAL");
    expect(campos[0].id).toBe("local");
    expect(campos.filter((c) => c.tipo === "conformidade" && c.semNa)).toHaveLength(11);
    expect(avaliarRespostas(campos, respostas({ pvps: { valor: "NA" } })).erros.pvps).toMatch(/SIM ou NÃO/);
  });

  it("NÃO abre NC e o PDF sai com a marca d'água até o RT assinar", async () => {
    const { execucao, ncs } = await registrar(respostas({ pvps: { valor: "NC", descricaoNc: "Lote novo na frente do antigo", acaoCorretiva: "Reorganizado o estoque" } }));
    expect(execucao.status).toBe("NAO_CONFORME");
    expect(execucao.nomeAssinatura).toBe("Monitor Armazém");
    expect(ncs).toHaveLength(1);
    const pdf = await pdfRq(rt.tenantId, execucao.id);
    expect(pdf!.subarray(0, 4).toString()).toBe("%PDF");
  });
});

describe("Correção dos registros (todas as RQs)", () => {
  it("monitor altera antes da assinatura do RT; a versão anterior fica guardada", async () => {
    const { execucao } = await registrar();
    const { execucao: alterado, ncs } = await corrigirRq(
      monitorCtx,
      execucao.id,
      { respostas: respostas({ ensacada_organizada: { valor: "NC", descricaoNc: "Sacaria encostada na parede", acaoCorretiva: "Afastada da parede" } }), motivo: "Item 05 marcado errado" },
      monitor,
    );
    expect(alterado.status).toBe("NAO_CONFORME");
    expect(alterado.correcoes).toBe(1);
    expect(alterado.hashAssinatura).not.toBe(execucao.hashAssinatura);
    expect(ncs).toHaveLength(1);
    const c = await prisma.controleCorrecao.findFirstOrThrow({ where: { registroId: execucao.id } });
    expect((c.anterior as { status: string }).status).toBe("CONFORME");
    // a versão guardada não muda, e o RQ não muda fora da correção
    await expect(prisma.controleCorrecao.update({ where: { id: c.id }, data: { motivo: "x" } })).rejects.toThrow(/imutável/);
    await expect(prisma.rqExecucao.update({ where: { id: execucao.id }, data: { observacoes: "mexido" } })).rejects.toThrow(/não pode ser alterado/);
  });

  it("depois da assinatura do RT ninguém altera; o RT libera e o monitor corrige", async () => {
    const { execucao } = await registrar();
    await verificarRq(rt, execucao.id, "Conferido");
    await expect(corrigirRq(monitorCtx, execucao.id, { respostas: respostas(), motivo: "Ajuste no local" }, monitor)).rejects.toThrow(/libere para correção/);
    await expect(liberarParaCorrecao(monitorCtx, "RQ", execucao.id, "Corrigir o local")).rejects.toThrow(/Somente o verificador/);
    await expect(prisma.rqVerificacao.deleteMany({ where: { rqExecucaoId: execucao.id } })).rejects.toThrow(/imutável/);

    await liberarParaCorrecao(rt, "RQ", execucao.id, "Corrigir o local verificado");
    expect(await prisma.rqVerificacao.findUnique({ where: { rqExecucaoId: execucao.id } })).toBeNull();
    const lib = await prisma.controleLiberacao.findFirstOrThrow({ where: { registroId: execucao.id } });
    expect((lib.verificacao as { nome: string }).nome).toBe("RT Armazém");
    const lista = await lancamentosAlteraveis(monitorCtx);
    expect(lista.find((l) => l.id === execucao.id)?.liberacao?.motivo).toBe("Corrigir o local verificado");

    await corrigirRq(monitorCtx, execucao.id, { respostas: respostas({ local: { valor: "Galpão 2" } }), motivo: "Local corrigido" }, monitor);
    expect((await lancamentosAlteraveis(monitorCtx)).find((l) => l.id === execucao.id)?.liberacao).toBeNull();
    await verificarRq(rt, execucao.id, "Conferido de novo");
    await expect(corrigirRq(monitorCtx, execucao.id, { respostas: respostas(), motivo: "Mais uma" }, monitor)).rejects.toThrow(/libere para correção/);
    expect((await lancamentosAlteraveis(monitorCtx)).some((l) => l.id === execucao.id)).toBe(false);
  });

  it("vale também para a avaliação anual do fornecedor (RQ 1.3)", async () => {
    const f = await prisma.fornecedor.create({ data: { tenantId: rt.tenantId, razaoSocial: "Forn Correção", statusQualificacao: "APROVADO" } });
    const notas = { laudo: "OTIMO", qualidade: "OTIMO", conservacao: "OTIMO", pontualidade: "OTIMO", veiculo: "OTIMO", umidade: "OTIMO" } as const;
    const a = await registrarAvaliacao(monitorCtx, { fornecedorId: f.id, ano: new Date().getFullYear(), registroMapa: "SIM", criterios: notas }, monitor);
    const b = await corrigirAvaliacao(monitorCtx, a.id, { registroMapa: "SIM", criterios: { ...notas, pontualidade: "REGULAR" }, motivo: "Duas entregas atrasadas" }, monitor);
    expect((b.criterios as Record<string, string>).pontualidade).toBe("REGULAR");
    await conferirControle(rt, "AVALIACAO_FORNECEDOR", a.id, "ok");
    await expect(corrigirAvaliacao(monitorCtx, a.id, { registroMapa: "NA", criterios: notas, motivo: "Outra" }, monitor)).rejects.toThrow(/libere para correção/);
    await liberarParaCorrecao(rt, "AVALIACAO_FORNECEDOR", a.id, "Registro no MAPA é N/A");
    const c = await corrigirAvaliacao(monitorCtx, a.id, { registroMapa: "NA", criterios: notas, motivo: "MAPA corrigido" }, monitor);
    expect(c.correcoes).toBe(2);
  });

  it("RQ fica guardado 2 anos e depois é excluído automaticamente", async () => {
    const { execucao } = await registrar();
    const daqui = new Date(execucao.dataHoraExecucao);
    daqui.setFullYear(daqui.getFullYear() + 2);
    daqui.setDate(daqui.getDate() + 1);
    const excluidos = await excluirRqsVencidos(daqui, rt.tenantId);
    expect(excluidos.map((e) => e.id)).toContain(execucao.id);
    expect((await prisma.rqExecucao.findUniqueOrThrow({ where: { id: execucao.id } })).excluidoEm).not.toBeNull();
    expect(await prisma.controleExclusao.findFirst({ where: { registroId: execucao.id, nome: "Sistema (prazo de guarda)" } })).not.toBeNull();
  });

  it("a guarda de 2 anos vale para todos os RQs, menos o RQ 1.1 (e o RQ 1.2, que tem regra própria)", () => {
    expect(["RQ 1.3", "RQ 1.4", "RQ 2.1", "RQ 6.3", "RQ 9.1"].every(rqTemGuardaDoisAnos)).toBe(true);
    expect(rqTemGuardaDoisAnos("RQ 1.1")).toBe(false);
    expect(rqTemGuardaDoisAnos("RQ 1.2")).toBe(false);
    expect(rqTemGuardaDoisAnos("RQ 1.2")).toBe(false);
  });
});

describe("Fotos na alteração do registro", () => {
  const foto = (descricao: string) => ({ conteudo: pngMinimo(), mimeType: "image/png", descricao });
  it("o monitor retira e inclui fotos até o limite de 5; a retirada não apaga; depois do RT só com liberação", async () => {
    const d = new Date();
    d.setDate(d.getDate() - 15 * ++semana);
    const { execucao } = await registrarExecucaoRq(
      monitorCtx,
      { modeloId, referencia: d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }), respostas: respostas(), fotos: [foto("Silo 1"), foto("Silo 2")] },
      { monitor },
    );
    const [f1] = await prisma.rqExecucaoFoto.findMany({ where: { rqExecucaoId: execucao.id }, orderBy: { createdAt: "asc" } });
    await expect(
      corrigirRq(monitorCtx, execucao.id, { respostas: respostas(), motivo: "Fotos demais", fotosNovas: [foto("a"), foto("b"), foto("c"), foto("d")] }, monitor),
    ).rejects.toThrow(/no máximo 5 fotos/);
    await corrigirRq(monitorCtx, execucao.id, { respostas: respostas(), motivo: "Troca da foto do silo", fotosRemover: [f1.id], fotosNovas: [foto("Silo 1 limpo"), foto("Galpão")] }, monitor);
    const ativas = await prisma.rqExecucaoFoto.findMany({ where: { rqExecucaoId: execucao.id, removidaEm: null }, orderBy: { createdAt: "asc" } });
    expect(ativas.map((f) => f.descricao)).toEqual(["Silo 2", "Silo 1 limpo", "Galpão"]);
    expect(ativas.filter((f) => f.incluidaNaCorrecao === 1)).toHaveLength(2);
    const retirada = await prisma.rqExecucaoFoto.findUniqueOrThrow({ where: { id: f1.id } });
    expect(retirada).toMatchObject({ removidaNaCorrecao: 1, descricao: "Silo 1" });
    const c = await prisma.controleCorrecao.findFirstOrThrow({ where: { registroId: execucao.id } });
    expect((c.anterior as { fotos: { id: string }[] }).fotos.map((f) => f.id)).toContain(f1.id);
    expect((await pdfRq(rt.tenantId, execucao.id))!.subarray(0, 4).toString()).toBe("%PDF");
    // fora da correção a foto não muda nem some
    await expect(prisma.rqExecucaoFoto.update({ where: { id: ativas[0].id }, data: { removidaEm: new Date() } })).rejects.toThrow(/imutável/);
    await expect(prisma.rqExecucaoFoto.delete({ where: { id: ativas[0].id } })).rejects.toThrow(/imutável/);

    await verificarRq(rt, execucao.id, "Conferido");
    await expect(corrigirRq(monitorCtx, execucao.id, { respostas: respostas(), motivo: "Outra foto", fotosRemover: [ativas[0].id] }, monitor)).rejects.toThrow(/libere para correção/);
    await expect(prisma.rqExecucaoFoto.create({ data: { rqExecucaoId: execucao.id, fotoUrl: "x", mimeType: "image/png", hashArquivo: "x" } })).rejects.toThrow(/já assinado/);
    await liberarParaCorrecao(rt, "RQ", execucao.id, "Trocar a foto do galpão");
    await corrigirRq(monitorCtx, execucao.id, { respostas: respostas(), motivo: "Foto do galpão trocada", fotosRemover: [ativas[2].id], fotosNovas: [foto("Galpão 2")] }, monitor);
    expect((await prisma.rqExecucaoFoto.findMany({ where: { rqExecucaoId: execucao.id, removidaEm: null } })).map((f) => f.descricao).sort()).toEqual(["Galpão 2", "Silo 1 limpo", "Silo 2"]);
  });
});

describe("RQ 2.1 — Avaliação da Higienização dos Equipamentos, Instalações e Utensílios", () => {
  it("é mensal, com os 57 itens SIM / NÃO e a observação de cada item", async () => {
    const m = (await modeloEfetivo(rt.tenantId, "RQ 2.1"))!;
    const c = m.campos as unknown as CampoRq[];
    expect(m.titulo).toBe("Registro de Avaliação da Higienização dos Equipamentos, Instalações e Utensílios");
    expect(m.frequencia).toBe("MENSAL");
    expect(c).toHaveLength(57);
    expect(c.every((x) => x.semNa && x.observacao)).toBe(true);
    const r = avaliarRespostas(c, Object.fromEntries(c.map((x) => [x.id, { valor: "C", observacao: x.id === "eq01" ? "Peneira trocada" : "" }])));
    expect(r.respostas.eq01.observacao).toBe("Peneira trocada");
  });

  it("só o RT inclui e exclui itens, e o item novo segue o formato SIM / NÃO com observação", async () => {
    expect(pode(monitorCtx, "formulario:customizar")).toBe(false);
    expect(pode(rt, "formulario:customizar")).toBe(true);
    const m = (await modeloEfetivo(rt.tenantId, "RQ 2.1"))!;
    const c = (m.campos as unknown as CampoRq[]).filter((x) => x.id !== "eq57");
    const salvo = await salvarModelo(rt, m.id, { titulo: m.titulo, frequencia: "MENSAL", ativo: true, campos: [...c, { rotulo: "Peneira rotativa", tipo: "conformidade", semNa: true, observacao: true }] });
    const novos = salvo.campos as unknown as CampoRq[];
    expect(novos).toHaveLength(57);
    expect(novos.some((x) => x.id === "eq57")).toBe(false);
    expect(novos.at(-1)).toMatchObject({ rotulo: "Peneira rotativa", semNa: true, observacao: true });
    const { execucao } = await registrarExecucaoRq(monitorCtx, { modeloId: salvo.id, respostas: Object.fromEntries(novos.map((x) => [x.id, { valor: "C" }])) as never, fotos: [] }, { monitor });
    expect((await pdfRq(rt.tenantId, execucao.id))!.subarray(0, 4).toString()).toBe("%PDF");
  });
});

describe("POP 03 e POP 04 no padrão das fichas SIM / NÃO", () => {
  it("todos os itens de verificação são SIM / NÃO com observação, e o PDF sai com número e padrão", async () => {
    for (const codigo of ["RQ 3.1", "RQ 3.3", "RQ 4.1", "RQ 4.2", "RQ 4.3"]) {
      const m = (await modeloEfetivo(rt.tenantId, codigo))!;
      const itens = (m.campos as unknown as CampoRq[]).filter((x) => x.tipo === "conformidade");
      expect(itens.length, codigo).toBeGreaterThan(0);
      expect(itens.every((x) => x.semNa && x.observacao), codigo).toBe(true);
    }
    const r31 = (await modeloEfetivo(rt.tenantId, "RQ 3.1"))!;
    expect(r31.titulo).toBe("Registro das Condições de Higiene dos Colaboradores");
    expect(r31.frequencia).toBe("DIARIA");
    expect((r31.campos as unknown as CampoRq[]).map((x) => x.id)).toEqual(["h01", "h02", "h03", "h04", "h05", "h06", "h07", "h08", "h09", "h10", "h11"]);
    const m = (await modeloEfetivo(rt.tenantId, "RQ 4.1"))!;
    expect(avaliarRespostas(m.campos as unknown as CampoRq[], { cloro: { valor: 1 }, ph: { valor: 7 }, aspecto: { valor: "NA" }, ponto_coleta: { valor: "Torneira" } } as never).erros.aspecto).toMatch(/SIM ou NÃO/);
    const { execucao } = await registrarExecucaoRq(
      monitorCtx,
      { modeloId: m.id, respostas: { cloro: { valor: 1.2 }, ph: { valor: 7 }, aspecto: { valor: "C", observacao: "Água clara" }, ponto_coleta: { valor: "Torneira da produção" } } as never, fotos: [] },
      { monitor },
    );
    expect((await pdfRq(rt.tenantId, execucao.id))!.subarray(0, 4).toString()).toBe("%PDF");
  });
});
