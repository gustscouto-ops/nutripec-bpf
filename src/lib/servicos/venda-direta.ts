import { Prisma } from "@prisma/client";
import { prisma, num, type Tx } from "../db";
import { registrarAuditoria } from "../audit";
import { ErroNegocio } from "../erros";
import { hashAssinatura } from "../hash";
import type { Ctx } from "../auth";
import { saldosMp } from "./controles";

/**
 * POP 01 — Venda Direta de Matéria-Prima: saída de grãos e ingredientes vendidos sem transformação.
 * Dá baixa no saldo dos lotes por FIFO automático (lotes mais antigos primeiro) ou num lote específico,
 * para acompanhar quanto sobra de cada lote para a produção (POP 09).
 */

export type ModoBaixa = "FIFO" | "LOTE";

export type VendaDiretaInput = {
  data: string; // AAAA-MM-DD
  materiaPrimaId: string;
  quantidadeKg: number;
  clienteNome: string;
  numeroNf?: string | null;
  modoBaixa: ModoBaixa;
  /** Só no modo LOTE. */
  loteMateriaPrimaId?: string | null;
};

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Lotes liberados da MP com saldo, na ordem do FIFO (validade, depois chegada). */
export async function lotesComSaldo(db: Tx, tenantId: string, materiaPrimaId?: string) {
  const lotes = await db.loteMateriaPrima.findMany({
    where: { tenantId, status: "LIBERADO", excluidoEm: null, ...(materiaPrimaId ? { materiaPrimaId } : {}) },
    include: { fornecedor: { select: { razaoSocial: true, nomeFantasia: true } }, materiaPrima: { select: { nomeComercial: true } } },
    orderBy: [{ dataRecebimento: "asc" }, { dataValidade: { sort: "asc", nulls: "last" } }],
  });
  const saidas = await saldosMp(db, tenantId, lotes.map((l) => l.id));
  return lotes
    .map((l) => {
      const s = saidas.get(l.id);
      return {
        id: l.id,
        materiaPrimaId: l.materiaPrimaId,
        materiaPrima: l.materiaPrima.nomeComercial,
        codigo: l.codigoLoteInterno,
        fornecedor: l.fornecedor.nomeFantasia || l.fornecedor.razaoSocial,
        saldoKg: r3(num(l.quantidadeKg) - (s ? s.producao + s.venda : 0)),
      };
    })
    .filter((l) => l.saldoKg > 0.0005);
}

/** Divide a quantidade entre os lotes: FIFO percorre do mais antigo ao mais novo. */
export function distribuirBaixa(lotes: { id: string; saldoKg: number }[], quantidadeKg: number): { loteId: string; kg: number }[] {
  const baixas: { loteId: string; kg: number }[] = [];
  let falta = r3(quantidadeKg);
  for (const l of lotes) {
    if (falta <= 0) break;
    const kg = r3(Math.min(l.saldoKg, falta));
    if (kg > 0) baixas.push({ loteId: l.id, kg });
    falta = r3(falta - kg);
  }
  return falta > 0.0005 ? [] : baixas;
}

export async function registrarVendaDireta(ctx: Ctx, input: VendaDiretaInput, agora = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.data ?? "")) throw new ErroNegocio("Informe a data da venda.");
  if (!input.materiaPrimaId) throw new ErroNegocio("Escolha a matéria-prima.");
  if (!(input.quantidadeKg > 0)) throw new ErroNegocio("Informe a quantidade (kg).");
  if (!input.clienteNome?.trim()) throw new ErroNegocio("Informe o cliente / destinatário.");
  if (input.modoBaixa !== "FIFO" && input.modoBaixa !== "LOTE") throw new ErroNegocio("Escolha o modo de baixa.");
  if (input.modoBaixa === "LOTE" && !input.loteMateriaPrimaId) throw new ErroNegocio("Selecione o lote específico.");
  const quantidadeKg = r3(input.quantidadeKg);

  return prisma.$transaction(async (tx) => {
    // trava a MP inteira: duas vendas ao mesmo tempo não baixam o mesmo saldo
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.tenantId}|MP|${input.materiaPrimaId}`}))`;
    const mp = await tx.materiaPrima.findFirst({ where: { id: input.materiaPrimaId, tenantId: ctx.tenantId } });
    if (!mp) throw new ErroNegocio("Matéria-prima não encontrada.");
    let lotes = await lotesComSaldo(tx, ctx.tenantId, mp.id);
    if (input.modoBaixa === "LOTE") lotes = lotes.filter((l) => l.id === input.loteMateriaPrimaId);
    if (input.modoBaixa === "LOTE" && !lotes.length) throw new ErroNegocio("Lote sem saldo, não liberado ou de outra matéria-prima.");
    const disponivel = r3(lotes.reduce((s, l) => s + l.saldoKg, 0));
    const baixas = distribuirBaixa(lotes, quantidadeKg);
    if (!baixas.length) {
      throw new ErroNegocio(`Saldo insuficiente${input.modoBaixa === "LOTE" ? ` no lote ${lotes[0].codigo}` : ` de ${mp.nomeComercial}`}: ${disponivel.toLocaleString("pt-BR")} kg disponíveis.`);
    }

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.tenantId}|VENDA_DIRETA`}))`;
    const ultimo = await tx.vendaDiretaMp.aggregate({ where: { tenantId: ctx.tenantId }, _max: { numero: true } });
    const numero = (ultimo._max.numero ?? 0) + 1;
    const porId = new Map(lotes.map((l) => [l.id, l]));
    const dados = {
      data: input.data,
      clienteNome: input.clienteNome.trim(),
      numeroNf: input.numeroNf?.trim() || null,
      modoBaixa: input.modoBaixa,
    };
    const conteudo = {
      tenantId: ctx.tenantId,
      numero,
      ...dados,
      materiaPrima: { id: mp.id, nome: mp.nomeComercial },
      quantidadeKg,
      lotes: baixas.map((b) => ({ id: b.loteId, codigo: porId.get(b.loteId)!.codigo, fornecedor: porId.get(b.loteId)!.fornecedor, kg: b.kg })),
      assinante: { id: ctx.userId, nome: ctx.nome, perfil: ctx.perfil },
      dataHora: agora.toISOString(),
    };
    const venda = await tx.vendaDiretaMp.create({
      data: {
        tenantId: ctx.tenantId,
        numero,
        materiaPrimaId: mp.id,
        ...dados,
        quantidadeKg: new Prisma.Decimal(quantidadeKg),
        dataHora: agora,
        userId: ctx.userId,
        userNome: ctx.nome,
        perfil: ctx.perfil,
        hash: hashAssinatura(conteudo),
        lotes: { create: baixas.map((b) => ({ loteMateriaPrimaId: b.loteId, quantidadeKg: new Prisma.Decimal(b.kg) })) },
      },
      include: { lotes: true },
    });
    await registrarAuditoria(tx, ctx, { tabela: "vendaDiretaMp", registroId: venda.id, acao: "ASSINATURA", depois: venda });
    return venda;
  });
}
