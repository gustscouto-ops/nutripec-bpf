import Link from "next/link";
import { exigirCtx } from "@/lib/auth";
import { buscarFuncionalidade } from "@/lib/funcionalidades";

export const metadata = { title: "Funcionalidade não liberada" };

export default async function FuncionalidadeDesligada({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const ctx = await exigirCtx();
  const f = buscarFuncionalidade((await searchParams).f ?? "");
  return (
    <div className="mx-auto max-w-lg py-16 text-center">
      <h1 className="text-xl font-bold">{f ? f.nome : "Funcionalidade"} não está liberada nesta fábrica</h1>
      <p className="mt-2 text-slate-600">
        {ctx.administrador ? "Você é o Administrador: ligue em Funcionalidades." : "Peça ao Administrador da fábrica (RT) para liberar."}
      </p>
      <div className="mt-6 flex justify-center gap-2">
        {ctx.administrador && (
          <Link href="/funcionalidades" className="btn-primario">
            Abrir Funcionalidades
          </Link>
        )}
        <Link href="/" className="btn-secundario">
          Ir para o painel
        </Link>
      </div>
    </div>
  );
}
