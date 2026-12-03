import Link from "next/link";
import { exigirCtx } from "@/lib/auth";
import { prisma, num } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { chaveDia } from "@/lib/agenda";
import { BotaoLink, Cabecalho, Selo, Vazio } from "@/components/ui";
import { dataHora, kg, numero } from "@/lib/formato";

export const metadata = { title: "Ordem do Dia (POP 05)" };

/**
 * Ordens do Dia. O RT vê todas; quem só lança vê as de hoje em diante (é o planejamento que vai executar).
 */
export default async function OrdensDoDia() {
  const ctx = await exigirCtx();
  const verTudo = pode(ctx, "controles:ver");
  const hoje = chaveDia(new Date());
  const ordens = await prisma.ordemDia.findMany({
    where: { tenantId: ctx.tenantId, excluidoEm: null, ...(verTudo ? {} : { data: { gte: hoje } }) },
    include: { itens: { include: { producao: { select: { id: true } } } } },
    orderBy: [{ data: "desc" }, { numero: "desc" }],
    take: 120,
  });
  const conferidas = new Set(
    (await prisma.controleVerificacao.findMany({ where: { tenantId: ctx.tenantId, tipo: "ORDEM_DIA", registroId: { in: ordens.map((o) => o.id) } }, select: { registroId: true } })).map((v) => v.registroId),
  );
  return (
    <div className="mx-auto max-w-6xl">
      <Cabecalho
        titulo="Ordem do Dia"
        subtitulo="POP 05 · Registro 02 — Montagem da ordem de produção: sequência das rações pela matriz de sensibilidade, limpezas (flushing) e lote de cada ordem."
        acoes={pode(ctx, "operacao:registrar") && <BotaoLink href="/ordem-do-dia/nova">+ Nova Ordem do Dia</BotaoLink>}
      />
      {!verTudo && <p className="mb-3 text-sm text-slate-600">Você vê as Ordens do Dia de hoje em diante. As anteriores ficam com o RT.</p>}
      <div className="cartao overflow-x-auto p-0 sm:p-0">
        {ordens.length ? (
          <table className="tabela">
            <thead>
              <tr>
                <th>Data de produção</th>
                <th>Nº</th>
                <th className="text-right">Rações</th>
                <th className="text-right">Total</th>
                <th className="text-right">Sacos</th>
                <th className="text-right">Limpezas</th>
                <th>Produzidas</th>
                <th>Montada por</th>
              </tr>
            </thead>
            <tbody>
              {ordens.map((o) => {
                const total = o.itens.reduce((s, i) => s + num(i.quantidadeKg), 0);
                const sacos = o.itens.reduce((s, i) => s + num(i.sacos), 0);
                const feitas = o.itens.filter((i) => i.producao).length;
                return (
                  <tr key={o.id}>
                    <td className="font-semibold"><Link href={`/ordem-do-dia/${o.id}`} className="link">{o.data.split("-").reverse().join("/")}</Link></td>
                    <td className="font-mono">{String(o.numero).padStart(4, "0")}</td>
                    <td className="text-right tabular-nums">{o.itens.length}</td>
                    <td className="text-right tabular-nums">{kg(total)}</td>
                    <td className="text-right tabular-nums">{numero(sacos, 0)}</td>
                    <td className="text-right tabular-nums">{o.itens.filter((i) => i.limpezaPrevia).length}</td>
                    <td><Selo cor={feitas === o.itens.length ? "verde" : feitas ? "azul" : "cinza"}>{feitas}/{o.itens.length}</Selo></td>
                    <td>
                      {o.userNome}
                      <div className="text-xs text-slate-500">{dataHora(o.createdAt)}</div>
                      {verTudo && <div className="mt-1"><Selo cor={conferidas.has(o.id) ? "verde" : "amarelo"}>{conferidas.has(o.id) ? "Conferida" : "A conferir"}</Selo></div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <Vazio>Nenhuma Ordem do Dia montada.</Vazio>
        )}
      </div>
    </div>
  );
}
