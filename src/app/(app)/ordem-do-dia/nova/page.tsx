import { redirect } from "next/navigation";

/** A montagem fica na própria tela do RQ 5.1 (formulário + arquivo). */
export default function NovaOrdemDia() {
  redirect("/ordem-do-dia");
}
