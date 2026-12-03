import { notFound } from "next/navigation";
import { exigirCtx } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ehAdminRt, pode } from "@/lib/permissions";
import { exigirFuncionalidade } from "@/lib/servicos/funcionalidades";
import { podeAssinarComo, ROTULO_PAPEL_MANUAL, type PapelManual } from "@/lib/servicos/manual-anexo";
import { AvisoExcluido } from "@/components/bloco-controle";
import { Alerta, BotaoLink, Cabecalho, Selo } from "@/components/ui";
import { dataHora } from "@/lib/formato";
import { AssinarManual, ExcluirManual, ImprimirPdf } from "../../anexo-form";

export const metadata = { title: "Manual de BPF (PDF)" };

const PAPEIS: PapelManual[] = ["RT", "PROPRIETARIO"];

export default async function ManualAnexo({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirCtx();
  await exigirFuncionalidade(ctx, "manual-bpf");
  if (!pode(ctx, "manual:ver")) return <Alerta>Seu perfil não consulta o Manual de BPF.</Alerta>;
  const a = await prisma.manualBpfAnexo.findFirst({ where: { id, tenantId: ctx.tenantId }, include: { assinaturas: true } });
  if (!a) notFound();
  const exclusao = a.excluidoEm ? await prisma.controleExclusao.findUnique({ where: { tipo_registroId: { tipo: "MANUAL_BPF", registroId: id } } }) : null;
  const src = `/api/manual-bpf/anexo/${a.id}`;
  const assinado = a.assinaturas.length > 0;
  const completo = PAPEIS.every((p) => a.assinaturas.some((s) => s.papel === p));
  const podeExcluir = !a.excluidoEm && (assinado ? ehAdminRt(ctx) : !!ctx.administrador || a.userId === ctx.userId);
  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-10">
      <Cabecalho
        titulo={a.titulo}
        subtitulo={`Anexo nº ${a.numero} · ${a.nomeArquivo} · anexado por ${a.userNome} em ${dataHora(a.createdAt)}`}
        acoes={
          <div className="flex flex-wrap gap-2">
            <ImprimirPdf src={src} />
            <a href={`${src}?baixar=1`} className="btn-secundario">Baixar PDF</a>
            <BotaoLink href="/manual-bpf" variante="secundario">Voltar</BotaoLink>
          </div>
        }
      />
      <AvisoExcluido exclusao={exclusao} />
      <section className="cartao space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Assinaturas eletrônicas</h2>
          <Selo cor={completo ? "verde" : assinado ? "azul" : "amarelo"}>{completo ? "Assinado pelo RT e pelo Proprietário" : assinado ? "Assinatura parcial" : "Aguardando assinaturas"}</Selo>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {PAPEIS.map((p) => {
            const s = a.assinaturas.find((x) => x.papel === p);
            return (
              <div key={p} className="rounded-lg border border-slate-200 p-3 text-sm">
                <div className="rotulo">{ROTULO_PAPEL_MANUAL[p]}</div>
                {s ? (
                  <>
                    <div className="font-semibold">{s.nome}{s.registroProfissional ? ` · ${s.registroProfissional}` : ""}</div>
                    <div className="text-slate-600">Assinado em {dataHora(s.dataHora)}</div>
                    <div className="font-mono text-xs break-all text-slate-500">{s.hash}</div>
                  </>
                ) : (
                  <div className="text-slate-500">Pendente</div>
                )}
              </div>
            );
          })}
        </div>
        {!a.excluidoEm &&
          PAPEIS.filter((p) => !a.assinaturas.some((s) => s.papel === p) && podeAssinarComo(ctx, p)).map((p) => (
            <AssinarManual key={p} anexoId={a.id} papel={p} rotuloPapel={ROTULO_PAPEL_MANUAL[p]} usuario={ctx.nome} />
          ))}
        <p className="font-mono text-xs break-all text-slate-500">SHA-256 do PDF original: {a.hashPdf}</p>
        {assinado && <p className="text-xs text-slate-500">O PDF abaixo já sai com a folha de assinaturas no final.</p>}
      </section>
      <iframe id="visualizador-manual" src={src} title={a.titulo} className="h-[80vh] w-full rounded-xl border border-slate-200 bg-white" />
      {podeExcluir && <ExcluirManual anexoId={a.id} assinado={assinado} />}
    </div>
  );
}
