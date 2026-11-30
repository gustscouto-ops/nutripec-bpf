import Link from "next/link";
import { redirect } from "next/navigation";
import { sessaoAtual } from "@/lib/auth";
import { podeCadastrarEmpresa } from "@/lib/servicos/empresas";
import { Alerta } from "@/components/ui";
import { FormNovaEmpresa } from "./form";

export const metadata = { title: "Cadastrar empresa" };

export default async function NovaEmpresa() {
  const s = await sessaoAtual();
  if (!s) redirect("/login");
  const pode = await podeCadastrarEmpresa(s.uid);
  return (
    <main className="mx-auto max-w-lg p-4 pt-12">
      <h1 className="text-2xl font-bold">Cadastrar empresa</h1>
      <p className="mb-6 text-slate-600">
        Cada empresa fica separada das outras: usuários, cadastros e controles de uma não aparecem na outra.
      </p>
      {pode ? <FormNovaEmpresa /> : <Alerta>Somente o Administrador/RT de uma fábrica pode cadastrar outra empresa.</Alerta>}
      <Link href="/selecionar-empresa" className="btn-secundario mt-6 inline-block">Voltar</Link>
    </main>
  );
}
