"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Assinatura } from "@/components/assinatura";
import { Alerta, Campo } from "@/components/ui";
import { ordenarPelaMatriz, planejar } from "@/lib/ordem-dia-regras";
import { acaoCriarOrdemDia } from "../actions";

type Produto = { id: string; rotulo: string; grupo: number | null; pesoSacariaKg: number; bateladaKg: number };
type Linha = { chave: number; produtoId: string; kg: string; limpeza: boolean };

let seq = 1;
const nova = (): Linha => ({ chave: seq++, produtoId: "", kg: "", limpeza: false });

export function FormOrdemDia({ produtos, hoje, fubaPadrao, ultimaAnterior, semGrupo, usuario }: { produtos: Produto[]; hoje: string; fubaPadrao: number; ultimaAnterior: string; semGrupo: number; usuario: string }) {
  const router = useRouter();
  const [data, setData] = useState(hoje);
  const [fuba, setFuba] = useState(String(fubaPadrao));
  const [anterior, setAnterior] = useState(ultimaAnterior);
  const [observacoes, setObservacoes] = useState("");
  const [linhas, setLinhas] = useState<Linha[]>([nova()]);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const porId = new Map(produtos.map((p) => [p.id, p]));

  const validas = linhas.filter((l) => l.produtoId && Number(l.kg.replace(",", ".")) > 0);
  const plano = useMemo(
    () =>
      planejar(
        validas.map((l) => ({ produtoId: l.produtoId, quantidadeKg: Number(l.kg.replace(",", ".")), limpezaPrevia: l.limpeza, grupo: porId.get(l.produtoId)?.grupo ?? null, pesoSacariaKg: porId.get(l.produtoId)?.pesoSacariaKg ?? 1 })),
        porId.get(anterior)?.grupo ?? null,
        Number(fuba.replace(",", ".")) || fubaPadrao,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [linhas, anterior, fuba],
  );
  const planoPorChave = new Map(validas.map((l, i) => [l.chave, plano[i]]));
  const total = plano.reduce((s, p) => s + p.quantidadeKg, 0);
  const sacos = plano.reduce((s, p) => s + p.sacos, 0);
  const limpezas = plano.filter((p) => p.limpezaPrevia).length;

  const mudar = (chave: number, campo: Partial<Linha>) => setLinhas(linhas.map((l) => (l.chave === chave ? { ...l, ...campo } : l)));
  const mover = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= linhas.length) return;
    const n = [...linhas];
    [n[i], n[j]] = [n[j], n[i]];
    setLinhas(n);
  };
  const ordenar = () => setLinhas(ordenarPelaMatriz(linhas.map((l) => ({ ...l, grupo: porId.get(l.produtoId)?.grupo ?? null }))).map(({ grupo: _g, ...l }) => l));

  function assinar(senha: string) {
    setErro(null);
    iniciar(async () => {
      const r = await acaoCriarOrdemDia(
        {
          data,
          fubaPorLimpezaKg: Number(fuba.replace(",", ".")) || null,
          ultimaRacaoAnteriorId: anterior || null,
          observacoes,
          itens: validas.map((l) => ({ produtoId: l.produtoId, quantidadeKg: Number(l.kg.replace(",", ".")), limpezaPrevia: l.limpeza })),
        },
        senha,
      );
      if (!r.ok) return setErro(r.erro);
      router.push(`/ordem-do-dia/${r.dados!.id}?novo=1`);
    });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-10">
      <div>
        <div className="text-xs font-semibold tracking-wide text-marca-700 uppercase">POP 05 · Registro 02 — Montagem da ordem de produção</div>
        <h1 className="text-2xl font-bold">Nova Ordem do Dia</h1>
        <p className="text-sm text-slate-600">Liste as rações do dia. O sistema calcula sacos, limpezas obrigatórias pela matriz de sensibilidade e o fubá de cada limpeza.</p>
      </div>
      {semGrupo > 0 && (
        <Alerta tipo="aviso">
          {semGrupo} produto(s) sem grupo da matriz de sensibilidade: a limpeza deles não é calculada. Defina o grupo em <Link href="/produtos" className="link">Produtos e fórmulas</Link>.
        </Alerta>
      )}

      <section className="cartao grid gap-4 sm:grid-cols-3">
        <Campo rotulo="Data de produção *"><input type="date" value={data} onChange={(e) => setData(e.target.value)} className="campo" /></Campo>
        <Campo rotulo="Fubá por limpeza (kg)"><input value={fuba} onChange={(e) => setFuba(e.target.value)} inputMode="decimal" className="campo" /></Campo>
        <Campo rotulo="Última ração do dia anterior" ajuda="Define se a 1ª ração precisa de limpeza.">
          <select value={anterior} onChange={(e) => setAnterior(e.target.value)} className="campo">
            <option value="">Não informada / linha limpa</option>
            {produtos.map((p) => <option key={p.id} value={p.id}>{p.rotulo}{p.grupo != null ? ` (grupo ${p.grupo})` : ""}</option>)}
          </select>
        </Campo>
      </section>

      <section className="cartao space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Sequência das rações</h2>
          <button type="button" onClick={ordenar} className="btn-secundario">Ordenar pela matriz de sensibilidade</button>
        </div>
        <div className="overflow-x-auto">
          <table className="tabela">
            <thead>
              <tr>
                <th>Ordem</th>
                <th>Produto a fabricar</th>
                <th className="w-32">Quantidade (kg)</th>
                <th className="text-right">Sacos</th>
                <th>Grupo</th>
                <th>Limpeza prévia</th>
                <th className="text-right">Fubá</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => {
                const p = planoPorChave.get(l.chave);
                const prod = porId.get(l.produtoId);
                return (
                  <tr key={l.chave}>
                    <td className="font-semibold">{p ? `${p.sequencia}º` : "—"}</td>
                    <td className="min-w-64">
                      <select value={l.produtoId} onChange={(e) => mudar(l.chave, { produtoId: e.target.value, kg: l.kg || String(porId.get(e.target.value)?.bateladaKg ?? "") })} className="campo">
                        <option value="">Selecione…</option>
                        {produtos.map((x) => <option key={x.id} value={x.id}>{x.rotulo}</option>)}
                      </select>
                    </td>
                    <td><input value={l.kg} onChange={(e) => mudar(l.chave, { kg: e.target.value })} inputMode="decimal" className="campo text-right" /></td>
                    <td className="text-right tabular-nums">{p ? p.sacos.toLocaleString("pt-BR") : "—"}</td>
                    <td>{prod?.grupo ?? "—"}</td>
                    <td>
                      {p?.limpezaObrigatoria ? (
                        <span className="font-semibold text-amber-800">Obrigatória</span>
                      ) : (
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={l.limpeza} onChange={(e) => mudar(l.chave, { limpeza: e.target.checked })} /> {l.limpeza ? "Sim" : "Não"}
                        </label>
                      )}
                    </td>
                    <td className="text-right tabular-nums">{p?.fubaKg ? `${p.fubaKg} kg` : "—"}</td>
                    <td className="whitespace-nowrap">
                      <button type="button" onClick={() => mover(i, -1)} className="px-1 text-slate-500" aria-label="Subir">▲</button>
                      <button type="button" onClick={() => mover(i, 1)} className="px-1 text-slate-500" aria-label="Descer">▼</button>
                      <button type="button" onClick={() => setLinhas(linhas.filter((x) => x.chave !== l.chave))} className="px-1 text-red-600" aria-label="Remover">✕</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <button type="button" onClick={() => setLinhas([...linhas, nova()])} className="text-sm font-medium text-marca-700">+ adicionar ração</button>
        <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-4">
          <div><div className="rotulo">Rações no dia</div><b>{plano.length}</b></div>
          <div><div className="rotulo">Total a produzir</div><b>{total.toLocaleString("pt-BR")} kg</b></div>
          <div><div className="rotulo">Total de sacos</div><b>{sacos.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}</b></div>
          <div><div className="rotulo">Limpezas / fubá</div><b>{limpezas} · {plano.reduce((s, p) => s + p.fubaKg, 0).toLocaleString("pt-BR")} kg</b></div>
        </div>
        <Campo rotulo="Observações"><textarea value={observacoes} onChange={(e) => setObservacoes(e.target.value)} rows={2} className="campo" /></Campo>
      </section>

      {erro && <Alerta>{erro}</Alerta>}
      {plano.length > 0 && (
        <Assinatura
          declaracao={`Eu, ${usuario}, monto a Ordem do Dia de ${data.split("-").reverse().join("/")} com ${plano.length} ração(ões) na sequência acima.`}
          rotuloBotao="Assinar Ordem do Dia"
          pendente={pendente}
          onAssinar={assinar}
        />
      )}
    </div>
  );
}
