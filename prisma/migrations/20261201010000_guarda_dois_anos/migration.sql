-- Exclusão automática das entradas de MP após o prazo de guarda de 2 anos (IN MAPA 04/2007):
-- a marca de exclusão é gravada pelo sistema, sem perfil de usuário.
ALTER TABLE "controle_exclusoes" ALTER COLUMN "perfil" DROP NOT NULL;
