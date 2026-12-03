-- POP 01 Venda Direta, POP 05 Ordem do Dia, POP 09 Produção pela Ordem do Dia, conferência do RT, exclusão de controles e Manual de BPF anexado.
-- AlterTable
ALTER TABLE "expedicao_envios" ADD COLUMN     "excluido_em" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "lotes_materia_prima" ADD COLUMN     "excluido_em" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "producao_ordens" ADD COLUMN     "excluido_em" TIMESTAMP(3),
ADD COLUMN     "flushing_item_id" TEXT,
ADD COLUMN     "flushing_kg" DECIMAL(14,3),
ADD COLUMN     "flushing_substitui_mp_id" TEXT,
ADD COLUMN     "ordem_dia_item_id" TEXT,
ADD COLUMN     "quantidade_kg" DECIMAL(14,3),
ADD COLUMN     "tempo_mistura_min" INTEGER;

-- AlterTable
ALTER TABLE "produtos" ADD COLUMN     "grupo_sensibilidade" INTEGER;

-- AlterTable
ALTER TABLE "rq_execucoes" ADD COLUMN     "excluido_em" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ordens_dia" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "data" TEXT NOT NULL,
    "fuba_por_limpeza_kg" DECIMAL(10,3) NOT NULL,
    "ultima_racao_anterior" TEXT,
    "grupo_anterior" INTEGER,
    "observacoes" TEXT,
    "user_id" TEXT NOT NULL,
    "user_nome" TEXT NOT NULL,
    "perfil" "Perfil" NOT NULL,
    "hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "excluido_em" TIMESTAMP(3),

    CONSTRAINT "ordens_dia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ordens_dia_itens" (
    "id" TEXT NOT NULL,
    "ordem_dia_id" TEXT NOT NULL,
    "sequencia" INTEGER NOT NULL,
    "produto_id" TEXT NOT NULL,
    "quantidade_kg" DECIMAL(14,3) NOT NULL,
    "sacos" DECIMAL(10,2) NOT NULL,
    "grupo" INTEGER,
    "limpeza_previa" BOOLEAN NOT NULL DEFAULT false,
    "fuba_kg" DECIMAL(10,3) NOT NULL DEFAULT 0,
    "lote_flushing" TEXT,
    "grupo_flushing" INTEGER,

    CONSTRAINT "ordens_dia_itens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendas_diretas_mp" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "data" TEXT NOT NULL,
    "materia_prima_id" TEXT NOT NULL,
    "modo_baixa" TEXT NOT NULL,
    "cliente_nome" TEXT NOT NULL,
    "numero_nf" TEXT,
    "quantidade_kg" DECIMAL(14,3) NOT NULL,
    "data_hora" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "user_id" TEXT NOT NULL,
    "user_nome" TEXT NOT NULL,
    "perfil" "Perfil" NOT NULL,
    "hash" TEXT NOT NULL,
    "excluido_em" TIMESTAMP(3),

    CONSTRAINT "vendas_diretas_mp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendas_diretas_mp_lotes" (
    "id" TEXT NOT NULL,
    "venda_id" TEXT NOT NULL,
    "lote_materia_prima_id" TEXT NOT NULL,
    "quantidade_kg" DECIMAL(14,3) NOT NULL,

    CONSTRAINT "vendas_diretas_mp_lotes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vendas_diretas_mp_lotes_lote_materia_prima_id_idx" ON "vendas_diretas_mp_lotes"("lote_materia_prima_id");

-- CreateTable
CREATE TABLE "controle_verificacoes" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "registro_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "perfil" "Perfil" NOT NULL,
    "registro_profissional" TEXT,
    "data_hora" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "parecer" TEXT,
    "hash" TEXT NOT NULL,
    "ip" TEXT,

    CONSTRAINT "controle_verificacoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "controle_exclusoes" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "registro_id" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "motivo" TEXT NOT NULL,
    "estava_assinado" BOOLEAN NOT NULL,
    "user_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "perfil" "Perfil" NOT NULL,
    "data_hora" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hash" TEXT NOT NULL,
    "ip" TEXT,

    CONSTRAINT "controle_exclusoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "manual_bpf_anexos" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "titulo" TEXT NOT NULL,
    "nome_arquivo" TEXT NOT NULL,
    "arquivo" TEXT NOT NULL,
    "hash_pdf" TEXT NOT NULL,
    "tamanho" INTEGER NOT NULL,
    "user_id" TEXT NOT NULL,
    "user_nome" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "excluido_em" TIMESTAMP(3),

    CONSTRAINT "manual_bpf_anexos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "manual_bpf_anexo_assinaturas" (
    "id" TEXT NOT NULL,
    "anexo_id" TEXT NOT NULL,
    "papel" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "registro_profissional" TEXT,
    "data_hora" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hash" TEXT NOT NULL,
    "ip" TEXT,

    CONSTRAINT "manual_bpf_anexo_assinaturas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ordens_dia_tenant_id_data_idx" ON "ordens_dia"("tenant_id", "data");

-- CreateIndex
CREATE UNIQUE INDEX "ordens_dia_tenant_id_numero_key" ON "ordens_dia"("tenant_id", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "ordens_dia_itens_ordem_dia_id_sequencia_key" ON "ordens_dia_itens"("ordem_dia_id", "sequencia");

-- CreateIndex
CREATE UNIQUE INDEX "vendas_diretas_mp_tenant_id_numero_key" ON "vendas_diretas_mp"("tenant_id", "numero");

-- CreateIndex
CREATE INDEX "controle_verificacoes_tenant_id_idx" ON "controle_verificacoes"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "controle_verificacoes_tipo_registro_id_key" ON "controle_verificacoes"("tipo", "registro_id");

-- CreateIndex
CREATE INDEX "controle_exclusoes_tenant_id_idx" ON "controle_exclusoes"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "controle_exclusoes_tipo_registro_id_key" ON "controle_exclusoes"("tipo", "registro_id");

-- CreateIndex
CREATE UNIQUE INDEX "manual_bpf_anexos_tenant_id_numero_key" ON "manual_bpf_anexos"("tenant_id", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "manual_bpf_anexo_assinaturas_anexo_id_papel_key" ON "manual_bpf_anexo_assinaturas"("anexo_id", "papel");

-- CreateIndex
CREATE UNIQUE INDEX "producao_ordens_ordem_dia_item_id_key" ON "producao_ordens"("ordem_dia_item_id");

-- AddForeignKey
ALTER TABLE "producao_ordens" ADD CONSTRAINT "producao_ordens_ordem_dia_item_id_fkey" FOREIGN KEY ("ordem_dia_item_id") REFERENCES "ordens_dia_itens"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "producao_ordens" ADD CONSTRAINT "producao_ordens_flushing_item_id_fkey" FOREIGN KEY ("flushing_item_id") REFERENCES "ordens_dia_itens"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordens_dia" ADD CONSTRAINT "ordens_dia_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordens_dia_itens" ADD CONSTRAINT "ordens_dia_itens_ordem_dia_id_fkey" FOREIGN KEY ("ordem_dia_id") REFERENCES "ordens_dia"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordens_dia_itens" ADD CONSTRAINT "ordens_dia_itens_produto_id_fkey" FOREIGN KEY ("produto_id") REFERENCES "produtos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendas_diretas_mp" ADD CONSTRAINT "vendas_diretas_mp_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendas_diretas_mp" ADD CONSTRAINT "vendas_diretas_mp_materia_prima_id_fkey" FOREIGN KEY ("materia_prima_id") REFERENCES "materias_primas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendas_diretas_mp_lotes" ADD CONSTRAINT "vendas_diretas_mp_lotes_venda_id_fkey" FOREIGN KEY ("venda_id") REFERENCES "vendas_diretas_mp"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendas_diretas_mp_lotes" ADD CONSTRAINT "vendas_diretas_mp_lotes_lote_materia_prima_id_fkey" FOREIGN KEY ("lote_materia_prima_id") REFERENCES "lotes_materia_prima"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "controle_verificacoes" ADD CONSTRAINT "controle_verificacoes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "controle_exclusoes" ADD CONSTRAINT "controle_exclusoes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manual_bpf_anexos" ADD CONSTRAINT "manual_bpf_anexos_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manual_bpf_anexo_assinaturas" ADD CONSTRAINT "manual_bpf_anexo_assinaturas_anexo_id_fkey" FOREIGN KEY ("anexo_id") REFERENCES "manual_bpf_anexos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Conferência, exclusões e assinaturas do manual são registros assinados: não mudam nem são apagados
CREATE TRIGGER controle_verificacoes_imutavel
  BEFORE UPDATE OR DELETE ON "controle_verificacoes"
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();
CREATE TRIGGER controle_exclusoes_imutavel
  BEFORE UPDATE OR DELETE ON "controle_exclusoes"
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();
CREATE TRIGGER manual_bpf_anexo_assinaturas_imutavel
  BEFORE UPDATE OR DELETE ON "manual_bpf_anexo_assinaturas"
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();

-- Controle excluído não volta: a marca de exclusão não pode ser retirada nem trocada, e nada é apagado do banco
CREATE OR REPLACE FUNCTION proteger_exclusao() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Controle lançado não é apagado do banco (use a exclusão com motivo)';
  END IF;
  IF OLD.excluido_em IS NOT NULL AND NEW.excluido_em IS DISTINCT FROM OLD.excluido_em THEN
    RAISE EXCEPTION 'Controle excluído não pode ser restaurado';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER rq_execucoes_exclusao BEFORE UPDATE ON "rq_execucoes" FOR EACH ROW EXECUTE FUNCTION proteger_exclusao();
CREATE TRIGGER lotes_materia_prima_exclusao BEFORE UPDATE OR DELETE ON "lotes_materia_prima" FOR EACH ROW EXECUTE FUNCTION proteger_exclusao();
CREATE TRIGGER producao_ordens_exclusao BEFORE UPDATE OR DELETE ON "producao_ordens" FOR EACH ROW EXECUTE FUNCTION proteger_exclusao();
CREATE TRIGGER expedicao_envios_exclusao BEFORE UPDATE OR DELETE ON "expedicao_envios" FOR EACH ROW EXECUTE FUNCTION proteger_exclusao();
CREATE TRIGGER ordens_dia_exclusao BEFORE UPDATE OR DELETE ON "ordens_dia" FOR EACH ROW EXECUTE FUNCTION proteger_exclusao();
CREATE TRIGGER vendas_diretas_mp_exclusao BEFORE UPDATE OR DELETE ON "vendas_diretas_mp" FOR EACH ROW EXECUTE FUNCTION proteger_exclusao();
CREATE TRIGGER manual_bpf_anexos_exclusao BEFORE UPDATE OR DELETE ON "manual_bpf_anexos" FOR EACH ROW EXECUTE FUNCTION proteger_exclusao();

-- Itens da Ordem do Dia não mudam depois de assinada
CREATE TRIGGER vendas_diretas_mp_lotes_imutavel
  BEFORE UPDATE OR DELETE ON "vendas_diretas_mp_lotes"
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();
CREATE TRIGGER ordens_dia_itens_imutavel
  BEFORE UPDATE OR DELETE ON "ordens_dia_itens"
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();
