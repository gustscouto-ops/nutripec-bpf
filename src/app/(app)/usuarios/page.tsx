import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ROTULO_PERFIL } from "@/lib/permissions";
import { Alerta, Cabecalho, Selo } from "@/components/ui";
import { alternarAcesso, alternarAdministrador, salvarAlertas } from "./actions";
import { FormUsuario } from "./form";

export const metadata = { title: "Usuários" };

export default async function Usuarios({ searchParams }: { searchParams: Promise<{ empresa?: string }> }) {
  const ctx = await exigirCtx("usuarios:gerenciar");
  const { empresa } = await searchParams;
  const membros = await prisma.membership.findMany({
    where: { tenantId: ctx.tenantId },
    include: { user: true },
    orderBy: [{ ativo: "desc" }, { user: { nome: "asc" } }],
  });
  return (
    <div className="mx-auto max-w-6xl">
      <Cabecalho titulo="Usuários e perfis" subtitulo="Só o Administrador da fábrica libera, revoga e reativa acessos. Controle de acesso por empresa. Um mesmo login pode atuar em várias fábricas (ex.: RT de várias fábricas). Quem tem alertas marcados recebe o resumo diário de RQs atrasados e NCs por e-mail e WhatsApp." />
      {empresa === "nova" && (
        <div className="mb-4">
          <Alerta tipo="sucesso">Empresa {ctx.tenantNome} cadastrada. Agora adicione os usuários dela: só você (Administrador/RT) vê, assina e confere os controles; os demais lançam os dados.</Alerta>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="cartao overflow-x-auto p-0 sm:p-0">
          <table className="tabela">
            <thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>Alertas diários</th><th>Acesso</th><th>Administrador</th></tr></thead>
            <tbody>
              {membros.map((m) => (
                <tr key={m.id} className={m.ativo ? "" : "opacity-50"}>
                  <td className="font-medium">{m.user.nome}<div className="text-xs font-normal text-slate-500">{[m.cargo, m.user.registroProfissional].filter(Boolean).join(" · ")}</div></td>
                  <td>{m.user.email}</td>
                  <td><Selo cor={m.perfil === "RT" ? "verde" : m.perfil === "AUDITOR" ? "cinza" : "azul"}>{ROTULO_PERFIL[m.perfil]}</Selo></td>
                  <td>
                    <form action={salvarAlertas.bind(null, m.id)} className="flex items-center gap-2">
                      <input type="checkbox" name="receberAlertas" defaultChecked={m.receberAlertas} aria-label={`Alertas para ${m.user.nome}`} className="h-4 w-4" />
                      <input name="telefone" defaultValue={m.user.telefone ?? ""} placeholder="WhatsApp (DDI+DDD)" className="campo w-40 py-1 text-sm" />
                      <button className="text-sm font-medium text-marca-700 hover:underline">Salvar</button>
                    </form>
                  </td>
                  <td>
                    {m.userId === ctx.userId ? (
                      <span className="text-xs text-slate-500">você</span>
                    ) : (
                      <form action={alternarAcesso.bind(null, m.id)}>
                        <button className="text-sm font-medium text-marca-700 hover:underline">{m.ativo ? "Revogar" : "Reativar"}</button>
                      </form>
                    )}
                  </td>
                  <td>
                    {m.userId === ctx.userId ? (
                      <Selo cor="verde">Administrador</Selo>
                    ) : (
                      <form action={alternarAdministrador.bind(null, m.id)} className="flex items-center gap-2">
                        {m.administrador && <Selo cor="verde">Sim</Selo>}
                        <button className="text-sm font-medium text-marca-700 hover:underline">{m.administrador ? "Retirar" : "Tornar administrador"}</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <FormUsuario />
      </div>
    </div>
  );
}
