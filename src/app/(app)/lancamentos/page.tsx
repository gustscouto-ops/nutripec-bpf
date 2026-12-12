import { exigirCtx } from "@/lib/auth";
import { pode } from "@/lib/permissions";
import { dataHora } from "@/lib/formato";
import { lancamentosAlteraveis } from "@/lib/servicos/correcao";
import { Alerta, Cabecalho, Selo } from "@/components/ui";
import { AnexarLista } from "../rqs/anexar-lista";

export const metadata = { title: "Alterar lançamentos" };

/**
 * Registros que ainda podem ser alterados pelo monitor: os que o verificador (RT) ainda não assinou
 * e os que ele liberou para correção. Depois da assinatura do RT, o registro some desta lista.
 */
export default async function Lancamentos({ searchParams }: { searchParams: Promise<{ lista?: string }> }) {
  const { lista: listaNova } = await searchParams;
  const ctx = await exigirCtx();
  if (!pode(ctx, "operacao:registrar")) return <Alerta>Seu perfil não altera registros.</Alerta>;
  const lista = await lancamentosAlteraveis(ctx);
  const liberados = lista.filter((l) => l.liberacao);
  const demais = lista.filter((l) => !l.liberacao);
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Cabecalho
        titulo="Alterar lançamentos"
        subtitulo={pode(ctx, "rq:verificar") ? "Registros sem a assinatura do verificador (RT)" : "Registros assinados por você como Monitorado por e ainda não conferidos pelo RT"}
      />
      {(() => {
        const nova = listaNova ? lista.find((l) => l.id === listaNova && l.lista && !l.lista.anexada)?.lista : null;
        if (!nova) return null;
        return (
          <Alerta tipo="sucesso">
            {nova.tipo === "LISTA_PRESENCA"
              ? "Registro de treinamento salvo. Imprima a lista de presença, colha as assinaturas dos participantes e anexe a lista assinada (botão no registro abaixo)."
              : `Registro salvo. Anexe ${nova.artigo} ${nova.rotulo} em PDF ou foto (botão no registro abaixo).`}{" "}
            O RT só confere depois do anexo.
          </Alerta>
        );
      })()}
      <Alerta tipo="info">
        O monitor pode alterar o registro até o RT assinar o Verificado por. Depois disso, só com a liberação para correção dada pelo RT. Cada alteração pede a senha de
        quem assina e a versão anterior fica guardada.
      </Alerta>
      {liberados.length > 0 && <Tabela titulo="Liberados pelo RT para correção" itens={liberados} destaque />}
      <Tabela titulo="Aguardando a conferência do RT" itens={demais} />
    </div>
  );
}

function Tabela({ titulo, itens, destaque }: { titulo: string; itens: Awaited<ReturnType<typeof lancamentosAlteraveis>>; destaque?: boolean }) {
  return (
    <section className={`cartao overflow-x-auto p-0 sm:p-0 ${destaque ? "border-amber-300" : ""}`}>
      <h2 className="p-4 font-semibold sm:p-5">
        {titulo} ({itens.length})
      </h2>
      {itens.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-slate-500 sm:px-5">Nenhum registro.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-2">Registro</th>
              <th className="px-4 py-2">Monitorado por</th>
              <th className="px-4 py-2">Data</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {itens.map((l) => (
              <tr key={`${l.tipo}-${l.id}`}>
                <td className="px-4 py-2">
                  <div className="font-medium">{l.titulo}</div>
                  {l.lista && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs">
                      {l.lista.anexada ? <Selo cor="verde">{l.lista.imprimir ? "Lista assinada anexada" : `${l.lista.nome[0].toUpperCase()}${l.lista.nome.slice(1)} anexad${l.lista.artigo}`}</Selo> : <Selo cor="amarelo">Falta anexar {l.lista.artigo} {l.lista.rotulo}</Selo>}
                      {l.lista.imprimir && <a href={`/api/rq/${l.id}/lista-presenca`} target="_blank" className="font-medium text-marca-700">Imprimir lista</a>}
                      {l.lista.anexada && <a href={`/api/rq/${l.id}/anexo`} target="_blank" className="font-medium text-marca-700">{l.lista.imprimir ? "Ver lista assinada" : `Ver ${l.lista.nome}`}</a>}
                      <AnexarLista id={l.id} trocar={l.lista.anexada} compacto {...(l.lista.imprimir ? {} : { nome: l.lista.nome, rotulo: l.lista.nome, artigo: l.lista.artigo })} />
                    </div>
                  )}
                  {l.liberacao && (
                    <div className="mt-1 text-xs text-amber-800">
                      <Selo cor="amarelo">Corrigir</Selo> {l.liberacao.nome}: {l.liberacao.motivo}
                    </div>
                  )}
                </td>
                <td className="px-4 py-2">{l.monitor}</td>
                <td className="px-4 py-2 whitespace-nowrap">{dataHora(l.dataHora)}</td>
                <td className="px-4 py-2 text-right">
                  <a href={l.alterarHref} className="btn-secundario whitespace-nowrap">
                    Alterar
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
