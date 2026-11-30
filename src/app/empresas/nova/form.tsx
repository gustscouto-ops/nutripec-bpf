"use client";
import { useActionState } from "react";
import { acaoCadastrarEmpresa } from "./actions";
import { Alerta, Campo } from "@/components/ui";

export function FormNovaEmpresa() {
  const [estado, acao, pendente] = useActionState(acaoCadastrarEmpresa, null);
  return (
    <form action={acao} className="cartao space-y-3">
      <Campo rotulo="Razão social *"><input name="razaoSocial" required className="campo" /></Campo>
      <Campo rotulo="Nome fantasia"><input name="nomeFantasia" className="campo" /></Campo>
      <Campo rotulo="CNPJ *"><input name="cnpj" required inputMode="numeric" placeholder="00.000.000/0000-00" className="campo" /></Campo>
      <Campo rotulo="Registro no MAPA"><input name="registroMapa" className="campo" /></Campo>
      <Campo rotulo="Endereço"><input name="endereco" className="campo" /></Campo>
      <Campo rotulo="Cidade/UF"><input name="cidadeUf" placeholder="Ribeirão Preto/SP" className="campo" /></Campo>
      <Campo rotulo="Seu perfil nesta empresa *" ajuda="Você entra como Administrador e depois cadastra os usuários dela.">
        <select name="perfil" className="campo" defaultValue="RT">
          <option value="RT">Responsável Técnico</option>
          <option value="CONSULTOR">Consultor de BPF</option>
          <option value="CEO">CEO / Proprietário</option>
        </select>
      </Campo>
      {estado?.erro && <Alerta>{estado.erro}</Alerta>}
      <button className="btn-primario w-full" disabled={pendente}>{pendente ? "Cadastrando…" : "Cadastrar empresa"}</button>
    </form>
  );
}
