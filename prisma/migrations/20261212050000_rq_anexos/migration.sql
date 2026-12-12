-- CreateTable
CREATE TABLE "rq_anexos" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "rq_execucao_id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "nome" TEXT,
    "hash_arquivo" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "user_nome" TEXT NOT NULL,
    "data_hora" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rq_anexos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rq_anexos_rq_execucao_id_idx" ON "rq_anexos"("rq_execucao_id");

-- AddForeignKey
ALTER TABLE "rq_anexos" ADD CONSTRAINT "rq_anexos_rq_execucao_id_fkey" FOREIGN KEY ("rq_execucao_id") REFERENCES "rq_execucoes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- O RQ 3.3 (lista de presença) vai para o arquivo definitivo ao anexar a lista assinada e o RT conferir.
CREATE TRIGGER rq_anexos_imutavel
  BEFORE UPDATE OR DELETE ON "rq_anexos"
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();

CREATE OR REPLACE FUNCTION proteger_rq_anexo_inclusao() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM rq_verificacoes v WHERE v.rq_execucao_id = NEW.rq_execucao_id) THEN
    RAISE EXCEPTION 'Registro já assinado pelo verificador: anexo não pode ser incluído';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER rq_anexos_inclusao
  BEFORE INSERT ON "rq_anexos"
  FOR EACH ROW EXECUTE FUNCTION proteger_rq_anexo_inclusao();
