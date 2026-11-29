import { exigirCtx } from "@/lib/auth";
import { Cabecalho, Selo } from "@/components/ui";
import { dataHora } from "@/lib/formato";
import { painelFuncionalidades } from "@/lib/servicos/funcionalidades";
import { definirFuncionalidade } from "./actions";

export const metadata = { title: "Funcionalidades" };

export default async function Funcionalidades() {
  const ctx = await exigirCtx("funcionalidades:liberar");
  const lista = await painelFuncionalidades(ctx.tenantId);
  return (
    <div className="mx-auto max-w-3xl">
      <Cabecalho
        titulo="Funcionalidades da fábrica"
        subtitulo="Somente o Administrador liga ou desliga. Funcionalidade nova chega desligada e só aparece para a equipe depois que você ativar. Desligar não apaga nada: os registros continuam guardados e voltam a aparecer ao religar."
      />
      <ul className="space-y-3">
        {lista.map((f) => (
          <li key={f.chave} className="cartao flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold">{f.nome}</h2>
                {f.ativa ? <Selo cor="verde">Ligada</Selo> : <Selo cor="cinza">Desligada</Selo>}
                {!f.padrao && !f.escolha && <Selo cor="azul">Nova · aguardando liberação</Selo>}
              </div>
              <p className="mt-1 text-sm text-slate-600">{f.descricao}</p>
              <p className="mt-1 text-xs text-slate-500">
                {f.escolha ? `${f.ativa ? "Ligada" : "Desligada"} por ${f.escolha.por} em ${dataHora(f.escolha.em)}` : f.padrao ? "Ligada desde a instalação" : "Ainda não liberada"}
              </p>
            </div>
            <form action={definirFuncionalidade.bind(null, f.chave, !f.ativa)} className="shrink-0">
              <button className={f.ativa ? "btn-secundario w-full sm:w-auto" : "btn-primario w-full sm:w-auto"}>{f.ativa ? "Desligar" : "Ligar"}</button>
            </form>
          </li>
        ))}
      </ul>
    </div>
  );
}
