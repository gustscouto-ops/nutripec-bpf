"use client";
import { useActionState } from "react";
import { salvarEmpresa } from "./actions";
import { Alerta, Campo } from "@/components/ui";

type Dados = Record<"razaoSocial" | "nomeFantasia" | "cnpj" | "registroMapa" | "endereco" | "cidadeUf" | "regraLoteMp" | "regraLoteProd", string>;

export function FormEmpresa({ inicial }: { inicial: Dados }) {
  const [estado, acao, pendente] = useActionState(salvarEmpresa, null);
  return (
    <form action={acao} className="space-y-4">
      <section className="cartao grid gap-4 sm:grid-cols-2">
        <Campo rotulo="Razão social"><input name="razaoSocial" defaultValue={inicial.razaoSocial} className="campo" /></Campo>
        <Campo rotulo="Nome fantasia"><input name="nomeFantasia" defaultValue={inicial.nomeFantasia} className="campo" /></Campo>
        <Campo rotulo="CNPJ" ajuda="14 números. A alteração fica registrada na trilha de auditoria."><input name="cnpj" defaultValue={inicial.cnpj} inputMode="numeric" required className="campo" /></Campo>
        <Campo rotulo="Registro no MAPA"><input name="registroMapa" defaultValue={inicial.registroMapa} className="campo" /></Campo>
        <Campo rotulo="Endereço"><input name="endereco" defaultValue={inicial.endereco} className="campo" /></Campo>
        <Campo rotulo="Cidade/UF"><input name="cidadeUf" defaultValue={inicial.cidadeUf} className="campo" /></Campo>
      </section>
      {estado && <Alerta tipo={estado.ok ? "sucesso" : "erro"}>{estado.ok ? estado.mensagem : estado.erro}</Alerta>}
      <button className="btn-primario" disabled={pendente}>{pendente ? "Salvando…" : "Salvar configurações"}</button>
    </form>
  );
}
