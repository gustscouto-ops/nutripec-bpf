-- AlterTable
ALTER TABLE "avaliacoes_fornecedor" ADD COLUMN     "alterado_em" TIMESTAMP(3),
ADD COLUMN     "correcoes" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "rq_execucoes" ADD COLUMN     "alterado_em" TIMESTAMP(3),
ADD COLUMN     "correcoes" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "controle_correcoes" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "registro_id" TEXT NOT NULL,
    "versao" INTEGER NOT NULL,
    "anterior" JSONB NOT NULL,
    "motivo" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "perfil" "Perfil" NOT NULL,
    "data_hora" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hash" TEXT NOT NULL,
    "ip" TEXT,

    CONSTRAINT "controle_correcoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "controle_liberacoes" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "registro_id" TEXT NOT NULL,
    "verificacao" JSONB NOT NULL,
    "motivo" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "perfil" "Perfil" NOT NULL,
    "data_hora" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hash" TEXT NOT NULL,
    "ip" TEXT,

    CONSTRAINT "controle_liberacoes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "controle_correcoes_tenant_id_idx" ON "controle_correcoes"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "controle_correcoes_tipo_registro_id_versao_key" ON "controle_correcoes"("tipo", "registro_id", "versao");

-- CreateIndex
CREATE INDEX "controle_liberacoes_tipo_registro_id_idx" ON "controle_liberacoes"("tipo", "registro_id");

-- CreateIndex
CREATE INDEX "controle_liberacoes_tenant_id_idx" ON "controle_liberacoes"("tenant_id");


-- Correção e liberação também são trilha de auditoria: não mudam nem somem
CREATE TRIGGER controle_correcoes_imutavel BEFORE UPDATE OR DELETE ON "controle_correcoes" FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();
CREATE TRIGGER controle_liberacoes_imutavel BEFORE UPDATE OR DELETE ON "controle_liberacoes" FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();

-- O RQ assinado só muda numa correção do monitor (a versão anterior vai antes para controle_correcoes, na mesma transação)
CREATE OR REPLACE FUNCTION proteger_rq_assinado() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RQ assinado não pode ser excluído';
  END IF;
  IF current_setting('nutripec.correcao', true) = OLD.id
     AND NEW.codigo_rq IS NOT DISTINCT FROM OLD.codigo_rq
     AND NEW.numero IS NOT DISTINCT FROM OLD.numero
     AND NEW.campos IS NOT DISTINCT FROM OLD.campos
     AND NEW.referencia_inicio IS NOT DISTINCT FROM OLD.referencia_inicio
     AND NEW.data_hora_execucao IS NOT DISTINCT FROM OLD.data_hora_execucao
     AND EXISTS (SELECT 1 FROM controle_correcoes c WHERE c.tipo = 'RQ' AND c.registro_id = OLD.id AND c.versao = NEW.correcoes)
     AND NOT EXISTS (SELECT 1 FROM rq_verificacoes v WHERE v.rq_execucao_id = OLD.id) THEN
    RETURN NEW;
  END IF;
  IF NEW.respostas IS DISTINCT FROM OLD.respostas
     OR NEW.cabecalho IS DISTINCT FROM OLD.cabecalho
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.hash_assinatura IS DISTINCT FROM OLD.hash_assinatura
     OR NEW.user_id_assinatura IS DISTINCT FROM OLD.user_id_assinatura
     OR NEW.data_hora_execucao IS DISTINCT FROM OLD.data_hora_execucao
     OR (OLD.codigo_rq IS NOT NULL AND NEW.codigo_rq IS DISTINCT FROM OLD.codigo_rq)
     OR (OLD.campos <> '[]'::jsonb AND NEW.campos IS DISTINCT FROM OLD.campos)
     OR (OLD.referencia_inicio IS NOT NULL AND NEW.referencia_inicio IS DISTINCT FROM OLD.referencia_inicio)
     OR NEW.atrasado IS DISTINCT FROM OLD.atrasado
     OR NEW.observacoes IS DISTINCT FROM OLD.observacoes
     OR NEW.correcoes IS DISTINCT FROM OLD.correcoes
     OR NEW.alterado_em IS DISTINCT FROM OLD.alterado_em THEN
    RAISE EXCEPTION 'RQ assinado não pode ser alterado';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION avaliacao_fornecedor_imutavel() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_setting('nutripec.correcao', true) = OLD.id
     AND (to_jsonb(NEW) - ARRAY['resultado','registro_mapa','criterios','observacoes','user_id','nome','perfil','registro_profissional','hash','ip','sessao_user_id','alterado_em','correcoes'])
         IS NOT DISTINCT FROM (to_jsonb(OLD) - ARRAY['resultado','registro_mapa','criterios','observacoes','user_id','nome','perfil','registro_profissional','hash','ip','sessao_user_id','alterado_em','correcoes'])
     AND EXISTS (SELECT 1 FROM controle_correcoes c WHERE c.tipo = 'AVALIACAO_FORNECEDOR' AND c.registro_id = OLD.id AND c.versao = NEW.correcoes)
     AND NOT EXISTS (SELECT 1 FROM controle_verificacoes v WHERE v.tipo = 'AVALIACAO_FORNECEDOR' AND v.registro_id = OLD.id) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'excluido_em') IS DISTINCT FROM (to_jsonb(OLD) - 'excluido_em') THEN
    RAISE EXCEPTION 'Avaliação de fornecedor assinada não pode ser alterada';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- A assinatura do verificador só sai do lugar numa liberação para correção (guardada antes em controle_liberacoes)
CREATE OR REPLACE FUNCTION proteger_verificacao() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('nutripec.liberacao', true) = OLD.id
     AND EXISTS (SELECT 1 FROM controle_liberacoes l WHERE l.verificacao->>'id' = OLD.id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Registro imutável: % em % não é permitido (trilha de auditoria / registro assinado)', TG_OP, TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER rq_verificacoes_imutavel ON "rq_verificacoes";
CREATE TRIGGER rq_verificacoes_imutavel BEFORE UPDATE OR DELETE ON "rq_verificacoes" FOR EACH ROW EXECUTE FUNCTION proteger_verificacao();
DROP TRIGGER controle_verificacoes_imutavel ON "controle_verificacoes";
CREATE TRIGGER controle_verificacoes_imutavel BEFORE UPDATE OR DELETE ON "controle_verificacoes" FOR EACH ROW EXECUTE FUNCTION proteger_verificacao();
