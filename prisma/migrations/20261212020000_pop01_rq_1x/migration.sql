-- POP 01 numerado como RQ 1.1 a 1.4, a pedido da fábrica (11/12/2026):
-- RQ 1.1 Cadastro de Fornecedores · RQ 1.2 Entrada de MP · RQ 1.3 Qualificação e Avaliação dos Fornecedores
-- RQ 1.4 Armazenamento de Matérias-Primas e Embalagens.
-- A numeração anterior em produção (RQ 1.1 Qualificação, RQ 1.3 Armazenamento) usava os mesmos textos com outro
-- significado, por isso cada registro passa a ter o código do seu modelo. O código com que foi assinado fica em
-- "codigo_assinado", e o conteúdo e o hash da assinatura não mudam.

ALTER TABLE "rq_execucoes" ADD COLUMN "codigo_assinado" TEXT;

-- modelos do POP 01 (padrão e próprios das empresas): RQ 0N -> RQ 1.N
UPDATE "rq_modelos" m SET "codigo_rq" = '~RQ 1.' || (substring(m."codigo_rq" from 'RQ 0*([0-9]+)$'))::int
  FROM "pops" p
  WHERE p."id" = m."pop_id" AND p."numero_pop" = 1 AND m."codigo_rq" ~ '^RQ [0-9]{2}$';
UPDATE "rq_modelos" SET "codigo_rq" = substring("codigo_rq" from 2) WHERE "codigo_rq" LIKE '~%';

-- registros e histórico de revisões do POP 01 seguem o código atual do modelo
ALTER TABLE "rq_execucoes" DISABLE TRIGGER "rq_execucoes_imutavel";
-- em duas etapas, porque os códigos antigos e os novos se cruzam (RQ 1.1 -> 1.3 e RQ 1.3 -> 1.4)
UPDATE "rq_execucoes" e SET "codigo_assinado" = e."codigo_rq", "codigo_rq" = '~' || m."codigo_rq"
  FROM "rq_modelos" m JOIN "pops" p ON p."id" = m."pop_id"
  WHERE m."id" = e."rq_modelo_id" AND p."numero_pop" = 1 AND e."codigo_rq" IS DISTINCT FROM m."codigo_rq";
UPDATE "rq_execucoes" SET "codigo_rq" = substring("codigo_rq" from 2) WHERE "codigo_rq" LIKE '~%';
ALTER TABLE "rq_execucoes" ENABLE TRIGGER "rq_execucoes_imutavel";

ALTER TABLE "rq_modelo_revisoes" DISABLE TRIGGER "rq_modelo_revisoes_imutavel";
UPDATE "rq_modelo_revisoes" r SET "codigo_rq" = m."codigo_rq"
  FROM "rq_modelos" m JOIN "pops" p ON p."id" = m."pop_id"
  WHERE m."id" = r."rq_modelo_id" AND p."numero_pop" = 1 AND r."codigo_rq" IS DISTINCT FROM m."codigo_rq";
ALTER TABLE "rq_modelo_revisoes" ENABLE TRIGGER "rq_modelo_revisoes_imutavel";

-- o código do registro continua protegido depois da renumeração
CREATE OR REPLACE FUNCTION proteger_codigo_assinado() RETURNS trigger AS $$
BEGIN
  IF OLD.codigo_assinado IS NOT NULL AND NEW.codigo_assinado IS DISTINCT FROM OLD.codigo_assinado THEN
    RAISE EXCEPTION 'RQ assinado não pode ser alterado';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER rq_execucoes_codigo_assinado BEFORE UPDATE ON "rq_execucoes" FOR EACH ROW EXECUTE FUNCTION proteger_codigo_assinado();
