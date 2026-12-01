import { createHash } from "node:crypto";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { prisma } from "../db";
import { registrarAuditoria } from "../audit";
import { ErroNegocio } from "../erros";
import { hashAssinatura } from "../hash";
import { lerArquivo, salvarArquivo } from "../storage";
import { ehAdminRt } from "../permissions";
import type { Ctx } from "../auth";

/**
 * Manual de BPF anexado em PDF: o Administrador anexa o arquivo, o RT e o Proprietário da fábrica assinam
 * eletronicamente (senha + hash SHA-256 do PDF). O manual assinado fica disponível para consulta com uma
 * página final de assinaturas.
 */

export const TAMANHO_MAXIMO_MANUAL = 25 * 1024 * 1024;
export type PapelManual = "RT" | "PROPRIETARIO";
export const ROTULO_PAPEL_MANUAL: Record<PapelManual, string> = { RT: "Responsável Técnico", PROPRIETARIO: "Proprietário da fábrica" };

/** Quem assina em cada papel: o RT pelo perfil RT; o Proprietário pelo perfil Proprietário / Responsável Legal. */
export function podeAssinarComo(ctx: Pick<Ctx, "perfil">, papel: PapelManual): boolean {
  return papel === "RT" ? ctx.perfil === "RT" : ctx.perfil === "CEO";
}

const sha256 = (b: Buffer | Uint8Array) => createHash("sha256").update(b).digest("hex");

export async function anexarManual(ctx: Ctx, input: { titulo: string; nomeArquivo: string; conteudo: Buffer }, agora = new Date()) {
  if (!ctx.administrador) throw new ErroNegocio("Somente o Administrador (RT) anexa o Manual de BPF.");
  const titulo = input.titulo?.trim() || "Manual de Boas Práticas de Fabricação";
  if (!input.conteudo?.length) throw new ErroNegocio("Escolha o arquivo PDF do manual.");
  if (input.conteudo.length > TAMANHO_MAXIMO_MANUAL) throw new ErroNegocio("O PDF passa de 25 MB. Reduza o arquivo e tente de novo.");
  if (input.conteudo.subarray(0, 5).toString("latin1") !== "%PDF-") throw new ErroNegocio("O arquivo precisa ser um PDF.");
  try {
    await PDFDocument.load(input.conteudo, { ignoreEncryption: true });
  } catch {
    throw new ErroNegocio("Não foi possível abrir este PDF. Confira se o arquivo não está corrompido.");
  }
  const chave = await salvarArquivo(ctx.tenantId, input.conteudo, "pdf");
  const nomeArquivo = (input.nomeArquivo || "manual-bpf.pdf").replace(/[^\w.\- ()À-ú]/g, "_").slice(0, 120);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.tenantId}|MANUAL_ANEXO`}))`;
    const ultimo = await tx.manualBpfAnexo.aggregate({ where: { tenantId: ctx.tenantId }, _max: { numero: true } });
    const anexo = await tx.manualBpfAnexo.create({
      data: {
        tenantId: ctx.tenantId,
        numero: (ultimo._max.numero ?? 0) + 1,
        titulo,
        nomeArquivo,
        arquivo: chave,
        hashPdf: sha256(input.conteudo),
        tamanho: input.conteudo.length,
        userId: ctx.userId,
        userNome: ctx.nome,
        createdAt: agora,
      },
    });
    await registrarAuditoria(tx, ctx, { tabela: "manualBpfAnexo", registroId: anexo.id, acao: "CREATE", depois: anexo });
    return anexo;
  });
}

