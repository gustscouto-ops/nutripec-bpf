import { exigirCtx } from "@/lib/auth";
import { prisma, num } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { chaveDia } from "@/lib/agenda";
import { FUBA_POR_LIMPEZA_PADRAO_KG } from "@/lib/ordem-dia-regras";
import { Alerta } from "@/components/ui";
import { FormOrdemDia } from "./form";

export const metadata = { title: "Nova Ordem do Dia" };

export default async function NovaOrdemDia() {
  const ctx = await exigirCtx();
  if (!pode(ctx, "operacao:registrar")) return <Alerta>Seu perfil não monta a Ordem do Dia.</Alerta>;
  const [produtos, ultima] = await Promise.all([
    prisma.produto.findMany({ where: { tenantId: ctx.tenantId, ativo: true, statusFormula: "APROVADA" }, orderBy: [{ grupoSensibilidade: "asc" }, { codigo: "asc" }] }),
    // última ração produzida: sugere a "última ração do dia anterior"
    prisma.producaoOrdem.findFirst({ where: { tenantId: ctx.tenantId, excluidoEm: null }, orderBy: { dataHoraInicio: "desc" }, select: { produtoId: true } }),
  ]);
  const semGrupo = produtos.filter((p) => p.grupoSensibilidade == null).length;
  return (
    <FormOrdemDia
      produtos={produtos.map((p) => ({ id: p.id, rotulo: `${p.codigo} · ${p.nome}`, grupo: p.grupoSensibilidade, pesoSacariaKg: num(p.pesoSacariaKg), bateladaKg: num(p.tamanhoBateladaKg) }))}
      hoje={chaveDia(new Date())}
      fubaPadrao={FUBA_POR_LIMPEZA_PADRAO_KG}
      ultimaAnterior={ultima?.produtoId ?? ""}
      semGrupo={semGrupo}
      usuario={ctx.nome}
    />
  );
}
