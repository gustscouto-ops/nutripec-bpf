import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { ROTULO_PERFIL } from "@/lib/permissions";
import { Navegacao } from "@/components/navegacao";
import { gruposAutoControles, TELAS_CADASTRO, type ItemMenu } from "@/lib/menu";
import { ehAdminRt } from "@/lib/permissions";
import { sair } from "../login/actions";
import Link from "next/link";
import { modelosEfetivos, tarefas } from "@/lib/servicos/rq";
import { funcionalidadesDesligadas } from "@/lib/servicos/funcionalidades";
import { funcionalidadeDaRota } from "@/lib/funcionalidades";
import { contarPendentesConferencia } from "@/lib/servicos/controles";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await exigirCtx();
  const [vinculos, agenda, ncsAbertas, modelos, desligadas, pendentesConferencia] = await Promise.all([
    prisma.membership.count({ where: { userId: ctx.userId, ativo: true } }),
    tarefas(ctx.tenantId),
    prisma.naoConformidade.count({ where: { tenantId: ctx.tenantId, status: { in: ["ABERTA", "EM_TRATAMENTO", "AGUARDANDO_VERIFICACAO"] } } }),
    modelosEfetivos(ctx.tenantId),
    funcionalidadesDesligadas(ctx.tenantId),
    ehAdminRt(ctx) ? contarPendentesConferencia(ctx.tenantId) : Promise.resolve(0),
  ]);
  const multiEmpresa = vinculos > 1;
  const atrasadas = agenda.atrasadas.length;
  const atrasadasPorRq = new Map<string, number>();
  for (const t of agenda.atrasadas) atrasadasPorRq.set(t.modelo.codigoRq, (atrasadasPorRq.get(t.modelo.codigoRq) ?? 0) + 1);
  const autoControles = gruposAutoControles(
    modelos.map((m) => ({ id: m.id, codigoRq: m.codigoRq, titulo: m.titulo, popNumero: m.pop.numeroPop })),
    { podeRegistrar: pode(ctx, "operacao:registrar"), atrasadasPorRq },
  );

  const verControles = pode(ctx, "controles:ver");
  // telas que mostram controles já lançados: só para o Administrador/RT (e o auditor, em leitura)
  const SO_QUEM_VE_CONTROLES = ["/", "/rqs", "/rastreabilidade", "/recall", "/conferencia"];
  const liberada = (href: string) => {
    const base = href.split("?")[0];
    if (!verControles && SO_QUEM_VE_CONTROLES.includes(base)) return false;
    const f = funcionalidadeDaRota(base);
    return !f || !desligadas.has(f.chave);
  };
  const todos: ItemMenu[] = [
    { href: "/", rotulo: "Painel", icone: "painel" },
    { href: "/tarefas", rotulo: "Tarefas do dia", icone: "tarefas", contador: atrasadas || undefined },
    ...(pode(ctx, "operacao:registrar") ? [{ href: "/lancamentos", rotulo: "Alterar lançamentos", icone: "tarefas" } as ItemMenu] : []),
    { secao: "Auto controles" },
    ...autoControles,
    { secao: "Cadastros" },
    ...TELAS_CADASTRO,
    { secao: "Qualidade" },
    ...(ehAdminRt(ctx) ? [{ href: "/conferencia", rotulo: "Conferência do RT", icone: "auditoria", contador: pendentesConferencia || undefined } as ItemMenu] : []),
    { href: "/rqs", rotulo: "Registros (RQs)", icone: "pop" },
    { href: "/nao-conformidades", rotulo: "Não conformidades", icone: "alerta", contador: (verControles && ncsAbertas) || undefined },
    { href: "/pops", rotulo: "POPs, RQs e ITs", icone: "livro" },
    { secao: "Gestão" },
    ...(pode(ctx, "dossie:gerar") ? [{ href: "/dossie", rotulo: "Preparar Auditoria MAPA", icone: "pop" } as ItemMenu] : []),
    ...(pode(ctx, "manual:ver") ? [{ href: "/manual-bpf", rotulo: "Manual de BPF", icone: "livro" } as ItemMenu] : []),
    ...(pode(ctx, "auditoria:ver") ? [{ href: "/auditoria", rotulo: "Trilha de auditoria", icone: "auditoria" } as ItemMenu] : []),
    ...(ctx.administrador ? [{ href: "/usuarios", rotulo: "Usuários", icone: "usuarios" } as ItemMenu] : []),
    ...(ctx.administrador ? [{ href: "/funcionalidades", rotulo: "Funcionalidades", icone: "config" } as ItemMenu] : []),
    ...(pode(ctx, "empresa:configurar") ? [{ href: "/configuracoes", rotulo: "Configurações", icone: "config" } as ItemMenu] : []),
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
        {(multiEmpresa || ctx.administrador) && (
          <Link href="/selecionar-empresa" className="rounded-md bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20">
            {multiEmpresa ? "Trocar fábrica" : "Empresas"}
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
