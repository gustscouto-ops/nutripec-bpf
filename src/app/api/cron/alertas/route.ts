import { enviarAlertas } from "@/lib/servicos/alertas";
import { excluirEntradasVencidas } from "@/lib/servicos/recebimento";
import { excluirAvaliacoesVencidas } from "@/lib/servicos/avaliacao-fornecedor";
import { excluirRqsVencidos } from "@/lib/servicos/rq";
import { excluirFichasEpiVencidas } from "@/lib/servicos/epi";
import { excluirOrdensDiaVencidas } from "@/lib/servicos/ordem-dia";

/**
 * Disparo diário dos alertas (agende no provedor: Vercel Cron, GitHub Actions, crontab…):
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://SEU_DOMINIO/api/cron/alertas
 */
export async function GET(req: Request) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || req.headers.get("authorization") !== `Bearer ${segredo}`) {
    return Response.json({ erro: "Não autorizado" }, { status: 401 });
  }
  // prazo de guarda de 2 anos das entradas de MP (IN MAPA 04/2007)
  const expurgo = await excluirEntradasVencidas();
  const avaliacoesExcluidas = await excluirAvaliacoesVencidas();
  const rqsExcluidos = await excluirRqsVencidos();
  const fichasEpiExcluidas = await excluirFichasEpiVencidas();
  const ordensDiaExcluidas = await excluirOrdensDiaVencidas();
  const relatorio = await enviarAlertas({ urlBase: new URL(req.url).origin });
  return Response.json({ enviados: relatorio.length, relatorio, entradasExcluidasPorPrazo: expurgo.length, avaliacoesExcluidasPorPrazo: avaliacoesExcluidas, rqsExcluidosPorPrazo: rqsExcluidos.length, fichasEpiExcluidasPorPrazo: fichasEpiExcluidas, ordensDiaExcluidasPorPrazo: ordensDiaExcluidas });
}
