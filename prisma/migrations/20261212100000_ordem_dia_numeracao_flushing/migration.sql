-- AlterTable
ALTER TABLE "ordens_dia_itens" ADD COLUMN     "fuba_real_kg" DECIMAL(10,3),
ADD COLUMN     "numero_flushing" INTEGER,
ADD COLUMN     "numero_ordem" INTEGER;


-- Itens da Ordem do Dia seguem imutáveis, exceto a quantidade real de fubá do flushing (registrada depois da limpeza)
DROP TRIGGER IF EXISTS ordens_dia_itens_imutavel ON "ordens_dia_itens";
CREATE OR REPLACE FUNCTION ordens_dia_itens_proteger() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Itens da Ordem do Dia não podem ser apagados';
  END IF;
  IF (to_jsonb(NEW) - 'fuba_real_kg') IS DISTINCT FROM (to_jsonb(OLD) - 'fuba_real_kg') THEN
    RAISE EXCEPTION 'Itens da Ordem do Dia não mudam depois de assinada (só a quantidade real do flushing)';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER ordens_dia_itens_imutavel
  BEFORE UPDATE OR DELETE ON "ordens_dia_itens"
  FOR EACH ROW EXECUTE FUNCTION ordens_dia_itens_proteger();
