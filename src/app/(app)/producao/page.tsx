import { SoAdminRt } from "@/components/so-admin-rt";
import Link from "next/link";
import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { Cabecalho, Vazio, BotaoLink, Selo } from "@/components/ui";
import { ROTULO_TURNO, dataHora, numero } from "@/lib/formato";

export const metadata = { title: "Produção" };

export default async function Producao() {
  const ctx = await exigirCtx();
  if (!pode(ctx, "controles:ver")) return <SoAdminRt titulo="Produção" lancar={{ href: "/producao/nova", rotulo: "+ Lançar produção" }} />;
  const ordens = await prisma.producaoOrdem.findMany({
    where: { tenantId: ctx.tenantId, excluidoEm: null },
    include: {
      produto: { select: { codigo: true, nome: true } },
      expedicoes: { where: { excluidoEm: null }, select: { quantidadeSacas: true } },
      ordemDiaItem: { select: { sequencia: true, ordemDia: { select: { id: true, numero: true } } } },
      _count: { select: { consumos: true } },
    },
    orderBy: { dataHoraInicio: "desc" },
    take: 200,
  });
  const conferidas = new Set(
    (await prisma.controleVerificacao.findMany({ where: { tenantId: ctx.tenantId, tipo: "PRODUCAO", registroId: { in: ordens.map((o) => o.id) } }, select: { registroId: true } })).map((v) => v.registroId),
  );
  return (
    <div className="mx-auto max-w-7xl">
      <Cabecalho
        titulo="Produção"
        subtitulo="POP 09 — cada produção cumpre uma ração da Ordem do Dia (POP 05) e registra os lotes de matéria-prima dosados, o flushing e o lote produzido."
        acoes={pode(ctx, "operacao:registrar") && <BotaoLink href="/producao/nova">+ Lançar produção</BotaoLink>}
      />
      <div className="cartao overflow-x-auto p-0 sm:p-0">
        {ordens.length ? (
          <table className="tabela">
            <thead>
              <tr>
                <th>Lote produzido</th>
                <th>Produto</th>
                <th>Data / seq.</th>
                <th>Ordem do Dia</th>
                <th className="text-right">Bateladas</th>
                <th className="text-right">Sacas (estoque)</th>
                <th>Operador / conferência</th>
              </tr>
            </thead>
            <tbody>
              {ordens.map((o) => {
                const expedido = o.expedicoes.reduce((s, e) => s + e.quantidadeSacas, 0);
                return (
                  <tr key={o.id}>
                    <td className="font-mono font-semibold"><Link href={`/producao/${o.id}`} className="link">{o.codigoLoteProduzido}</Link></td>
                    <td>{o.produto.codigo} · {o.produto.nome}</td>
                    <td className="whitespace-nowrap">{dataHora(o.dataHoraInicio)}<div className="text-xs text-slate-500">{o.sequenciaDia}ª do dia</div></td>
                    <td>
                      {o.ordemDiaItem ? (
                        <Link href={`/ordem-do-dia/${o.ordemDiaItem.ordemDia.id}`} className="link">nº {String(o.ordemDiaItem.ordemDia.numero).padStart(4, "0")} · {o.ordemDiaItem.sequencia}ª</Link>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                      <div className="text-xs text-slate-500">{o.misturador ?? ""} {ROTULO_TURNO[o.turno]}</div>
                    </td>
                    <td className="text-right tabular-nums">{o.numeroBateladas}</td>
                    <td className="text-right tabular-nums">{numero(o.quantidadeSacasProduzidas)}<div className="text-xs text-slate-500">{numero(o.quantidadeSacasProduzidas - expedido)} em estoque</div></td>
                    <td>{o.operadorNome}<div className="mt-1"><Selo cor={conferidas.has(o.id) ? "verde" : "amarelo"}>{conferidas.has(o.id) ? "Conferido" : "A conferir"}</Selo></div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <Vazio>Nenhuma ordem de produção registrada.</Vazio>
        )}
      </div>
    </div>
  );
}
