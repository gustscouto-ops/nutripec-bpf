-- POP 01 passa a numerar os RQs em sequência própria, como nos formulários da fábrica:
-- RQ 01 Cadastro de Fornecedores (ficha própria) · RQ 02 Entrada de MP (antigo RQ 1.2)
-- RQ 03 Qualificação e Auditoria de Fornecedor (antigo RQ 1.1) · RQ 04 Armazenamento (antigo RQ 1.3)
-- Registros já assinados (rq_execucoes) e o histórico de revisões são imutáveis e mantêm o código antigo;
-- o sistema trata o código antigo como o mesmo RQ (src/lib/rq/codigos.ts).
UPDATE "rq_modelos" SET "codigo_rq" = '~' || CASE "codigo_rq" WHEN 'RQ 1.1' THEN 'RQ 03' WHEN 'RQ 1.2' THEN 'RQ 02' WHEN 'RQ 1.3' THEN 'RQ 04' END
  WHERE "codigo_rq" IN ('RQ 1.1', 'RQ 1.2', 'RQ 1.3');
UPDATE "rq_modelos" SET "codigo_rq" = substring("codigo_rq" from 2) WHERE "codigo_rq" LIKE '~%';
