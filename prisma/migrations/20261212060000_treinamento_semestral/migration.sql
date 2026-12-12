-- RQ 3.3 Registro de Treinamento: sempre semestral (inclusive nas cópias personalizadas das empresas).
UPDATE "rq_modelos" SET "frequencia" = 'SEMESTRAL', "dia_semana" = NULL WHERE "codigo_rq" = 'RQ 3.3' AND "frequencia" <> 'SEMESTRAL';
