"use server";

import { redirect } from "next/navigation";
import type { Perfil } from "@prisma/client";
import { gravarSessao, ipAtual, sessaoAtual } from "@/lib/auth";
import { ErroNegocio } from "@/lib/erros";
import { cadastrarEmpresa } from "@/lib/servicos/empresas";

export async function acaoCadastrarEmpresa(_: unknown, form: FormData): Promise<{ erro: string } | null> {
  const s = await sessaoAtual();
  if (!s) redirect("/login");
  const t = (k: string) => String(form.get(k) ?? "");
  let tenantId: string;
  let perfil: Perfil;
  try {
    perfil = (t("perfil") || "RT") as Perfil;
    const tenant = await cadastrarEmpresa(
      { userId: s.uid, nome: s.nome, ip: await ipAtual() },
      {
        razaoSocial: t("razaoSocial"),
        cnpj: t("cnpj"),
        nomeFantasia: t("nomeFantasia"),
        registroMapa: t("registroMapa"),
        endereco: t("endereco"),
        cidadeUf: t("cidadeUf"),
        perfil,
      },
    );
    tenantId = tenant.id;
  } catch (e) {
    if (e instanceof ErroNegocio) return { erro: e.message };
    throw e;
  }
  // entra direto na empresa nova
  await gravarSessao({ uid: s.uid, nome: s.nome, tid: tenantId, perfil });
  redirect("/usuarios?empresa=nova");
}
