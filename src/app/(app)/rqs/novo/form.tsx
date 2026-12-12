"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Checklist } from "@/components/checklist";
import { Fotos, anexarFotos, type Foto } from "@/components/fotos";
import { Participantes, type PessoaParticipante } from "@/components/participantes";
import { Alerta, Campo } from "@/components/ui";
import { avaliarRespostas, respostaNaoConforme, type CampoRq, type Limites, type Respostas } from "@/lib/rq/campos";
import { acaoCorrigirRq, acaoRegistrarRq } from "../actions";
import { AssinaturasControle, type Pessoa } from "@/components/assinaturas-controle";

/** Alteração de um registro já lançado (antes da assinatura do verificador ou depois da liberação para correção). */
export type Edicao = {
  id: string;
  numero: string;
  respostas: Respostas;
  observacoes: string;
  /** Entrada de MP (RQ 1.2): SIM / NÃO / N.A, NÃO descrito em Observações, e os dados do veículo. */
  recebimento?: { limites: Limites; numeroNf: string; placaVeiculo: string; motorista: string; resumo: string };
  liberacao?: { nome: string; motivo: string } | null;
  voltar: string;
  /** Fotos já anexadas ao registro: na alteração o monitor pode retirar e incluir outras (até o máximo). */
  fotos?: { id: string; descricao: string | null }[];
};

type Modelo = { id: string; codigoRq: string; titulo: string; versao: number; popNumero: number; popTitulo: string; frequencia: string; agendado: boolean };

