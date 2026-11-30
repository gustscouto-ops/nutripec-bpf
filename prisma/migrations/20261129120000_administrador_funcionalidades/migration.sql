-- Administrador da fábrica: só ele libera usuários e funcionalidades.
ALTER TABLE "memberships" ADD COLUMN "administrador" BOOLEAN NOT NULL DEFAULT false;

-- Empresas que já existem: o RT ativo vira Administrador; sem RT, quem já gerenciava usuários (CEO ou consultor).
UPDATE "memberships" m SET "administrador" = true
WHERE m."ativo" AND m."perfil" = 'RT';
UPDATE "memberships" m SET "administrador" = true
WHERE m."ativo" AND m."perfil" IN ('CEO', 'CONSULTOR')
  AND NOT EXISTS (SELECT 1 FROM "memberships" a WHERE a."tenant_id" = m."tenant_id" AND a."administrador");

CREATE TABLE "funcionalidades_empresa" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "chave" TEXT NOT NULL,
    "ativa" BOOLEAN NOT NULL,
    "alterado_por_id" TEXT NOT NULL,
    "alterado_por_nome" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "funcionalidades_empresa_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "funcionalidades_empresa_tenant_id_chave_key" ON "funcionalidades_empresa"("tenant_id", "chave");
ALTER TABLE "funcionalidades_empresa" ADD CONSTRAINT "funcionalidades_empresa_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
