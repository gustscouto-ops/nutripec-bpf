-- AlterTable
ALTER TABLE "ordens_dia_itens" ADD COLUMN     "batelada_kg" DECIMAL(12,3),
ADD COLUMN     "batidas" DECIMAL(10,3),
ADD COLUMN     "sacaria_kg" DECIMAL(10,3),
ADD COLUMN     "tipo_flushing_codigo" TEXT,
ADD COLUMN     "tipo_flushing_nome" TEXT;

-- AlterTable
ALTER TABLE "produtos" ADD COLUMN     "ordem_matriz" INTEGER,
ADD COLUMN     "tipo_flushing_id" TEXT;

-- CreateTable
CREATE TABLE "tipos_flushing" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tipos_flushing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pl_matriz_revisoes" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "revisao" INTEGER NOT NULL,
    "conteudo" JSONB NOT NULL,
    "motivo" TEXT,
    "user_id" TEXT NOT NULL,
    "user_nome" TEXT NOT NULL,
    "data_hora" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pl_matriz_revisoes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tipos_flushing_tenant_id_codigo_key" ON "tipos_flushing"("tenant_id", "codigo");

-- CreateIndex
CREATE UNIQUE INDEX "pl_matriz_revisoes_tenant_id_revisao_key" ON "pl_matriz_revisoes"("tenant_id", "revisao");

-- AddForeignKey
ALTER TABLE "produtos" ADD CONSTRAINT "produtos_tipo_flushing_id_fkey" FOREIGN KEY ("tipo_flushing_id") REFERENCES "tipos_flushing"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tipos_flushing" ADD CONSTRAINT "tipos_flushing_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pl_matriz_revisoes" ADD CONSTRAINT "pl_matriz_revisoes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Revisões do PL 01 (matriz de sensibilidade) são histórico: não se alteram nem se apagam.
CREATE TRIGGER pl_matriz_revisoes_imutavel
  BEFORE UPDATE OR DELETE ON "pl_matriz_revisoes"
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();
