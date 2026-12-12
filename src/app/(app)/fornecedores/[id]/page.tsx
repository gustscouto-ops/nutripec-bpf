import { redirect } from "next/navigation";

/** Endereço antigo da ficha: a ficha agora abre na própria tela do Cadastro de Fornecedores. */
export default async function FornecedorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(id === "novo" ? "/fornecedores" : `/fornecedores?editar=${id}`);
}
