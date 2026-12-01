# NutriPEC Gestão BPF

SaaS de Gestão da Qualidade e Boas Práticas de Fabricação para fábricas de ração e suplementos,
ancorado na **IN MAPA nº 04/2007**. Este repositório contém as **Fases 1 (MVP), 2 (motor completo dos 9 POPs) e 3 (recall, rotulagem e dossiê de fiscalização)** do roadmap.

## O que a Fase 1 entrega

| Módulo | Situação |
|---|---|
| Multi-tenant + login com perfis (CEO, RT, Consultor multi-fábrica, Operador, Auditor somente leitura) | ✅ |
| Cadastros: fornecedores com qualificação (POP 01), matérias-primas, produtos e fórmulas (% ou kg/batelada) | ✅ |
| Aprovação e assinatura da fórmula pelo RT (alterar fórmula aprovada gera nova versão e bloqueia a produção) | ✅ |
| **RQ 1.2 Recebimento de Carga** mobile em 4 etapas, lote interno automático, checklist com bloqueio de NC, até 5 fotos, assinatura por senha, PDF | ✅ |
| Quarentena automática de carga não conforme + decisão assinada do RT | ✅ |
| Produção / sequenciamento (POP 05) com consumo de lotes FEFO, controle de saldo e desvio de formulação | ✅ |
| Expedição e rastreabilidade bidirecional (para trás e recall para frente) | ✅ |
| Trilha de auditoria imutável (trigger no PostgreSQL) | ✅ |
| Painel de gestão à vista (conformidade, quarentena, produção, NC por fornecedor) | ✅ |
| 9 POPs e RQs padrão pré-cadastrados (definição dos campos em JSON) | ✅ |
| PWA instalável, cache offline das telas e rascunho do RQ no aparelho | ✅ (assinatura exige rede) |
| Espelho do rótulo a partir da fórmula | ✅ (ZPL na Fase 3) |

## Stack

Next.js 15 (App Router, Server Actions) · React 19 · Tailwind CSS 4 · PostgreSQL 16 · Prisma 6 ·
PDFKit (PDF dos RQs) · jose (sessão JWT em cookie httpOnly) · bcrypt · Vitest.

## O que a Fase 2 entrega

| Módulo | Situação |
|---|---|
| Execução de **todos os RQs dos 9 POPs** com o mesmo checklist, fotos, rascunho no aparelho, assinatura e PDF | ✅ |
| **Tarefas do dia**: agenda calculada pela frequência (diária, semanal com dia de prazo, quinzenal, mensal com dia de prazo, semestral, anual), pendentes, atrasados e "quando ocorre" | ✅ |
| Registro fora do prazo marcado como atrasado (tela, histórico e PDF); um registro por período | ✅ |
| **Não conformidades**: abertas automaticamente por item NC de qualquer RQ (inclusive RQ 1.2, com fornecedor e lote) ou manualmente (reclamação, auditoria, fiscalização); ciclo ação imediata → causa raiz e ação preventiva com prazo → execução → verificação de eficácia assinada pelo RT; ineficaz volta ao tratamento; NC encerrada é imutável no banco | ✅ |
| **Customizador de formulários** (RT/Consultor): título, frequência, prazo, itens (conformidade, medição com faixa, texto), ordem, obrigatoriedade, ativar/desativar, criar RQ novo. O padrão do sistema nunca é alterado: a empresa ganha versão própria, cada mudança de itens sobe a versão e registros assinados guardam a cópia dos campos da época | ✅ |
| **Instruções de Trabalho (ITs)** por POP: visão do operador (passos grandes e alertas de segurança), impressão e edição com versão da empresa; links a partir do RQ | ✅ |
| Painel do RT: RQs atrasados e pendentes, NCs abertas e vencidas, conformidade por POP (30 dias) | ✅ |
| **Alertas diários** por e-mail (SMTP) e WhatsApp (gateway HTTP), destinatários por usuário, envio de teste e histórico | ✅ |

