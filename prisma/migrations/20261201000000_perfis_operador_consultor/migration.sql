-- Perfis Operador e Consultor de BPF eliminados: os acessos existentes passam a Monitor (preenche e assina os controles).
-- Os valores continuam no tipo "Perfil" porque registros já assinados (imutáveis) guardam o perfil de quem assinou.
-- A marca de Administrador da fábrica no vínculo não muda.
UPDATE "memberships" SET "perfil" = 'MONITOR' WHERE "perfil" IN ('OPERADOR', 'CONSULTOR');
UPDATE "rq_modelos" SET "perfil_responsavel" = 'MONITOR' WHERE "perfil_responsavel" IN ('OPERADOR', 'CONSULTOR');
