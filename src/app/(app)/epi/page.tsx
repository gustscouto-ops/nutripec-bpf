import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pode } from "@/lib/permissions";
import { Alerta, Cabecalho, Selo, Vazio } from "@/components/ui";
import { data } from "@/lib/formato";
import { assinantesDaEmpresa } from "@/lib/servicos/fornecedor";
import { MOTIVOS_ENTREGA, fichaArquivadaAte, type ItemEpi } from "@/lib/servicos/epi";
import { podeAlterar } from "@/lib/servicos/correcao";
import { FormFichaEpi } from "./form";
import { AnexarFicha } from "./anexar";

export const metadata = { title: "Ficha de Controle de EPI e Uniformes (RQ 3.2)" };

const SUG_EPI = ["Protetor auricular tipo plug", "Protetor auricular tipo concha", "Máscara PFF2", "Óculos de proteção", "Luva de vaqueta", "Luva nitrílica", "Bota de segurança", "Capacete"];
const SUG_UNIFORME = ["Camisa", "Calça", "Jaleco", "Touca / boné", "Avental"];
const pad = (n: number) => String(n).padStart(4, "0");

/** POP 03 · RQ 3.2 — Ficha de Controle de EPI e Uniformes: nova ficha, impressão para assinatura e arquivo com o anexo assinado. */
export default async function FichasEpi({ searchParams }: { searchParams: Promise<{ colaborador?: string; salvo?: string; alterado?: string }> }) {
  const { colaborador, salvo, alterado } = await searchParams;
  const ctx = await exigirCtx();
  if (!pode(ctx, "operacao:registrar") && !pode(ctx, "controles:ver")) return <Alerta tipo="aviso">Seu perfil não acessa as fichas de EPI.</Alerta>;
  const verTudo = pode(ctx, "controles:ver");
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const [colaboradores, fichas, conferidas, pessoas, usados] = await Promise.all([
    prisma.colaborador.findMany({ where: { tenantId: ctx.tenantId, excluidoEm: null }, select: { id: true, nome: true, registro: true, setor: true, funcao: true }, orderBy: { nome: "asc" } }),
    prisma.fichaEpi.findMany({ where: { tenantId: ctx.tenantId, excluidoEm: null }, include: { colaborador: { select: { excluidoEm: true } } }, orderBy: { numero: "desc" }, take: 300 }),
    prisma.controleVerificacao.findMany({ where: { tenantId: ctx.tenantId, tipo: "FICHA_EPI" }, select: { registroId: true, nome: true } }),
    assinantesDaEmpresa(ctx.tenantId),
    prisma.fichaEpi.findMany({ where: { tenantId: ctx.tenantId }, select: { itens: true }, orderBy: { numero: "desc" }, take: 50 }),
  ]);
  const conferida = new Map(conferidas.map((c) => [c.registroId, c.nome]));
  // quem só lança vê as fichas que ainda pode imprimir, anexar ou alterar (antes da conferência do RT)
  const lista = verTudo ? fichas : fichas.filter((f) => !conferida.has(f.id));
  const nomesUsados = (tipo: "EPI" | "UNIFORME") => usados.flatMap((u) => (u.itens as unknown as ItemEpi[]).filter((i) => i.tipo === tipo).map((i) => i.equipamento));
  const sugestoes = { epi: [...new Set([...nomesUsados("EPI"), ...SUG_EPI])], uniforme: [...new Set([...nomesUsados("UNIFORME"), ...SUG_UNIFORME])] };
  const aguardando = lista.filter((f) => !f.anexoUrl).length;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Cabecalho
        titulo="Ficha de Controle de EPI e Uniformes (RQ 3.2)"
        subtitulo="POP 03 · Registre as entregas, imprima para o colaborador assinar e arquive anexando a ficha assinada. O RT confere depois do arquivamento."
        acoes={<a href="/colaboradores" className="btn-secundario">Cadastro de Colaboradores</a>}
      />
      {salvo && <Alerta tipo="sucesso">Ficha registrada. Imprima, colha a assinatura do colaborador e use &quot;Anexar ficha assinada&quot; para arquivar.</Alerta>}
      {alterado && <Alerta tipo="sucesso">Ficha alterada e assinada de novo pelo Monitorado por.</Alerta>}
      {colaboradores.length === 0 ? (
        <Alerta tipo="aviso">
          Cadastre os colaboradores primeiro em <a href="/colaboradores" className="font-semibold underline">Cadastro de Colaboradores</a>.
        </Alerta>
      ) : (
        <FormFichaEpi colaboradores={colaboradores} inicial={colaborador} hoje={hoje} motivos={MOTIVOS_ENTREGA} sugestoes={sugestoes} monitores={pessoas.monitores} usuarioId={ctx.userId} />
      )}

      <section className="cartao overflow-x-auto p-0 sm:p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 p-4 sm:p-5">
          <h2 className="font-semibold">Arquivo de Fichas de EPI e Uniformes</h2>
          {aguardando > 0 && <Selo cor="amarelo">{aguardando} aguardando a ficha assinada</Selo>}
        </div>
        {lista.length === 0 ? (
          <div className="p-4"><Vazio>Nenhuma ficha registrada.</Vazio></div>
        ) : (
          <table className="tabela">
            <thead>
              <tr>
                <th>Nº</th>
                <th>Colaborador</th>
                <th>Data</th>
                <th>Entregas</th>
                <th>Situação</th>
                <th>Guarda</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {lista.map((f) => {
                const itens = f.itens as unknown as ItemEpi[];
                const rt = conferida.get(f.id);
                const ate = fichaArquivadaAte(f.colaborador.excluidoEm);
                return (
                  <tr key={f.id}>
                    <td className="font-mono">{pad(f.numero)}</td>
                    <td>
                      <div className="font-medium">{f.nomeColaborador}</div>
                      <div className="text-xs text-slate-500">{[f.setor, f.funcao].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td>{f.data.split("-").reverse().join("/")}</td>
                    <td className="text-sm">
                      {itens.slice(0, 3).map((i, k) => (
                        <div key={k}>{i.quantidade}× {i.equipamento}{i.ca ? ` (CA ${i.ca})` : ""}</div>
                      ))}
                      {itens.length > 3 && <div className="text-slate-500">+ {itens.length - 3}</div>}
                    </td>
                    <td>
                      {rt ? <Selo cor="verde">Conferida por {rt}</Selo> : f.anexoUrl ? <Selo cor="azul">Arquivada · aguarda RT</Selo> : <Selo cor="amarelo">Aguardando assinatura do colaborador</Selo>}
                    </td>
                    <td className="text-xs text-slate-600">{ate ? `até ${data(ate)}` : "enquanto na equipe"}</td>
                    <td className="text-right">
                      <div className="flex flex-col items-end gap-1.5">
                        <a href={`/api/epi/${f.id}/pdf`} target="_blank" className="text-sm font-medium text-marca-700">Imprimir ficha</a>
                        {f.anexoUrl && <a href={`/api/epi/${f.id}/anexo`} target="_blank" className="text-sm font-medium text-marca-700">Ver ficha assinada</a>}
                        {!rt && pode(ctx, "operacao:registrar") && <AnexarFicha id={f.id} trocar={!!f.anexoUrl} />}
                        {podeAlterar(ctx, { verificado: !!rt, excluido: false }) && <a href={`/epi/${f.id}/alterar`} className="text-sm font-medium text-marca-700">Alterar</a>}
                        {verTudo && <a href={`/epi/${f.id}`} className="text-sm font-medium text-slate-700">Abrir / conferir</a>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
