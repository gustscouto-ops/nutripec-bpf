import { LIMITE_FALTAS, penalidades, type ItemAvaliacao } from "@/lib/servicos/avaliacao-fornecedor-regras";

/** Faltas do fornecedor em cada característica da avaliação de entrada (RQ 1.2) no ano. */
export function TabelaFaltas({ itens }: { itens: ItemAvaliacao[] }) {
  return (
    <table className="tabela">
      <thead>
        <tr>
          <th>Item</th>
          <th>Característica avaliada (RQ 1.2)</th>
          <th className="text-center">Faltas</th>
          <th>Entradas com falta</th>
          <th>Situação</th>
        </tr>
      </thead>
      <tbody>
        {itens.map((i, k) => {
          const limite = i.faltas >= LIMITE_FALTAS;
          return (
            <tr key={i.id} className={limite ? "bg-red-50" : undefined}>
              <td className="font-mono font-semibold">{String(k + 1).padStart(2, "0")}</td>
              <td>{i.rotulo}</td>
              <td className={`text-center font-semibold ${limite ? "text-red-700" : i.faltas ? "text-amber-800" : "text-slate-500"}`}>{i.faltas}</td>
              <td className="text-xs text-slate-600">{i.ocorrencias.map((o) => `${o.lote} (${o.data})`).join(" · ") || "—"}</td>
              <td>
                {limite ? (
                  <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-semibold text-red-800">Reprova</span>
                ) : i.faltas ? (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">Atenção</span>
                ) : (
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold text-emerald-800">OK</span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Quadro do modelo da fábrica: "Nome da penalidade ocorrida no decorrer do ano para o fornecedor" | Data. */
export function TabelaPenalidades({ itens }: { itens: ItemAvaliacao[] }) {
  const lista = penalidades(itens);
  return (
    <div className="overflow-hidden rounded-xl border border-slate-300">
      <table className="w-full text-sm">
        <thead className="bg-slate-100">
          <tr>
            <th className="px-3 py-2 text-left font-semibold">Nome da penalidade ocorrida no decorrer do ano para o fornecedor</th>
            <th className="w-28 px-3 py-2 text-center font-semibold">Data</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {lista.length ? (
            lista.map((p, i) => (
              <tr key={i}>
                <td className="px-3 py-1.5">{p.nome}</td>
                <td className="px-3 py-1.5 text-center">{p.data}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td className="px-3 py-2 text-slate-500" colSpan={2}>Nenhuma penalidade no ano.</td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600">Obs.: na terceira mesma penalidade o fornecedor será automaticamente reprovado.</p>
    </div>
  );
}
