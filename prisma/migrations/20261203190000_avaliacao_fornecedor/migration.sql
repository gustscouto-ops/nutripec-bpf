-- CreateTable
CREATE TABLE "avaliacoes_fornecedor" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "fornecedor_id" TEXT NOT NULL,
    "ano" INTEGER NOT NULL,
    "resultado" TEXT NOT NULL,
    "registro_mapa" TEXT NOT NULL,
    "criterios" JSONB NOT NULL,
    "entradas" INTEGER NOT NULL,
    "entradas_com_falta" INTEGER NOT NULL,
    "itens" JSONB NOT NULL,
    "observacoes" TEXT,
    "data_hora" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "user_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "perfil" "Perfil" NOT NULL,
    "registro_profissional" TEXT,
    "hash" TEXT NOT NULL,
    "ip" TEXT,
    "sessao_user_id" TEXT NOT NULL,
    "excluido_em" TIMESTAMP(3),

    CONSTRAINT "avaliacoes_fornecedor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "avaliacoes_fornecedor_fornecedor_id_ano_idx" ON "avaliacoes_fornecedor"("fornecedor_id", "ano");

-- CreateIndex
CREATE UNIQUE INDEX "avaliacoes_fornecedor_tenant_id_numero_key" ON "avaliacoes_fornecedor"("tenant_id", "numero");

-- AddForeignKey
ALTER TABLE "avaliacoes_fornecedor" ADD CONSTRAINT "avaliacoes_fornecedor_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "avaliacoes_fornecedor" ADD CONSTRAINT "avaliacoes_fornecedor_fornecedor_id_fkey" FOREIGN KEY ("fornecedor_id") REFERENCES "fornecedores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A avaliação assinada não muda: só pode receber a marca de exclusão (com motivo em controle_exclusoes)
CREATE OR REPLACE FUNCTION avaliacao_fornecedor_imutavel() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'excluido_em') IS DISTINCT FROM (to_jsonb(OLD) - 'excluido_em') THEN
    RAISE EXCEPTION 'Avaliação de fornecedor assinada não pode ser alterada';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER avaliacoes_fornecedor_imutavel BEFORE UPDATE ON "avaliacoes_fornecedor" FOR EACH ROW EXECUTE FUNCTION avaliacao_fornecedor_imutavel();
CREATE TRIGGER avaliacoes_fornecedor_exclusao BEFORE UPDATE OR DELETE ON "avaliacoes_fornecedor" FOR EACH ROW EXECUTE FUNCTION proteger_exclusao();