## O que a Fase 3 entrega

| Módulo | Situação |
|---|---|
| **Recall em 1 clique** (`/recall`): a partir de um lote de MP suspeito ou de um lote de produto reclamado, cruza entrada → produção → expedição; no lote de produto amplia para os outros lotes que usaram os mesmos insumos. Mostra sacas em estoque a bloquear, clientes e NFs a notificar e pendências do rastreio (lote sem RQ 1.2, consumo apontado abaixo do esperado, saldo negativo) | ✅ |
| Simulado ou recolhimento real **assinado e imutável** (trigger no banco), com cronômetro do início à assinatura, relatório em PDF e planilha de clientes. O simulado registra sozinho o **RQ 9.1** do semestre (tempo e conclusão; com pendências vira NC) | ✅ |
| **Rótulo MAPA** gerado da fórmula aprovada: níveis de garantia, composição (escrita ou pelos ingredientes em ordem decrescente), uso, restrições, conservação, identificação e registros, peso, lote, fabricação e validade calculada; conferência dos itens obrigatórios | ✅ |
| **Etiquetas ZPL** (Zebra, 203 ou 300 dpi, 100×150, 100×100 ou 100×200 mm) com código de barras Code 128 do lote e quantidade = sacas produzidas; fonte reduz sozinha para caber; impressão bloqueada sem aprovação do RT; impressão pelo navegador ajustada ao tamanho; emissão auditada | ✅ |
| **Preparar Auditoria MAPA** (`/dossie`): resumo do período com cobertura da agenda por RQ e um ZIP com índice em PDF, um PDF por RQ organizado por POP, relatório de NCs com o ciclo completo, simulados de recall, planilhas de rastreabilidade e cadastros, trilha de auditoria e `MANIFESTO-SHA256.txt` | ✅ |

## Manual de BPF em PDF por fábrica

| Módulo | Situação |
|---|---|
| **Manual de BPF** (`/manual-bpf`): gera o PDF para impressão do MB01 + POP 01 a 09 com os registros de autocontrole, no layout do modelo da consultoria (`assets/manual-bpf/MBPF-modelo.odt`). Troca em cabeçalhos, rodapés, capas e texto: razão social, quadro do cabeçalho dos registros, CNPJ, IE, endereço, contato, atividade, RT e registro, Responsável Legal, Responsável pela Fábrica, Controle de Qualidade, data de emissão e revisão | ✅ |
| **Emissão anual**: botão “Nova emissão anual” (data de hoje e revisão +1), aviso quando a emissão passa de 1 ano e histórico de edições com o PDF exatamente como foi emitido (tabela imutável, emissão auditada) | ✅ |

Como funciona: o ODT do modelo é aberto com JSZip, os textos da Agro Leste são trocados no `content.xml` e no `styles.xml`
(a busca acha o texto mesmo quando o Writer o partiu em vários `<text:span>`) e o LibreOffice converte em PDF
(`soffice --headless`). **O servidor precisa do LibreOffice Writer** e das fontes métricas do Calibri:

```bash
sudo apt-get install -y --no-install-recommends libreoffice-writer-nogui fonts-crosextra-carlito fonts-crosextra-caladea fonts-liberation fonts-liberation2
```

Use `SOFFICE_PATH` se o executável não estiver no `PATH`. Ajuste feito no modelo enviado: a página do Registro 01/POP 09
(Ordem de Produção) era uma imagem inteira com o cabeçalho e o rodapé da Agro Leste dentro da figura; a imagem foi recortada
para o corpo do formulário e a página ganhou cabeçalho e rodapé editáveis como os demais registros.

## RQs da fábrica: revisão, impressão e verificação

