import Link from "next/link";
import { exigirCtx } from "@/lib/auth";
import { ehAdminRt } from "@/lib/permissions";
import { pendentesDeConferencia, ROTULO_TIPO_CONTROLE } from "@/lib/servicos/controles";
import { Alerta, Cabecalho, Selo, Vazio } from "@/components/ui";
import { dataHora } from "@/lib/formato";

export const metadata = { title: "Conferência do RT" };

/** Tudo o que foi lançado e ainda espera a assinatura do verificador (RT), do mais antigo para o mais novo. */
export default async function Conferencia() {
  const ctx = await exigirCtx();
  if (!ehAdminRt(ctx)) return <Alerta>Somente o RT (verificador) da fábrica confere e assina os controles.</Alerta>;
  const lista = await pendentesDeConferencia(ctx.tenantId);
  return (
    <div className="mx-auto max-w-6xl">
      <Cabecalho
        titulo="Conferência do RT"
        subtitulo="Controles lançados pelo Monitor e pelos operadores aguardando a assinatura do verificador. Abra cada um para conferir, assinar ou excluir."
      />
      <div className="cartao overflow-x-auto p-0 sm:p-0">
        {lista.length ? (
          <table className="tabela">
            <thead>
              <tr>
                <th>Controle</th>
                <th>Tipo</th>
                <th>Lançado por</th>
                <th>Quando</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {lista.map((p) => (
                <tr key={`${p.tipo}-${p.id}`}>
                  <td>
                    <Link href={p.href} className="link font-semibold">{p.titulo}</Link>
                    <div className="text-xs text-slate-500">{p.detalhe}</div>
                  </td>
                  <td>
                    <Selo cor={p.naoConforme ? "vermelho" : "cinza"}>{ROTULO_TIPO_CONTROLE[p.tipo]}{p.naoConforme ? " · não conforme" : ""}</Selo>
                  </td>
                  <td>{p.por}</td>
                  <td className="whitespace-nowrap">{dataHora(p.quando)}</td>
                  <td className="text-right">
                    <Link href={p.href} className="btn-secundario">Conferir</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Vazio>Nenhum controle aguardando conferência.</Vazio>
        )}
      </div>
    </div>
  );
}
