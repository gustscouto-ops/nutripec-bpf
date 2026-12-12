import { redirect } from "next/navigation";

/** A entrada de MP agora é lançada na própria tela do Registro 02. */
export default function NovoRecebimento() {
  redirect("/recebimento#entrada");
}