- **Controle de revisão** (`/pops/modelos/[id]`): cada alteração de conteúdo de um RQ gera revisão com número (pode continuar a numeração do papel, ex.: 07), data, motivo e resumo automático do que mudou. Histórico imutável em `rq_modelo_revisoes`. Registros assinados guardam a revisão em que foram feitos.
- **Cabeçalho e rodapé** (`/configuracoes`): logo (PNG/JPG), nome da empresa, RT (elabora e verifica), controle de qualidade (monitora) e proprietário (aprova). Tabela `identidade_registros`.
- **PDF** (`src/lib/pdf/formulario.ts`): cabeçalho com logo, código "RQ x.y / POP 0x", revisão, data da revisão e título; rodapé com os três responsáveis. Registro preenchido em `/api/rq/[id]/pdf`; formulário em branco em `/api/rq/modelo/[id]/pdf` e todos os RQs de um POP em `/api/rq/formularios?pop=N` (também vai no dossiê MAPA). Diária sai como grade do mês; demais frequências em blocos por folha (configurável). Em branco inclui monitor/verificador e relatório de NC (produto, condições sanitárias, medida preventiva — IN 04/2007, 7.2).
- **Verificação** (IN 04/2007, 7.15): segunda assinatura eletrônica do RT/consultor, de pessoa diferente do monitor, com parecer obrigatório quando há NC. Tabela imutável `rq_verificacoes`; filtro "Aguardando verificação" em `/rqs`.
- **Catálogo revisto pela IN 04/2007**: 23 RQs padrão (eram 16), cada item cita o requisito do Anexo I e cada RQ traz orientações impressas. Empresas que já personalizaram um RQ mantêm a sua versão.

## Rodando localmente

```bash
cp .env.example .env              # ajuste DATABASE_URL e AUTH_SECRET
docker compose up -d              # PostgreSQL 16 (ou use um Postgres existente)
npm install
npx prisma migrate deploy         # cria tabelas e triggers de imutabilidade
npm run db:seed                   # 9 POPs + 2 fábricas de demonstração
npm run dev                       # http://localhost:3000
```

Usuários de demonstração (senha `nutripec123`):

| E-mail | Perfil |
|---|---|
| rt@nutripec.demo | Responsável Técnico |
| monitor@nutripec.demo | Monitor (preenche e assina os controles) |
| recebimento@nutripec.demo | Monitor do recebimento e da expedição |
| ceo@nutripec.demo | Proprietário / Responsável Legal |
| rt2@nutripec.demo | Responsável Técnico da 2ª fábrica |
| auditor@nutripec.demo | Auditor fiscal (somente leitura) |

Testes: `npm test` (regras puras, agenda, rótulo/ZPL e integração contra o banco do `DATABASE_URL`; 71 testes; os de PDF do manual rodam quando o LibreOffice está instalado).

### Alertas (opcional)

Sem configuração, os envios ficam registrados como "simulados" em Configurações. Variáveis:

| Variável | Uso |
|---|---|
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | envio de e-mail |
| `WHATSAPP_API_URL`, `WHATSAPP_API_TOKEN` | gateway que recebe `POST {"to","message"}` (Z-API, Twilio via proxy, Meta Cloud API via adaptador) |
| `CRON_SECRET` | protege `GET /api/cron/alertas` (cabeçalho `Authorization: Bearer <segredo>`) |
| `APP_URL` | endereço público usado nos links das mensagens |

Agende uma chamada diária, por exemplo às 7h: `curl -H "Authorization: Bearer $CRON_SECRET" https://seu-dominio/api/cron/alertas`.
O sistema envia no máximo um resumo por dia para cada destinatário.

## Demonstração no seu computador

Com o Docker instalado, na pasta do projeto: `docker compose -f docker-compose.demo.yml up --build` e abra http://localhost:3000
(usuários de demonstração abaixo, senha `nutripec123`). No celular, na mesma rede Wi-Fi: `http://IP-DO-COMPUTADOR:3000`.
`docker compose -f docker-compose.demo.yml down -v` apaga os dados de teste.

## Publicar na web

