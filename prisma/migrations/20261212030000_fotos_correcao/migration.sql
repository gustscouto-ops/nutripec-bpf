-- Fotos na alteração do registro: o monitor inclui e retira fotos enquanto o verificador não assinou
-- (ou depois que o RT libera para correção). A foto retirada não é apagada: fica marcada com a versão da correção.
ALTER TABLE "rq_execucoes_fotos" ADD COLUMN "incluida_na_correcao" INTEGER;
ALTER TABLE "rq_execucoes_fotos" ADD COLUMN "removida_na_correcao" INTEGER;
ALTER TABLE "rq_execucoes_fotos" ADD COLUMN "removida_em" TIMESTAMP(3);

CREATE OR REPLACE FUNCTION proteger_foto_rq() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND current_setting('nutripec.correcao', true) = OLD.rq_execucao_id
     AND OLD.removida_em IS NULL AND NEW.removida_em IS NOT NULL
     AND (to_jsonb(NEW) - ARRAY['removida_em','removida_na_correcao']) IS NOT DISTINCT FROM (to_jsonb(OLD) - ARRAY['removida_em','removida_na_correcao'])
     AND EXISTS (SELECT 1 FROM controle_correcoes c WHERE c.tipo = 'RQ' AND c.registro_id = OLD.rq_execucao_id AND c.versao = NEW.removida_na_correcao)
     AND NOT EXISTS (SELECT 1 FROM rq_verificacoes v WHERE v.rq_execucao_id = OLD.rq_execucao_id) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Registro imutável: % em % não é permitido (trilha de auditoria / registro assinado)', TG_OP, TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER rq_fotos_imutavel ON "rq_execucoes_fotos";
CREATE TRIGGER rq_fotos_imutavel
  BEFORE UPDATE OR DELETE ON "rq_execucoes_fotos"
  FOR EACH ROW EXECUTE FUNCTION proteger_foto_rq();

-- Foto nova num registro já verificado só entra junto com uma correção liberada
CREATE OR REPLACE FUNCTION proteger_foto_rq_inclusao() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM rq_verificacoes v WHERE v.rq_execucao_id = NEW.rq_execucao_id) THEN
    RAISE EXCEPTION 'Registro já assinado pelo verificador: foto não pode ser incluída';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER rq_fotos_inclusao
  BEFORE INSERT ON "rq_execucoes_fotos"
  FOR EACH ROW EXECUTE FUNCTION proteger_foto_rq_inclusao();
