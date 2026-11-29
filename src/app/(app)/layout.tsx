import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { ROTULO_PERFIL } from "@/lib/permissions";
import { Navegacao } from "@/components/navegacao";
import { gruposAutoControles, type ItemMenu } from "@/lib/menu";
import { sair } from "../login/actions";
import Link from "next/link";
import { modelosEfetivos, tarefas } from "@/lib/servicos/rq";
import { funcionalidadesDesligadas } from "@/lib/servicos/funcionalidades";
import { funcionalidadeDaRota } from "@/lib/funcionalidades";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await exigirCtx();
  const [vinculos, agenda, ncsAbertas, modelos, desligadas] = await Promise.all([
    prisma.membership.count({ where: { userId: ctx.userId, ativo: true } }),
    tarefas(ctx.tenantId),
    prisma.naoConformidade.count({ where: { tenantId: ctx.tenantId, status: { in: ["ABERTA", "EM_TRATAMENTO", "AGUARDANDO_VERIFICACAO"] } } }),
    modelosEfetivos(ctx.tenantId),
    funcionalidadesDesligadas(ctx.tenantId),
  ]);
  const multiEmpresa = vinculos > 1;
  const atrasadas = agenda.atrasadas.length;
  const atrasadasPorRq = new Map<string, number>();
  for (const t of agenda.atrasadas) atrasadasPorRq.set(t.modelo.codigoRq, (atrasadasPorRq.get(t.modelo.codigoRq) ?? 0) + 1);
  const autoControles = gruposAutoControles(
    modelos.map((m) => ({ id: m.id, codigoRq: m.codigoRq, titulo: m.titulo, popNumero: m.pop.numeroPop })),
    { podeRegistrar: pode(ctx.perfil, "operacao:registrar"), atrasadasPorRq },
  );

  const liberada = (href: string) => {
    const f = funcionalidadeDaRota(href.split("?")[0]);
    return !f || !desligadas.has(f.chave);
  };
  const todos: ItemMenu[] = [
    { href: "/", rotulo: "Painel", icone: "painel" },
    { href: "/tarefas", rotulo: "Tarefas do dia", icone: "tarefas", contador: atrasadas || undefined },
    { secao: "Auto controles" },
    ...autoControles,
    { secao: "Qualidade" },
    { href: "/rqs", rotulo: "Registros (RQs)", icone: "pop" },
    { href: "/nao-conformidades", rotulo: "Não conformidades", icone: "alerta", contador: ncsAbertas || undefined },
    { href: "/pops", rotulo: "POPs, RQs e ITs", icone: "livro" },
    { secao: "Gestão" },
    ...(pode(ctx.perfil, "dossie:gerar") ? [{ href: "/dossie", rotulo: "Preparar Auditoria MAPA", icone: "pop" } as ItemMenu] : []),
    ...(pode(ctx.perfil, "dossie:gerar") ? [{ href: "/manual-bpf", rotulo: "Manual de BPF (PDF)", icone: "livro" } as ItemMenu] : []),
    ...(pode(ctx.perfil, "auditoria:ver") ? [{ href: "/auditoria", rotulo: "Trilha de auditoria", icone: "auditoria" } as ItemMenu] : []),
    ...(ctx.administrador ? [{ href: "/usuarios", rotulo: "Usuários", icone: "usuarios" } as ItemMenu] : []),
    ...(ctx.administrador ? [{ href: "/funcionalidades", rotulo: "Funcionalidades", icone: "config" } as ItemMenu] : []),
    ...(pode(ctx.perfil, "empresa:configurar") ? [{ href: "/configuracoes", rotulo: "Configurações", icone: "config" } as ItemMenu] : []),
  ];
  // funcionalidade desligada pelo Administrador some do menu (inclusive de dentro dos grupos dos POPs)
  const itens = todos
    .filter((i) => !("href" in i) || liberada(i.href))
    .map((i) => ("filhos" in i ? { ...i, filhos: i.filhos.filter((f) => liberada(f.href)) } : i));

  const rodape = (
    <div className="border-t border-white/10 p-4 text-sm">
      <div className="font-semibold text-white">{ctx.nome}</div>
      <div className="text-marca-100">
        {ROTULO_PERFIL[ctx.perfil]}
        {ctx.administrador && " · Administrador"}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {multiEmpresa && (
          <Link href="/selecionar-empresa" className="rounded-md bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20">
            Trocar fábrica
          </Link>
        )}
        <Link href="/minha-senha" className="rounded-md bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20">
          Minha senha
        </Link>
        <form action={sair}>
          <button className="rounded-md bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20">Sair</button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:flex">
      <Navegacao itens={itens} empresa={ctx.tenantNome} rodape={rodape} />
      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
    </div>
  );
}