export async function assinarManualAnexo(ctx: Ctx, anexoId: string, papel: PapelManual, agora = new Date()) {
  if (papel !== "RT" && papel !== "PROPRIETARIO") throw new ErroNegocio("Papel de assinatura inválido.");
  if (!podeAssinarComo(ctx, papel)) {
    throw new ErroNegocio(papel === "RT" ? "Somente o Responsável Técnico assina como RT." : "Somente o Proprietário (perfil Proprietário / Responsável Legal) assina como Proprietário.");
  }
  const anexo = await prisma.manualBpfAnexo.findFirst({ where: { id: anexoId, tenantId: ctx.tenantId }, include: { assinaturas: true } });
  if (!anexo || anexo.excluidoEm) throw new ErroNegocio("Manual não encontrado.");
  const ja = anexo.assinaturas.find((a) => a.papel === papel);
  if (ja) throw new ErroNegocio(`Este manual já foi assinado como ${ROTULO_PAPEL_MANUAL[papel]} por ${ja.nome}.`);
  // confere que o arquivo guardado é o mesmo que foi anexado
  const pdf = await lerArquivo(anexo.arquivo);
  if (sha256(pdf) !== anexo.hashPdf) throw new ErroNegocio("O arquivo do manual não confere com o anexado. Anexe o PDF de novo.");
  const usuario = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { registroProfissional: true } });
  const conteudo = {
    anexoId: anexo.id,
    tenantId: ctx.tenantId,
    hashPdf: anexo.hashPdf,
    papel,
    assinante: { id: ctx.userId, nome: ctx.nome, perfil: ctx.perfil, registroProfissional: usuario?.registroProfissional ?? null },
    dataHora: agora.toISOString(),
  };
  return prisma.$transaction(async (tx) => {
    const a = await tx.manualBpfAnexoAssinatura.create({
      data: { anexoId: anexo.id, papel, userId: ctx.userId, nome: ctx.nome, registroProfissional: usuario?.registroProfissional ?? null, dataHora: agora, hash: hashAssinatura(conteudo), ip: ctx.ip },
    });
    await registrarAuditoria(tx, ctx, { tabela: "manualBpfAnexo", registroId: anexo.id, acao: "ASSINATURA", depois: a });
    return a;
  });
}

/** Exclusão (fica guardado para consulta). Depois de assinado, só o RT/Administrador exclui. */
export async function excluirManualAnexo(ctx: Ctx, anexoId: string, motivo: string, agora = new Date()) {
  const m = motivo?.trim() ?? "";
  if (m.length < 10) throw new ErroNegocio("Explique o motivo da exclusão (ao menos 10 caracteres).");
  const anexo = await prisma.manualBpfAnexo.findFirst({ where: { id: anexoId, tenantId: ctx.tenantId }, include: { assinaturas: true } });
  if (!anexo || anexo.excluidoEm) throw new ErroNegocio("Manual não encontrado.");
  const assinado = anexo.assinaturas.length > 0;
  if (assinado ? !ehAdminRt(ctx) : !ctx.administrador && anexo.userId !== ctx.userId) {
    throw new ErroNegocio(assinado ? "Manual já assinado: somente o RT pode excluir." : "Somente quem anexou ou o Administrador pode excluir.");
  }
  const descricao = `Manual de BPF anexado nº ${anexo.numero}`;
  return prisma.$transaction(async (tx) => {
    await tx.manualBpfAnexo.update({ where: { id: anexo.id }, data: { excluidoEm: agora } });
    const conteudo = { tipo: "MANUAL_BPF", registroId: anexo.id, descricao, motivo: m, estavaAssinado: assinado, por: { id: ctx.userId, nome: ctx.nome, perfil: ctx.perfil }, dataHora: agora.toISOString() };
    const e = await tx.controleExclusao.create({
      data: {
        tenantId: ctx.tenantId,
        tipo: "MANUAL_BPF",
        registroId: anexo.id,
        descricao,
        motivo: m,
        estavaAssinado: assinado,
        userId: ctx.userId,
        nome: ctx.nome,
        perfil: ctx.perfil,
        dataHora: agora,
        hash: hashAssinatura(conteudo),
        ip: ctx.ip,
      },
    });
    await registrarAuditoria(tx, ctx, { tabela: "manualBpfAnexo", registroId: anexo.id, acao: "EXCLUSAO", depois: e });
    return e;
  });
}

const fmt = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });

/**
 * PDF para ver/imprimir: o original e, se já houver assinatura, uma página final com as assinaturas eletrônicas
 * (nome, papel, registro, data/hora e hash), que permite conferir a integridade do arquivo.
 */
