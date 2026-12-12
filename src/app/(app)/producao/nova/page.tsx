import { ehAdminRt } from "@/lib/permissions";
import { exigirCtx } from "@/lib/auth";
import { prisma, num } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { lotesDisponiveis, TOLERANCIA_DESVIO_PCT } from "@/lib/servicos/producao";
import { flushingDisponivel, itensParaProduzir } from "@/lib/servicos/ordem-dia";
import { Alerta } from "@/components/ui";
import { FormOrdem } from "./form";

export const metadata = { title: "Lançar produção" };

export default async function NovaOrdem({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  const ctx = await exigirCtx();
  if (!pode(ctx, "operacao:registrar")) return <Alerta>Seu perfil não registra produção.</Alerta>;
  const { item } = await searchParams;
  const produtos = await prisma.produto.findMany({
    where: { tenantId: ctx.tenantId, ativo: true, statusFormula: "APROVADA" },
    include: { itens: { include: { materiaPrima: { select: { nomeComercial: true } } }, orderBy: { ordemDosagem: "asc" } } },
    orderBy: { codigo: "asc" },
  });
  const [pendentes, lotes, itens, flushing] = await Promise.all([
    prisma.produto.count({ where: { tenantId: ctx.tenantId, ativo: true, statusFormula: { not: "APROVADA" } } }),
    lotesDisponiveis(ctx.tenantId, [...new Set(produtos.flatMap((p) => p.itens.map((i) => i.materiaPrimaId)))]),
    itensParaProduzir(ctx.tenantId),
    flushingDisponivel(prisma, ctx.tenantId),
  ]);
  return (
    <FormOrdem
      produtos={produtos.map((p) => ({
        id: p.id,
        codigo: p.codigo,
        nome: p.nome,
        versao: p.versaoFormula,
        bateladaKg: num(p.tamanhoBateladaKg),
        sacariaKg: num(p.pesoSacariaKg),
        grupo: p.grupoSensibilidade,
        validadeDias: p.validadeDias,
        itens: p.itens.map((i) => ({ materiaPrimaId: i.materiaPrimaId, nome: i.materiaPrima.nomeComercial, kgBatelada: num(i.quantidadeBateladaKg) })),
      }))}
      lotes={lotes}
      itensOrdem={itens}
      flushing={flushing}
      itemInicial={item}
      tolerancia={TOLERANCIA_DESVIO_PCT}
      usuario={ctx.nome}
      lancamento={!ehAdminRt(ctx)}
      pendentes={pendentes}
    />
  );
}
