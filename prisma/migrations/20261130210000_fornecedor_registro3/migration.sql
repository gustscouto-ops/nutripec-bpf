-- Cadastro de Fornecedores no modelo da ficha REGISTRO 3 (código, endereço, nº, CEP, produtos com nº de registro no MAPA,
-- assinaturas Monitorado por / Verificado por e exclusão com motivo)

-- AlterTable
ALTER TABLE "fornecedor_materias_primas" ADD COLUMN     "ordem" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "registro_mapa" TEXT;

-- AlterTable
ALTER TABLE "fornecedores" ADD COLUMN     "cep" TEXT,
ADD COLUMN     "codigo" INTEGER,
ADD COLUMN     "endereco" TEXT,
ADD COLUMN     "excluido_em" TIMESTAMP(3),
ADD COLUMN     "numero" TEXT,
ADD COLUMN     "revisao" INTEGER NOT NULL DEFAULT 1,
ALTER COLUMN "cnpj" DROP NOT NULL;

-- CreateTable
CREATE TABLE "fornecedor_assinaturas" (
    "id" TEXT NOT NULL,
    "fornecedor_id" TEXT NOT NULL,
    "papel" TEXT NOT NULL,
    "revisao" INTEGER NOT NULL,
    "user_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "perfil" "Perfil" NOT NULL,
    "registro_profissional" TEXT,
    "data_hora" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hash" TEXT NOT NULL,
    "ip" TEXT,
    "sessao_user_id" TEXT NOT NULL,

    CONSTRAINT "fornecedor_assinaturas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fornecedor_assinaturas_fornecedor_id_papel_revisao_key" ON "fornecedor_assinaturas"("fornecedor_id", "papel", "revisao");

-- CreateIndex
CREATE UNIQUE INDEX "fornecedores_tenant_id_codigo_key" ON "fornecedores"("tenant_id", "codigo");

-- AddForeignKey
ALTER TABLE "fornecedor_assinaturas" ADD CONSTRAINT "fornecedor_assinaturas_fornecedor_id_fkey" FOREIGN KEY ("fornecedor_id") REFERENCES "fornecedores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Fornecedores já cadastrados recebem o código na ordem de cadastro
UPDATE "fornecedores" f SET "codigo" = n.seq
FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY tenant_id ORDER BY created_at, id) AS seq FROM "fornecedores") n
WHERE f.id = n.id;

-- O registro no MAPA que estava no fornecedor passa para cada produto fornecido
UPDATE "fornecedor_materias_primas" fm SET "registro_mapa" = f."registro_mapa"
FROM "fornecedores" f WHERE f.id = fm.fornecedor_id AND f."registro_mapa" IS NOT NULL;

-- Código da ficha: o próximo número da empresa, gerado pelo banco
CREATE OR REPLACE FUNCTION fornecedor_codigo() RETURNS trigger AS $$
BEGIN
  IF NEW.codigo IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext(NEW.tenant_id || '|FORNECEDOR_CODIGO'));
    SELECT COALESCE(MAX(codigo), 0) + 1 INTO NEW.codigo FROM "fornecedores" WHERE tenant_id = NEW.tenant_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER fornecedores_codigo BEFORE INSERT ON "fornecedores" FOR EACH ROW EXECUTE FUNCTION fornecedor_codigo();

-- Ficha de fornecedor não é apagada do banco: fica arquivada com a marca de exclusão
CREATE TRIGGER fornecedores_exclusao BEFORE UPDATE OR DELETE ON "fornecedores" FOR EACH ROW EXECUTE FUNCTION proteger_exclusao();

-- Assinaturas da ficha não mudam nem são apagadas
CREATE TRIGGER fornecedor_assinaturas_imutavel
  BEFORE UPDATE OR DELETE ON "fornecedor_assinaturas"
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();
