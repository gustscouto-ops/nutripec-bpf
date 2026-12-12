-- CreateTable
CREATE TABLE "colaboradores" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "registro" TEXT,
    "setor" TEXT,
    "funcao" TEXT,
    "admissao" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "excluido_em" TIMESTAMP(3),
    "motivo_exclusao" TEXT,

    CONSTRAINT "colaboradores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fichas_epi" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "colaborador_id" TEXT NOT NULL,
    "nome_colaborador" TEXT NOT NULL,
    "registro_colaborador" TEXT,
    "setor" TEXT,
    "funcao" TEXT,
    "data" TEXT NOT NULL,
    "itens" JSONB NOT NULL,
    "observacoes" TEXT,
    "user_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "perfil" "Perfil" NOT NULL,
    "registro_profissional" TEXT,
    "data_hora" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hash" TEXT NOT NULL,
    "ip" TEXT,
    "anexo_url" TEXT,
    "anexo_mime" TEXT,
    "anexo_nome" TEXT,
    "anexo_hash" TEXT,
    "anexado_em" TIMESTAMP(3),
    "anexado_por_nome" TEXT,
    "alterado_em" TIMESTAMP(3),
    "correcoes" INTEGER NOT NULL DEFAULT 0,
    "excluido_em" TIMESTAMP(3),

    CONSTRAINT "fichas_epi_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "colaboradores_tenant_id_idx" ON "colaboradores"("tenant_id");

-- CreateIndex
CREATE INDEX "fichas_epi_tenant_id_colaborador_id_idx" ON "fichas_epi"("tenant_id", "colaborador_id");

-- CreateIndex
CREATE UNIQUE INDEX "fichas_epi_tenant_id_numero_key" ON "fichas_epi"("tenant_id", "numero");

-- AddForeignKey
ALTER TABLE "colaboradores" ADD CONSTRAINT "colaboradores_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fichas_epi" ADD CONSTRAINT "fichas_epi_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fichas_epi" ADD CONSTRAINT "fichas_epi_colaborador_id_fkey" FOREIGN KEY ("colaborador_id") REFERENCES "colaboradores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Ficha conferida pelo RT não muda (só a marca de exclusão); antes disso o monitor altera e a versão anterior vai para controle_correcoes
CREATE OR REPLACE FUNCTION ficha_epi_imutavel() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Ficha de EPI não pode ser apagada (use a exclusão com motivo)';
  END IF;
  IF EXISTS (SELECT 1 FROM controle_verificacoes v WHERE v.tipo = 'FICHA_EPI' AND v.registro_id = OLD.id)
     AND (to_jsonb(NEW) - 'excluido_em') IS DISTINCT FROM (to_jsonb(OLD) - 'excluido_em') THEN
    RAISE EXCEPTION 'Ficha de EPI conferida pelo RT não pode ser alterada';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER fichas_epi_imutavel
  BEFORE UPDATE OR DELETE ON "fichas_epi"
  FOR EACH ROW EXECUTE FUNCTION ficha_epi_imutavel();

CREATE TRIGGER colaboradores_sem_delete
  BEFORE DELETE ON "colaboradores"
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();