O `Dockerfile` gera a imagem de produção (Ubuntu 24.04 + Node 22 + LibreOffice 24.2 com as fontes do modelo do Manual).
Ao subir, o contêiner roda `scripts/iniciar.sh`: `prisma migrate deploy`, atualização dos POPs/RQs padrão
(`prisma/producao.ts`, sem as fábricas de demonstração) e `next start` na porta `PORT`.

- **Primeiro acesso**: defina `EMPRESA_CNPJ`, `EMPRESA_RAZAO_SOCIAL`, `ADMIN_NOME`, `ADMIN_EMAIL` e `ADMIN_SENHA`; o deploy cria a
  empresa e o usuário (só o que ainda não existe). Outras fábricas: troque `EMPRESA_*` e faça novo deploy; o mesmo e-mail ganha acesso a elas.
- **Arquivos** (fotos, logos, PDFs emitidos do manual) ficam em `STORAGE_DIR` (`/data/storage`): monte um volume persistente em `/data`.
- **Obrigatórias**: `DATABASE_URL`, `AUTH_SECRET` (`openssl rand -hex 32`), `APP_URL`, `CRON_SECRET`.
- **Railway** (recomendado): `railway.json` já aponta para o Dockerfile e usa `/login` como verificação de saúde.
- **Servidor próprio**: `docker compose -f docker-compose.prod.yml up -d --build` (Postgres junto) atrás de um proxy HTTPS.
- **Alertas diários**: `.github/workflows/alertas.yml` chama `/api/cron/alertas` às 7h com os segredos `APP_URL` e `CRON_SECRET` do GitHub.

## Administrador da fábrica e funcionalidades

- Cada vínculo usuário×fábrica tem a marca **Administrador** (o RT). Só ele libera, revoga e reativa usuários e escolhe outros administradores (`/usuarios`), qualquer que seja o perfil.
- **Várias empresas, cada uma isolada**: todo dado tem `tenantId` e toda consulta filtra pela empresa ativa; `atualizarAuditado`/`excluirAuditado` ainda recusam registro de outra empresa. Quem é Administrador de alguma fábrica cadastra outra em `/empresas/nova` (botão em "Selecionar empresa") e entra nela como Administrador; o mesmo login alterna entre as fábricas.
- **Quem vê, assina e confere** (`src/lib/permissions.ts`, `SO_ADMIN_RT`): só o Administrador ou o RT da fábrica vê os controles já lançados (RQs, recebimentos, produção, expedições, NCs, rastreabilidade, recall, painel, trilha e dossiê), confere/assina a verificação, decide lotes, aprova fórmulas e encerra NCs. CEO, consultor e operador sem a marca de Administrador só lançam os dados (a tela confirma o lançamento sem mostrar o histórico). O Auditor Fiscal só lê.
- **Funcionalidades** (`/funcionalidades`, só Administrador): catálogo em `src/lib/funcionalidades.ts`. Funcionalidade nova entra com `padrao: false` e só aparece na fábrica depois que o Administrador liga. Desligada, some do menu e as telas/downloads levam para o aviso de "não liberada" (`exigirFuncionalidade`). Nada é apagado; cada mudança vai para a trilha de auditoria.
- **Atualizar sem perder dados**: `scripts/checar-migrations.mjs` (no GitHub, workflow "Conferência") barra migration que apaga tabela, coluna ou linhas, a não ser que tenha `-- destrutiva-aprovada: <motivo>`. A Render só publica depois que a conferência passa (`autoDeployTrigger: checksPass`).
- **Produção na Render**: `render.yaml` cria app (US$ 7), Postgres pago com recuperação point-in-time (US$ 6) e disco de 1 GB em `/data` para fotos e PDFs.

## Decisões de arquitetura

- **Multi-tenant por coluna `tenant_id`**: todo acesso passa por `exigirCtx()` (`src/lib/auth.ts`), que relê o vínculo
  usuário×empresa no banco a cada requisição, então revogar um acesso vale na hora. O consultor tem um vínculo por fábrica.