export function FormRq({
  modelo,
  campos,
  referencia,
  maxFotos,
  usuario,
  lancamento,
  chaveRascunho,
  its,
  monitores,
  usuarioId,
  edicao,
  participantes,
  documento,
}: {
  modelo: Modelo;
  campos: CampoRq[];
  referencia: { rotulo: string; atrasado: boolean; chave: string };
  maxFotos: number;
  usuario: string;
  /** Quem não é Administrador/RT só lança os dados; o Administrador/RT confere e assina. */
  lancamento?: boolean;
  chaveRascunho: string;
  its: { id: string; codigo: string; titulo: string }[];
  monitores: Pessoa[];
  usuarioId: string;
  edicao?: Edicao;
  /** RQ 3.3: pessoas para escolher como participantes (cadastro de colaboradores e monitores). */
  participantes?: { colaboradores: PessoaParticipante[]; monitores: PessoaParticipante[] };
  /** Documento a anexar depois do registro (lista de presença do RQ 3.3, laudo do RQ 4.2). */
  documento?: string;
}) {
  const router = useRouter();
  const [respostas, setRespostas] = useState<Respostas>(edicao?.respostas ?? {});
  const [observacoes, setObservacoes] = useState(edicao?.observacoes ?? "");
  const [motivo, setMotivo] = useState("");
  const [carga, setCarga] = useState({ numeroNf: edicao?.recebimento?.numeroNf ?? "", placaVeiculo: edicao?.recebimento?.placaVeiculo ?? "", motorista: edicao?.recebimento?.motorista ?? "" });
  const receb = edicao?.recebimento;
  // ficha só SIM / NÃO (RQ 1.4, RQ 2.1): lista compacta, com a resposta na frente de cada item
  const fichaSimNao = campos.some((c) => c.tipo === "conformidade" && c.semNa);
  // RQ 3.3: os participantes são escolhidos numa lista própria (cadastro + monitores + nomes novos)
  const campoParticipantes = campos.find((c) => c.participantes);
  const camposChecklist = campoParticipantes ? campos.filter((c) => c !== campoParticipantes) : campos;
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [remover, setRemover] = useState<string[]>([]);
  const fotosAtuais = edicao?.fotos ?? [];
  const mostrarFotos = maxFotos > 0;
  const vagasFotos = Math.max(0, maxFotos - (fotosAtuais.length - remover.length));
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [pendente, iniciar] = useTransition();
  // na Entrada de MP o NÃO é descrito em Observações (vale como descrição de cada item)
  const paraAvaliar = receb && observacoes.trim().length >= 5 ? Object.fromEntries(Object.entries(respostas).map(([k, r]) => [k, { ...r, descricaoNc: observacoes, acaoCorretiva: "Lote em quarentena" }])) : respostas;
  const avaliacao = avaliarRespostas(campos, paraAvaliar, receb?.limites);
  const ncsEncontradas = campos
    .filter((c) => respostaNaoConforme(c, respostas[c.id], receb?.limites))
    .map((c) => ({ campoId: c.id, rotulo: c.rotulo, descricaoNc: (receb ? observacoes : respostas[c.id]?.descricaoNc)?.trim() || "—", acaoCorretiva: (receb ? "Lote em quarentena até a decisão do RT" : respostas[c.id]?.acaoCorretiva)?.trim() || "—" }));

  useEffect(() => {
    const atualizar = () => setOnline(navigator.onLine);
    atualizar();
    window.addEventListener("online", atualizar);
    window.addEventListener("offline", atualizar);
    try {
      const r = edicao ? null : JSON.parse(localStorage.getItem(chaveRascunho) ?? "null");
      if (r) {
        setRespostas(r.respostas ?? {});
        setObservacoes(r.observacoes ?? "");
      }
    } catch {}
    return () => {
      window.removeEventListener("online", atualizar);
      window.removeEventListener("offline", atualizar);
    };
  }, [chaveRascunho, edicao]);
  useEffect(() => {
    if (edicao) return;
    try {
      if (Object.keys(respostas).length || observacoes) localStorage.setItem(chaveRascunho, JSON.stringify({ respostas, observacoes }));
    } catch {}
  }, [respostas, observacoes, chaveRascunho, edicao]);

  function registrar(monitorId: string, senha: string, gerarPdf: boolean) {
    setErro(null);
    setErros(avaliacao.erros);
    if (Object.keys(avaliacao.erros).length) {
      setErro(receb ? "Responda todos os itens. Item com NÃO: descreva o ocorrido em Observações." : "Responda todos os itens. Toda não conformidade exige descrição e ação corretiva imediata.");
      return;
    }
    if (edicao && motivo.trim().length < 5) {
      setErro("Escreva o motivo da alteração.");
      return;
    }
    if (!senha) return setErro("Digite a senha de quem assina o Monitorado por.");
    const fd = new FormData();
    fd.set("senha", senha);
    fd.set("monitorUserId", monitorId);
    if (edicao) fd.set("dados", JSON.stringify({ id: edicao.id, respostas, observacoes, motivo, carga: receb ? carga : undefined, fotosRemover: remover }));
    else fd.set("dados", JSON.stringify({ modeloId: modelo.id, referencia: referencia.chave, respostas, observacoes }));
    anexarFotos(fd, fotos);
    const aba = gerarPdf ? window.open("", "_blank") : null;
    iniciar(async () => {
      const r = edicao ? await acaoCorrigirRq(fd) : await acaoRegistrarRq(fd);
      if (!r.ok) {
        aba?.close();
        setErro(r.erro);
        if (r.campos) setErros(r.campos);
        return;
      }
      if (!edicao) {
        try {
          localStorage.removeItem(chaveRascunho);
        } catch {}
      }
      if (aba) aba.location.href = `/api/rq/${r.dados!.id}/pdf`;
      router.push(edicao ? `${edicao.voltar}${edicao.voltar.includes("?") ? "&" : "?"}alterado=1` : documento && lancamento ? `/lancamentos?lista=${r.dados!.id}` : `/rqs/${r.dados!.id}?novo=1${documento ? "&lista=1" : ""}`);
      router.refresh();
    });
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-10">
      <div>
        <div className="text-xs font-semibold tracking-wide text-marca-700 uppercase">
          POP {String(modelo.popNumero).padStart(2, "0")} · {modelo.popTitulo}
        </div>
        <h1 className="text-2xl font-bold">
          {edicao ? `Alterar ${modelo.codigoRq} nº ${edicao.numero}` : `${modelo.codigoRq} — ${modelo.titulo}`}
        </h1>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <span>{modelo.frequencia}</span>
          <span>· referência: {referencia.rotulo}</span>
          <span>· formulário v{modelo.versao}</span>
          <span>· {usuario}</span>
        </div>
      </div>

      {edicao?.liberacao && (
        <Alerta tipo="aviso">
          Liberado para correção por <b>{edicao.liberacao.nome}</b>: {edicao.liberacao.motivo}
        </Alerta>
      )}
      {receb && <div className="cartao py-3 text-sm">{receb.resumo}. Produto, lote e quantidade não mudam: se estiverem errados, exclua a entrada e lance de novo.</div>}
      {!edicao && referencia.atrasado && (
        <Alerta tipo="aviso">
          Preenchimento <b>fora do prazo</b> ({referencia.rotulo}). O registro ficará marcado como atrasado no histórico e no PDF.
        </Alerta>
      )}
      {!online && <Alerta tipo="aviso">Sem conexão. As respostas ficam salvas neste aparelho; a assinatura é liberada quando a rede voltar.</Alerta>}
      {its.length > 0 && (
        <div className="cartao py-3 text-sm">
          <span className="font-semibold">Instruções de trabalho: </span>
          {its.map((i, n) => (
            <span key={i.id}>
              {n > 0 && " · "}
              <a href={`/instrucoes/${i.id}`} target="_blank" className="link">
                {i.codigo} {i.titulo}
              </a>
            </span>
          ))}
        </div>
      )}

      {receb && (
        <section className="cartao grid gap-3 sm:grid-cols-3">
          <Campo rotulo="Nº Nota Fiscal">
            <input value={carga.numeroNf} onChange={(e) => setCarga({ ...carga, numeroNf: e.target.value })} className="campo" />
          </Campo>
          <Campo rotulo="Placa do veículo">
            <input value={carga.placaVeiculo} onChange={(e) => setCarga({ ...carga, placaVeiculo: e.target.value })} className="campo" />
          </Campo>
          <Campo rotulo="Motorista">
            <input value={carga.motorista} onChange={(e) => setCarga({ ...carga, motorista: e.target.value })} className="campo" />
          </Campo>
        </section>
      )}

      {campoParticipantes && (
        <Participantes
          valor={String(respostas[campoParticipantes.id]?.valor ?? "")}
          onChange={(v) => setRespostas({ ...respostas, [campoParticipantes.id]: { valor: v } })}
          colaboradores={participantes?.colaboradores ?? []}
          monitores={participantes?.monitores ?? []}
          erro={erros[campoParticipantes.id] && avaliacao.erros[campoParticipantes.id]}
        />
      )}

      <Checklist
        campos={camposChecklist}
        respostas={respostas}
        onChange={setRespostas}
        limites={receb?.limites}
        erros={Object.fromEntries(Object.entries(erros).filter(([k]) => avaliacao.erros[k]))}
        {...(receb ? { rotulos: ["SIM", "NÃO", "N.A"] as [string, string, string], ncNasObservacoes: true, compacto: true } : fichaSimNao ? { compacto: true } : {})}
      />

      {ncsEncontradas.length > 0 && <QuadroNcs itens={ncsEncontradas} />}

      <section className="cartao space-y-4">
        <Campo rotulo="Observações gerais">
          <textarea value={observacoes} onChange={(e) => setObservacoes(e.target.value)} rows={2} className="campo" />
        </Campo>
        {mostrarFotos && (
          <div className="space-y-3">
            <div className="rotulo">Evidências fotográficas (opcional, até {maxFotos})</div>
            {fotosAtuais.length > 0 && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {fotosAtuais.map((f, i) => {
                  const sai = remover.includes(f.id);
                  return (
                    <div key={f.id} className={`overflow-hidden rounded-lg border ${sai ? "border-red-300 opacity-50" : "border-slate-200"}`}>
                      <img src={`/api/fotos/${f.id}`} alt={f.descricao ?? `Foto ${i + 1}`} className="aspect-[4/3] w-full object-cover" />
                      <div className="space-y-1 p-2 text-sm">
                        <div className="truncate text-slate-600">{f.descricao || `Foto ${i + 1}`}</div>
                        <button
                          type="button"
                          onClick={() => {
                            if (sai) {
                              if (fotos.length > vagasFotos - 1) return setErro(`O registro pode ter no máximo ${maxFotos} fotos. Retire uma foto nova antes.`);
                              setRemover(remover.filter((x) => x !== f.id));
                            } else setRemover([...remover, f.id]);
                          }}
                          className={`font-medium ${sai ? "text-marca-700" : "text-red-600"}`}
                        >
                          {sai ? "Manter foto" : "Retirar"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {(vagasFotos > 0 || fotos.length > 0) && <Fotos fotos={fotos} onChange={setFotos} max={vagasFotos} />}
          </div>
        )}
        {edicao && (
          <Campo rotulo="Motivo da alteração *">
            <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} className="campo" placeholder="O que foi corrigido e por quê" />
          </Campo>
        )}
      </section>

      {erro && <Alerta>{erro}</Alerta>}

      <AssinaturasControle
        codigo={modelo.codigoRq}
        monitores={monitores}
        usuarioId={usuarioId}
        pendente={pendente || !online}
        onRegistrar={registrar}
        rotulos={edicao ? ["Salvar alteração", "Salvar e Gerar PDF"] : ["Registrar", "Registrar e Gerar PDF"]}
        cancelar={edicao?.voltar ?? "/tarefas"}
      />
    </div>
  );
}

/** Quadro das não conformidades encontradas no preenchimento (cada uma abre uma NC com situação "Aberta"). */
function QuadroNcs({ itens }: { itens: { campoId: string; rotulo: string; descricaoNc: string; acaoCorretiva: string }[] }) {
  return (
    <section className="overflow-x-auto rounded-xl border border-red-200 bg-white">
      <h2 className="bg-red-50 px-4 py-2 font-semibold text-red-900">Não conformidades encontradas ({itens.length})</h2>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500 uppercase">
          <tr>
            <th className="px-4 py-2">Item</th>
            <th className="px-4 py-2">Ocorrido</th>
            <th className="px-4 py-2">Ação imediata</th>
            <th className="px-4 py-2">Situação</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {itens.map((n) => (
            <tr key={n.campoId}>
              <td className="px-4 py-2 font-medium">{n.rotulo}</td>
              <td className="px-4 py-2">{n.descricaoNc}</td>
              <td className="px-4 py-2">{n.acaoCorretiva}</td>
              <td className="px-4 py-2 whitespace-nowrap text-red-700">Será aberta</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
