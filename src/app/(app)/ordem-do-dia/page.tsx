import Link from "next/link";
import { exigirCtx } from "@/lib/auth";
import { prisma, num } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { chaveDia } from "@/lib/agenda";
import { Alerta, Cabecalho, Selo, Vazio } from "@/components/ui";
import { kg, numero } from "@/lib/formato";
import { assinantesDaEmpresa } from "@/lib/servicos/fornecedor";
import { FUBA_POR_LIMPEZA_PADRAO_KG, ordemDiaArquivadaAte } from "@/lib/servicos/ordem-dia";
import { FormOrdemDia } from "./form";

export const metadata = { title: "Montagem da Ordem de Produção do Dia (RQ 5.1)" };

/**
 * POP 05 · RQ 5.1 — Montagem da Ordem de Produção do Dia: formulário + arquivo das ordens salvas com PDF.
 * O RT vê todas; quem só lança vê as de hoje em diante (é o planejamento que vai executar).
 */
export default async function OrdensDoDia() {
  const ctx = await exigirCtx();
  const verTudo = pode(ctx, "controles:ver");
  const lanca = pode(ctx, "operacao:registrar");
  const hoje = chaveDia(new Date());
  const [ordens, produtos, ultima, pessoas] = await Promise.all([
    prisma.ordemDia.findMany({
      where: { tenantId: ctx.tenantId, excluidoEm: null, ...(verTudo ? {} : { data: { gte: hoje } }) },
      include: { itens: { include: { producao: { select: { id: true } } } } },
      orderBy: [{ data: "desc" }, { numero: "desc" }],
      take: 120,
    }),
    prisma.produto.findMany({
      where: { tenantId: ctx.tenantId, ativo: true, statusFormula: "APROVADA" },
      include: { tipoFlushing: true },
      orderBy: [{ grupoSensibilidade: "asc" }, { ordemMatriz: "asc" }, { nome: "asc" }],
    }),
    prisma.producaoOrdem.findFirst({ where: { tenantId: ctx.tenantId, excluidoEm: null }, orderBy: { dataHoraInicio: "desc" }, select: { produtoId: true } }),
    assinantesDaEmpresa(ctx.tenantId),
  ]);
  const conferidas = new Map(
    (await prisma.controleVerificacao.findMany({ where: { tenantId: ctx.tenantId, tipo: "ORDEM_DIA", registroId: { in: ordens.map((o) => o.id) } }, select: { registroId: true, nome: true } })).map((v) => [v.registroId, v.nome]),
  );
  const semGrupo = produtos.filter((p) => p.grupoSensibilidade == null).length;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Cabecalho
        titulo="Montagem da Ordem de Produção do Dia (RQ 5.1)"
        subtitulo="POP 05 · Sequência das rações pela matriz de sensibilidade (PL 01), lote automático (nº da ordem + data) e flushing identificado quando necessário."
        acoes={<a href="/matriz-sensibilidade" className="btn-secundario">PL 01 · Matriz de Sensibilidade</a>}
      />
      {lanca && semGrupo > 0 && (
        <Alerta tipo="aviso">
          {semGrupo} produto(s) fora da matriz de sensibilidade: o flushing deles não é calculado. O RT inclui em <Link href="/matriz-sensibilidade" className="link">PL 01 · Matriz de Sensibilidade</Link>.
        </Alerta>
      )}
      {lanca && (
        <FormOrdemDia
          produtos={produtos.map((p) => ({
            id: p.id,
            rotulo: `${p.codigo} · ${p.nome}`,
            grupo: p.grupoSensibilidade,
            pesoSacariaKg: num(p.pesoSacariaKg),
            bateladaKg: num(p.tamanhoBateladaKg),
            flushingNome: p.tipoFlushing?.ativo ? p.tipoFlushing.nome : null,
            flushingCodigo: p.tipoFlushing?.ativo ? p.tipoFlushing.codigo : null,
          }))}
          hoje={hoje}
          fubaPadrao={FUBA_POR_LIMPEZA_PADRAO_KG}
          ultimaAnterior={ultima?.produtoId ?? ""}
          monitores={pessoas.monitores}
          usuarioId={ctx.userId}
        />
      )}

      <section className="cartao overflow-x-auto p-0 sm:p-0">
        <div className="p-4 sm:p-5">
          <h2 className="font-semibold">Arquivo de Ordens do Dia Salvas &amp; PDFs</h2>
          <p className="text-sm text-slate-600">Guardadas por 2 anos e excluídas automaticamente depois do prazo.</p>
          {!verTudo && <p className="text-sm text-slate-600">Você vê as ordens de hoje em diante. As anteriores ficam com o RT.</p>}
        </div>
        {ordens.length ? (
          <table className="tabela">
            <thead>
              <tr>
                <th>Data</th>
                <th>Nº</th>
                <th className="text-right">Produtos</th>
                <th className="text-right">Total</th>
                <th className="text-right">Sacos</th>
                <th className="text-right">Flushing</th>
                <th>Produzidas</th>
                <th>Assinaturas</th>
                <th>Guarda</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {ordens.map((o) => {
                const total = o.itens.reduce((s, i) => s + num(i.quantidadeKg), 0);
                const sacos = o.itens.reduce((s, i) => s + num(i.sacos), 0);
                const feitas = o.itens.filter((i) => i.producao).length;
                const rt = conferidas.get(o.id);
                return (
                  <tr key={o.id}>
                    <td className="font-semibold"><Link href={`/ordem-do-dia/${o.id}`} className="link">{o.data.split("-").reverse().join("/")}</Link></td>
                    <td className="font-mono">{String(o.numero).padStart(4, "0")}</td>
                    <td className="text-right tabular-nums">{o.itens.length}</td>
                    <td className="text-right tabular-nums">{kg(total)}</td>
                    <td className="text-right tabular-nums">{numero(sacos, 0)}</td>
                    <td className="text-right tabular-nums">{o.itens.filter((i) => i.limpezaPrevia).length}</td>
                    <td><Selo cor={feitas === o.itens.length ? "verde" : feitas ? "azul" : "cinza"}>{feitas}/{o.itens.length}</Selo></td>
                    <td className="text-sm">
                      <div>Monitor: {o.userNome}</div>
                      {rt ? <Selo cor="verde">RT: {rt}</Selo> : <Selo cor="amarelo">Aguardando RT</Selo>}
                    </td>
                    <td className="text-xs text-slate-600">até {ordemDiaArquivadaAte(o.data).split("-").reverse().join("/")}</td>
                    <td className="whitespace-nowrap">
                      <div className="flex flex-col gap-1">
                        <a href={`/api/ordem-dia/${o.id}/pdf`} target="_blank" className="text-sm font-medium text-marca-700">PDF</a>
                        {verTudo && !rt && <Link href={`/ordem-do-dia/${o.id}`} className="text-sm font-medium text-marca-700">Assinar (RT)</Link>}
                        <Link href={`/ordem-do-dia/${o.id}`} className="text-sm font-medium text-slate-700">Abrir</Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="p-4"><Vazio>Nenhuma ordem de produção do dia salva.</Vazio></div>
        )}
      </section>
    </div>
  );
}