- **Regras de negócio em `src/lib/servicos/`**, independentes da interface: as Server Actions só autenticam, validam a senha
  e chamam o serviço. Os mesmos serviços são usados pelo seed e pelos testes.
- **Assinatura eletrônica**: o usuário redigita a senha (validada com bcrypt no servidor); o conteúdo assinado (cabeçalho,
  respostas, hash de cada foto, assinante, data/hora do servidor) é serializado em JSON canônico e recebe um **SHA-256**
  gravado no registro e impresso no PDF. Tentativas com senha errada também vão para a auditoria.
- **Imutabilidade no banco, não só na aplicação**: triggers bloqueiam `UPDATE/DELETE` em `audit_logs`, em fotos, em
  consumos de lote e nos campos assinados de `rq_execucoes` (ver `prisma/migrations/*_init/migration.sql`).
- **Auditoria transacional**: `criarAuditado/atualizarAuditado` (`src/lib/audit.ts`) gravam valor anterior e novo na mesma
  transação da alteração.
- **Motor de formulários**: os campos de cada RQ ficam em `rq_modelos.campos` (JSONB) e são avaliados por
  `src/lib/rq/campos.ts` (conformidade, numérico com faixa, texto; NC exige descrição + ação corretiva). É a base do
  customizador da Fase 2.
- **Lote interno configurável** por empresa (`{PREFIXO}-{DDMMAAAA}` → `BIC-03102026`; repetição no dia recebe `-2`),
  sempre no fuso de Brasília.
- **PDF gerado sob demanda** a partir do registro imutável (PDFKit, sem Chromium no servidor). Cada emissão é auditada.
- **Agenda sem tabela de tarefas** (`src/lib/agenda.ts`, `tarefas()` em `src/lib/servicos/rq.ts`): os períodos são
  calculados a partir da frequência do modelo vigente e cruzados com os registros (`referencia_inicio`). Mudar a
  frequência vale na hora, sem migrar tarefas. Atrasos são cobrados por até 7 dias (diários), 2 semanas (semanais) ou
  1 período (demais), e nunca antes da data de cadastro da empresa.
- **Modelos globais × da empresa**: `rq_modelos` e `instrucoes_trabalho` com `tenant_id` nulo são o padrão; a primeira
  personalização cria a cópia da empresa (`origem_id`). Índices únicos parciais garantem um padrão e uma cópia por código.
- **Numeração** por empresa e código de RQ (e das NCs) com `pg_advisory_xact_lock`, sem buracos nem duplicidade.
- **Recall como fotografia**: `recalls.resultado` guarda a árvore completa no momento da assinatura (com hash), então o
  relatório não muda com movimentações posteriores. O RQ 9.1 é gravado na mesma transação (`registrarExecucaoRq` aceita `tx`).
- **ZPL sem dependências** (`src/lib/rotulo.ts`): módulo puro que alimenta a prévia na tela e o arquivo; texto com `^CI28`
  (UTF-8) e `^FB` para quebra de linha; os caracteres de comando `^` e `~` são removidos do conteúdo.
- **Dossiê em ZIP** (`src/lib/servicos/pacote-dossie.ts`, JSZip): gerado sob demanda, até 366 dias por pacote, com a geração
  registrada na trilha de auditoria junto do hash do manifesto.
- **Arquivos**: `src/lib/storage.ts` grava em disco; trocar por S3/GCS é mudar só esse arquivo.

## Próximos passos

- Fila offline com assinatura posterior (decidir modelo jurídico: PIN do aparelho ou reassinatura online).
- Envio direto à impressora Zebra da fábrica (agente local ou Zebra Browser Print), já que o servidor na nuvem não alcança a rede interna.
- Anexos em NCs e ITs (fotos por passo) e auditoria interna com checklist da IN 04/2007.
- Cobrança/assinatura do SaaS por fábrica.
