import { Alerta, BotaoLink, Cabecalho } from "./ui";

/**
 * Tela para quem lança dados mas não vê os controles já lançados (só o Administrador/RT da fábrica vê,
 * assina e confere). Logo depois de um lançamento (`novo`), confirma que os dados foram gravados.
 */
export function SoAdminRt({ titulo, novo, lancar }: { titulo: string; novo?: boolean; lancar?: { href: string; rotulo: string } }) {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Cabecalho titulo={titulo} />
      {novo ? (
        <Alerta tipo="sucesso">Dados lançados com sucesso. O Administrador/RT da fábrica vai conferir e assinar.</Alerta>
      ) : (
        <Alerta tipo="info">Os controles já lançados só são vistos pelo Administrador/RT da fábrica. Você pode lançar os dados de cada controle.</Alerta>
      )}
      <div className="flex flex-wrap gap-2">
        {lancar && <BotaoLink href={lancar.href}>{lancar.rotulo}</BotaoLink>}
        <BotaoLink href="/tarefas" variante="secundario">Tarefas do dia</BotaoLink>
        <BotaoLink href="/lancamentos" variante="secundario">Alterar lançamentos</BotaoLink>
      </div>
    </div>
  );
}
