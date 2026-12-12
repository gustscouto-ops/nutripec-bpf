"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AssinaturasControle, type Pessoa } from "@/components/assinaturas-controle";
import { Alerta, Campo } from "@/components/ui";
import { codigoLoteFlushing, ordenarPelaMatriz, planejar } from "@/lib/ordem-dia-regras";
import { acaoCriarOrdemDia } from "./actions";

export type ProdutoOrdem = {
  id: string;
  rotulo: string;
  grupo: number | null;
  pesoSacariaKg: number;
  bateladaKg: number;
  flushingNome: string | null;
  flushingCodigo: string | null;
};
type Linha = { chave: number; produtoId: string; batidas: number; sacariaKg: number; fubaKg: string };

const SACARIAS = [25, 30, 40, 50];
let seq = 1;
const kgFmt = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const numero = (v: string) => Number(v.replace(",", "."));

/** RQ 5.1 — Montagem da Ordem de Produção do Dia: produto, nº de batidas e sacaria; lote e flushing calculados pela matriz (PL 01). */
export function FormOrdemDia({
  produtos,
  hoje,
  fubaPadrao,
  ultimaAnterior,
  monitores,
  usuarioId,
}: {
  produtos: ProdutoOrdem[];
  hoje: string;
  fubaPadrao: number;
  ultimaAnterior: string;
  monitores: Pessoa[];
  usuarioId: string;
}) {
  const router = useRouter();
  const [data, setData] = useState(hoje);
  const [produtoId, setProdutoId] = useState("");
  const [batidas, setBatidas] = useState("1");
  const [sacaria, setSacaria] = useState("");
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [anterior, setAnterior] = useState(ultimaAnterior);
  const [fuba, setFuba] = useState(String(fubaPadrao));
  const [observacoes, setObservacoes] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const porId = new Map(produtos.map((p) => [p.id, p]));
  const [AAAA, MM, DD] = data.split("-");
  const AA = (AAAA ?? "").slice(2);

  const plano = useMemo(
    () =>
      planejar(
        linhas.map((l) => {
          const p = porId.get(l.produtoId)!;
          return { produtoId: l.produtoId, quantidadeKg: l.batidas * p.bateladaKg, grupo: p.grupo, pesoSacariaKg: l.sacariaKg, fubaKg: numero(l.fubaKg) || null };
        }),
        porId.get(anterior)?.grupo ?? null,
        numero(fuba) || fubaPadrao,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [linhas, anterior, fuba],
  );
  const flushingDe = (i: number) => {
    const residuo = i === 0 ? porId.get(anterior) : porId.get(linhas[i - 1].produtoId);
    return { nome: residuo?.flushingNome ?? "Flushing", codigo: residuo?.flushingCodigo ?? "FL" };
  };
  const totalKg = plano.reduce((s, p) => s + p.quantidadeKg, 0);
  const totalSacos = plano.reduce((s, p) => s + p.sacos, 0);

  function incluir() {
    setErro(null);
    const p = porId.get(produtoId);
    const n = numero(batidas);
    if (!p) return setErro("Escolha o produto / fórmula.");
    if (!(n > 0)) return setErro("Informe o nº de batidas.");
    const s = numero(sacaria) || p.pesoSacariaKg || 1;
    setLinhas([...linhas, { chave: seq++, produtoId: p.id, batidas: n, sacariaKg: s, fubaKg: "" }]);
    setProdutoId("");
    setBatidas("1");
    setSacaria("");
  }
  const mover = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= linhas.length) return;
    const n = [...linhas];
    [n[i], n[j]] = [n[j], n[i]];
    setLinhas(n);
  };
  const ordenar = () => setLinhas(ordenarPelaMatriz(linhas.map((l) => ({ ...l, grupo: porId.get(l.produtoId)?.grupo ?? null }))).map(({ grupo: _g, ...l }) => l));

  function registrar(monitorId: string, senha: string, gerarPdf: boolean) {
    setErro(null);
    setOk(null);
    iniciar(async () => {
      const r = await acaoCriarOrdemDia(
        {
          data,
          fubaPorLimpezaKg: numero(fuba) || null,
          ultimaRacaoAnteriorId: anterior || null,
          observacoes,
          itens: linhas.map((l, i) => ({ produtoId: l.produtoId, batidas: l.batidas, sacariaKg: l.sacariaKg, fubaKg: plano[i]?.limpezaPrevia ? numero(l.fubaKg) || null : null })),
        },
        monitorId,
        senha,
      );
      if (!r.ok) return setErro(r.erro);
      if (gerarPdf) window.open(`/api/ordem-dia/${r.dados!.id}/pdf`, "_blank");
      setLinhas([]);
      setObservacoes("");
      setOk(r.mensagem ?? "Ordem de produção do dia salva no arquivo.");
      router.refresh();
    });
  }

  const sacariaPadrao = porId.get(produtoId)?.pesoSacariaKg;
  return (
    <section className="cartao space-y-4">
      <h2 className="font-semibold">Montagem da Ordem de Produção do Dia</h2>
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr_7rem_8rem_auto] sm:items-end">
        <Campo rotulo="Data Ordem">
          <input type="date" value={data} onChange={(e) => setData(e.target.value)} className="campo" />
        </Campo>
        <Campo rotulo="Produto / Fórmula">
          <select value={produtoId} onChange={(e) => setProdutoId(e.target.value)} className="campo">
            <option value="">Selecione…</option>
            {produtos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.rotulo}
                {p.grupo != null ? ` (grupo ${p.grupo})` : " (sem grupo no PL 01)"}
              </option>
            ))}
          </select>
        </Campo>
        <Campo rotulo="Nº Batidas">
          <input value={batidas} onChange={(e) => setBatidas(e.target.value)} inputMode="decimal" className="campo text-right" />
        </Campo>
        <Campo rotulo="Sacaria (kg)">
          <select value={sacaria} onChange={(e) => setSacaria(e.target.value)} className="campo">
            <option value="">{sacariaPadrao ? `Padrão (${kgFmt(sacariaPadrao)})` : "Padrão"}</option>
            {[...new Set([...SACARIAS, ...(sacariaPadrao ? [sacariaPadrao] : [])])].sort((a, b) => a - b).map((s) => (
              <option key={s} value={s}>{kgFmt(s)}</option>
            ))}
          </select>
        </Campo>
        <button type="button" onClick={incluir} className="btn-primario h-10">Incluir</button>
      </div>

      <div className="overflow-x-auto">
        <table className="tabela">
          <thead>
            <tr>
              <th>Seq</th>
              <th>Produto</th>
              <th>Lote</th>
              <th className="text-right">Batidas</th>
              <th className="text-right">Total kg</th>
              <th className="text-right">Sacaria</th>
              <th>Flushing automático</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {linhas.length === 0 && (
              <tr>
                <td colSpan={8} className="py-6 text-center text-sm text-slate-500">Inclua os produtos do dia. O lote e o flushing saem automáticos pela matriz de sensibilidade (PL 01).</td>
              </tr>
            )}
            {linhas.map((l, i) => {
              const p = plano[i];
              const prod = porId.get(l.produtoId)!;
              const fl = flushingDe(i);
              return (
                <tr key={l.chave}>
                  <td className="font-semibold">{p?.numeroOrdem ?? i + 1}º</td>
                  <td>
                    {prod.rotulo}
                    <div className="text-xs text-slate-500">{prod.grupo != null ? `Grupo ${prod.grupo}` : "Sem grupo no PL 01"}</div>
                  </td>
                  <td className="font-mono whitespace-nowrap">🔒 {String(p?.numeroOrdem ?? i + 1).padStart(2, "0")}-{DD}{MM}{AA}</td>
                  <td className="text-right tabular-nums">{kgFmt(l.batidas)}</td>
                  <td className="text-right tabular-nums">{kgFmt(p?.quantidadeKg ?? 0)}</td>
                  <td className="text-right tabular-nums">
                    {kgFmt(l.sacariaKg)} kg
                    <div className="text-xs text-slate-500">{kgFmt(p?.sacos ?? 0)} sacos</div>
                  </td>
                  <td>
                    {p?.limpezaPrevia ? (
                      <span className="font-semibold text-red-700">
                        SIM ({fl.nome.toUpperCase()} • {codigoLoteFlushing(fl.codigo, p.numeroFlushing ?? i + 1, DD, MM, AA)})
                        <div className="mt-1 flex items-center gap-1 text-xs font-normal text-slate-600">
                          {p.numeroFlushing}º da ordem, antes desta ração ·
                          <input
                            value={l.fubaKg}
                            onChange={(e) => setLinhas(linhas.map((x) => (x.chave === l.chave ? { ...x, fubaKg: e.target.value } : x)))}
                            placeholder={fuba}
                            inputMode="decimal"
                            className="campo h-7 w-20 px-2 text-right text-xs"
                            aria-label="Quantidade de flushing (kg)"
                          />
                          kg
                        </div>
                      </span>
                    ) : (
                      <span className="text-emerald-700">NÃO</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap">
                    <button type="button" onClick={() => mover(i, -1)} className="px-1 text-slate-500" aria-label="Subir">▲</button>
                    <button type="button" onClick={() => mover(i, 1)} className="px-1 text-slate-500" aria-label="Descer">▼</button>
                    <button type="button" onClick={() => setLinhas(linhas.filter((x) => x.chave !== l.chave))} className="px-1 text-red-600" aria-label="Remover">✕</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {linhas.length > 0 && (
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={4}>Total produzido no dia</td>
                <td className="text-right tabular-nums">{kgFmt(totalKg)}</td>
                <td className="text-right tabular-nums">{kgFmt(totalSacos)} sacos</td>
                <td colSpan={2}>{plano.filter((p) => p.limpezaPrevia).length} flushing(s)</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {linhas.length > 1 && (
        <button type="button" onClick={ordenar} className="btn-secundario">Ordenar pela matriz de sensibilidade</button>
      )}

      <details className="rounded-lg border border-slate-200 p-3 text-sm">
        <summary className="cursor-pointer font-medium">Última ração do dia anterior, quantidade do flushing e observações</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Campo rotulo="Última ração do dia anterior" ajuda="Define se a 1ª ração do dia precisa de flushing.">
            <select value={anterior} onChange={(e) => setAnterior(e.target.value)} className="campo">
              <option value="">Não informada / linha limpa</option>
              {produtos.map((p) => <option key={p.id} value={p.id}>{p.rotulo}</option>)}
            </select>
          </Campo>
          <Campo rotulo="Quantidade padrão de cada flushing (kg)" ajuda="Pode mudar em cada flushing na tabela. O kg realmente usado é registrado depois, na ordem salva.">
            <input value={fuba} onChange={(e) => setFuba(e.target.value)} inputMode="decimal" className="campo" />
          </Campo>
          <div className="sm:col-span-2">
            <Campo rotulo="Observações">
              <textarea value={observacoes} onChange={(e) => setObservacoes(e.target.value)} rows={2} className="campo" />
            </Campo>
          </div>
        </div>
      </details>

      {erro && <Alerta>{erro}</Alerta>}
      {ok && <Alerta tipo="sucesso">{ok}</Alerta>}
      {linhas.length > 0 && (
        <AssinaturasControle
          codigo="RQ 5.1"
          monitores={monitores}
          usuarioId={usuarioId}
          pendente={pendente}
          onRegistrar={registrar}
          rotulos={["Salvar no Arquivo", "Salvar e Gerar PDF"]}
        />
      )}
    </section>
  );
}
