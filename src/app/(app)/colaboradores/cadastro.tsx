"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alerta, Campo } from "@/components/ui";
import { acaoExcluirColaborador, acaoSalvarColaborador } from "../epi/actions";

export type ColaboradorTela = { id: string; nome: string; registro: string | null; setor: string | null; funcao: string | null; admissao: string | null };

const vazio = { nome: "", registro: "", setor: "", funcao: "", admissao: "" };

/** Formulário do cadastro de colaboradores (novo ou edição). */
export function FormColaborador({ editar, setores }: { editar?: ColaboradorTela | null; setores: string[] }) {
  const router = useRouter();
  const [dados, setDados] = useState(
    editar ? { nome: editar.nome, registro: editar.registro ?? "", setor: editar.setor ?? "", funcao: editar.funcao ?? "", admissao: editar.admissao ?? "" } : vazio,
  );
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const muda = (k: keyof typeof vazio) => (e: React.ChangeEvent<HTMLInputElement>) => setDados({ ...dados, [k]: e.target.value });
  return (
    <form
      className="cartao space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setErro(null);
        setOk(null);
        iniciar(async () => {
          const r = await acaoSalvarColaborador(editar?.id ?? null, dados);
          if (!r.ok) return setErro(r.erro);
          setOk(r.mensagem ?? "Salvo.");
          if (editar) router.push("/colaboradores");
          else setDados(vazio);
          router.refresh();
        });
      }}
    >
      <h2 className="font-semibold">{editar ? `Editar ${editar.nome}` : "Novo colaborador"}</h2>
      {erro && <Alerta>{erro}</Alerta>}
      {ok && <Alerta tipo="sucesso">{ok}</Alerta>}
      <div className="grid gap-3 sm:grid-cols-6">
        <div className="sm:col-span-4">
          <Campo rotulo="Nome completo *">
            <input value={dados.nome} onChange={muda("nome")} className="campo" required />
          </Campo>
        </div>
        <div className="sm:col-span-2">
          <Campo rotulo="Registro (matrícula)">
            <input value={dados.registro} onChange={muda("registro")} className="campo" />
          </Campo>
        </div>
        <div className="sm:col-span-2">
          <Campo rotulo="Setor">
            <input value={dados.setor} onChange={muda("setor")} className="campo" list="setores" placeholder="Ex.: Produção" />
            <datalist id="setores">
              {setores.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Campo>
        </div>
        <div className="sm:col-span-2">
          <Campo rotulo="Função">
            <input value={dados.funcao} onChange={muda("funcao")} className="campo" placeholder="Ex.: Operador de misturador" />
          </Campo>
        </div>
        <div className="sm:col-span-2">
          <Campo rotulo="Admissão">
            <input type="date" value={dados.admissao} onChange={muda("admissao")} className="campo" />
          </Campo>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-primario" disabled={pendente}>{pendente ? "Salvando…" : editar ? "Salvar alterações" : "Cadastrar colaborador"}</button>
        {editar && (
          <a href="/colaboradores" className="btn-secundario">Cancelar</a>
        )}
      </div>
    </form>
  );
}

/** Exclui do cadastro quem saiu da equipe (pede o motivo). */
export function ExcluirColaborador({ id, nome }: { id: string; nome: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  if (!aberto)
    return (
      <button type="button" onClick={() => setAberto(true)} className="text-sm font-medium text-red-600">
        Excluir
      </button>
    );
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-left">
      <div className="text-sm font-medium text-red-900">Excluir {nome} do cadastro (saiu da equipe)</div>
      <input value={motivo} onChange={(e) => setMotivo(e.target.value)} className="campo" placeholder="Motivo (ex.: desligado em 10/12/2026)" />
      {erro && <Alerta>{erro}</Alerta>}
      <p className="text-xs text-red-800">As fichas de EPI dele ficam guardadas por 2 anos depois da exclusão e então são excluídas sozinhas.</p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pendente}
          className="btn-primario bg-red-600 hover:bg-red-700"
          onClick={() =>
            iniciar(async () => {
              const r = await acaoExcluirColaborador(id, motivo);
              if (!r.ok) return setErro(r.erro);
              router.refresh();
            })
          }
        >
          Confirmar exclusão
        </button>
        <button type="button" onClick={() => setAberto(false)} className="btn-secundario">
          Cancelar
        </button>
      </div>
    </div>
  );
}