export async function pdfManualAnexo(tenantId: string, anexoId: string): Promise<{ pdf: Uint8Array; nome: string } | null> {
  const anexo = await prisma.manualBpfAnexo.findFirst({
    where: { id: anexoId, tenantId },
    include: { assinaturas: { orderBy: { dataHora: "asc" } }, tenant: { select: { razaoSocial: true, cnpj: true } } },
  });
  if (!anexo) return null;
  const original = await lerArquivo(anexo.arquivo);
  if (!anexo.assinaturas.length) return { pdf: new Uint8Array(original), nome: anexo.nomeArquivo };

  const doc = await PDFDocument.load(original, { ignoreEncryption: true });
  const fonte = await doc.embedFont(StandardFonts.Helvetica);
  const negrito = await doc.embedFont(StandardFonts.HelveticaBold);
  const pagina = doc.addPage([595.28, 841.89]);
  const margem = 50;
  let y = 790;
  // fontes padrão do PDF não têm todos os caracteres: troca os que faltam
  const limpo = (t: string) => t.normalize("NFC").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
  const linha = (t: string, tamanho = 10, f = fonte, cor = rgb(0.1, 0.1, 0.1)) => {
    const maxLarg = 595.28 - margem * 2;
    let resto = limpo(t);
    while (resto.length) {
      let n = resto.length;
      while (n > 1 && f.widthOfTextAtSize(resto.slice(0, n), tamanho) > maxLarg) n--;
      pagina.drawText(resto.slice(0, n), { x: margem, y, size: tamanho, font: f, color: cor });
      resto = resto.slice(n);
      y -= tamanho + 5;
    }
  };
  linha("FOLHA DE ASSINATURAS ELETRÔNICAS", 14, negrito);
  y -= 4;
  linha(`${anexo.tenant.razaoSocial} · CNPJ ${anexo.tenant.cnpj}`, 10);
  linha(`${anexo.titulo} (anexo nº ${anexo.numero}, arquivo ${anexo.nomeArquivo})`, 10);
  linha(`Anexado por ${anexo.userNome} em ${fmt(anexo.createdAt)}`, 9, fonte, rgb(0.35, 0.35, 0.35));
  linha(`SHA-256 do PDF original: ${anexo.hashPdf}`, 8, fonte, rgb(0.35, 0.35, 0.35));
  y -= 14;
  for (const a of anexo.assinaturas) {
    const papel = ROTULO_PAPEL_MANUAL[a.papel as PapelManual] ?? a.papel;
    pagina.drawRectangle({ x: margem - 8, y: y - 62, width: 595.28 - margem * 2 + 16, height: 80, borderColor: rgb(0.2, 0.5, 0.3), borderWidth: 1 });
    linha(papel.toUpperCase(), 10, negrito, rgb(0.1, 0.4, 0.2));
    linha(`${a.nome}${a.registroProfissional ? ` · ${a.registroProfissional}` : ""}`, 12, negrito);
    linha(`Assinado eletronicamente com senha pessoal em ${fmt(a.dataHora)}`, 9);
    linha(`Código da assinatura: ${a.hash}`, 7.5, fonte, rgb(0.35, 0.35, 0.35));
    y -= 30;
  }
  const faltam = (["RT", "PROPRIETARIO"] as PapelManual[]).filter((p) => !anexo.assinaturas.some((a) => a.papel === p));
  if (faltam.length) linha(`Aguardando assinatura: ${faltam.map((p) => ROTULO_PAPEL_MANUAL[p]).join(" e ")}.`, 10, negrito, rgb(0.6, 0.35, 0));
  y -= 10;
  linha("As assinaturas valem para o PDF original identificado pelo SHA-256 acima. Qualquer alteração no arquivo muda esse código.", 8, fonte, rgb(0.35, 0.35, 0.35));
  const pdf = await doc.save();
  return { pdf, nome: anexo.nomeArquivo.replace(/\.pdf$/i, "") + "-assinado.pdf" };
}

