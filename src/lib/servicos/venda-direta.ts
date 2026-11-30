import { Prisma } from "@prisma/client";
import { prisma, num } from "../db";
import { registrarAuditoria } from "../audit";
import { ErroNegocio } from "../erros";
import { hashAssinatura } from "../hash";
import type { Ctx } from "../auth";
import { saldosMp } from "./controles";

/**
 * POP 01 — Venda Direta de Matéria-Prima: saída de um lote de MP vendido sem transformação.
 * Dá baixa no saldo do lote para acompanhar quanto sobra de cada lote para a produção (POP 09).
 */

export type VendaDiretaInput = {
  loteMateriaPrimaId: string;
  clienteNome: string;
  clienteDocumento?: string | null;
  clienteCidadeUf?: string | null;
  numeroNf: string;
  quantidadeKg: number;
  placaVeiculo?: string | null;
  observacoes?: string | null;
};

export async function registrarVendaDireta(ctx: Ctx, input: VendaDiretaInput, agora = new Date()) {
  if (!input.loteMateriaPrimaId) throw new ErroNegocio("Escolha o lote de matéria-prima vendido.");
  if (!input.clienteNome?.trim()) throw new ErroNegocio("Informe o cliente.");
  if (!input.numeroNf?.trim()) throw new ErroNegocio("Informe a nota fiscal.");
  if (!(input.quantidadeKg > 0)) throw new ErroNegocio("Informe a quantidade vendida (kg).");

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM lotes_materia_prima WHERE id = ${input.loteMateriaPrimaId} FOR UPDATE`;
    const lote = await tx.loteMateriaPrima.findFirst({
      where: { id: input.loteMateriaPrimaId, tenantId: ctx.tenantId, excluidoEm: null },
      include: { materiaPrima: { select: { nomeComercial: true } } },
    });
    if (!lote) throw new ErroNegocio("Lote de matéria-prima não encontrado.");
    if (lote.status !== "LIBERADO") throw new ErroNegocio(`Lote ${lote.codigoLoteInterno} está ${lote.status.toLowerCase()} e não pode ser vendido.`);
    const s = (await saldosMp(tx, ctx.tenantId, [lote.id])).get(lote.id);
    const saldo = num(lote.quantidadeKg) - (s ? s.producao + s.venda : 0);
    if (input.quantidadeKg > saldo + 0.0005) throw new ErroNegocio(`Saldo insuficiente no lote ${lote.codigoLoteInterno} (saldo ${saldo.toFixed(3)} kg).`);

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.tenantId}|VENDA_DIRETA`}))`;
    const ultimo = await tx.vendaDiretaMp.aggregate({ where: { tenantId: ctx.tenantId }, _max: { numero: true } });
    const numero = (ultimo._max.numero ?? 0) + 1;
    const dados = {
      clienteNome: input.clienteNome.trim(),
      clienteDocumento: input.clienteDocumento?.trim() || null,
      clienteCidadeUf: input.clienteCidadeUf?.trim() || null,
      numeroNf: input.numeroNf.trim(),
      quantidadeKg: Math.round(input.quantidadeKg * 1000) / 1000,
      placaVeiculo: input.placaVeiculo?.trim().toUpperCase() || null,
      observacoes: input.observacoes?.trim() || null,
    };
    const conteudo = {
      tenantId: ctx.tenantId,
      numero,
      lote: { id: lote.id, codigo: lote.codigoLoteInterno, materiaPrima: lote.materiaPrima.nomeComercial },
      ...dados,
      assinante: { id: ctx.userId, nome: ctx.nome, perfil: ctx.perfil },
      dataHora: agora.toISOString(),
    };
    const venda = await tx.vendaDiretaMp.create({
      data: {
        tenantId: ctx.tenantId,
        numero,
        loteMateriaPrimaId: lote.id,
        ...dados,
        quantidadeKg: new Prisma.Decimal(dados.quantidadeKg),
        dataHora: agora,
        userId: ctx.userId,
        userNome: ctx.nome,
        perfil: ctx.perfil,
        hash: hashAssinatura(conteudo),
      },
    });
    await registrarAuditoria(tx, ctx, { tabela: "vendaDiretaMp", registroId: venda.id, acao: "ASSINATURA", depois: venda });
    return venda;
  });
}
