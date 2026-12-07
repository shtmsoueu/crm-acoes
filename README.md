# CRM de Ações

SaaS multi-tenant para operações de cobrança. A unidade central é a **Ação**:
`Credor + Assessoria (tenant) + Fase da régua + Público (SQL) + Canal + Fraseologia (com código) + Template + Mailing + Resultado`.

A especificação está em [`docs/`](docs/). Comece pelo [`CLAUDE.md`](CLAUDE.md), que dá a ordem de leitura. As premissas em aberto estão em [`docs/DECISOES-PENDENTES.md`](docs/DECISOES-PENDENTES.md).

**Estado atual:** Fases 0, 1a, 1b e 1c concluídas (Fase 1 do roadmap: ação de SMS de ponta a ponta sem planilha). Próxima: Fase 2.

## Estrutura

```
apps/
  web/           Next.js (App Router) + Tailwind 3 com o preset do design system · ícones lucide-react
  api/           NestJS · migrations SQL em db/migrations · RLS por tenant
  worker/        Jobs da plataforma (snapshot, qualidade, mailing, retorno): BullMQ ou tabela jobs
packages/
  ui/            Tokens (docs/11-design-tokens.json) → CSS variables, preset Tailwind, componentes crm-*
  sms-counter/   Contagem GSM-7/UCS-2, segmentação, transliteração PT-BR, pior caso (DF-01)
  mailing/       Merge e recontagem por linha, A/B estratificado, rodízio de WhatsApp, CSV e retorno
  contracts/     Schemas zod compartilhados
docker-compose.yml   PostgreSQL 18 + Redis 7
```

## Pré-requisitos

- Node.js 22 ou superior
- pnpm 10 (`npm i -g pnpm@10`)
- Docker (recomendado). Sem Docker, use `pnpm db:local` (veja abaixo).

## Executar localmente

```bash
pnpm install
cp .env.example .env
pnpm build                    # gera os pacotes, tokens CSS e as fontes

# Banco e Redis: escolha UM dos caminhos
docker compose up -d          # caminho oficial
pnpm db:migrate               # cria tabelas, RLS e ativa o papel crm_app

# ...ou, sem Docker (só PostgreSQL; roda as migrations sozinho e fica em primeiro plano):
pnpm db:local

# Em outro terminal
pnpm dev                      # web :3000 · api :3001 (só em 127.0.0.1) · worker
```

Para a API e o web em modo produção, rode `pnpm --filter @crm/api start` e `pnpm --filter @crm/web start`.

Observações:
- Sem Redis, o worker sobe e registra uma única linha `Redis … indisponível`, depois fica tentando reconectar. A API e o web não dependem dele.
- `pnpm dev` compila a API e o worker uma vez e reinicia quando `dist/` muda. Ele ainda **não** recompila TypeScript sozinho: rode `pnpm --filter @crm/api dev:build` em outro terminal.
- No Windows, o PostgreSQL embutido não funciona se o projeto estiver num caminho muito longo, porque o `initdb` esbarra no limite de 260 caracteres. Mantenha o repositório num caminho curto.

Abra http://localhost:3000. A página mostra a saúde de **web → API → banco**, incluindo se o RLS está ativo.

### Primeiro acesso (Fase 1a)

1. Se o seu `.env` é da Fase 0, copie para ele o bloco **"Fase 1a"** do `.env.example`: `JWT_SEGREDO`, `CRM_CHAVE_CIFRA`, `CRM_CHAVE_HASH`, `WEB_URL`, `COOKIE_INSEGURO` e `CONEXOES_PERMITIR_REDE_PRIVADA`. Sem as chaves, a API não sobe.
2. Se a pasta `.data/postgres` foi criada antes deste commit, ela pode estar em WIN1252, e as migrations recusam qualquer codificação que não seja UTF-8. Nesse caso, apague a pasta (os dados são só de desenvolvimento) e rode `pnpm db:local` de novo.
3. Em http://localhost:3000/cadastro, cadastre uma empresa fictícia.
4. Ainda não há provedor de e-mail. As mensagens são gravadas como `.txt` em `EMAIL_CAIXA_DIR` (padrão `.data/caixa-saida`). Abra a mais recente e cole o link no navegador para confirmar o e-mail.
5. Entre e siga o caminho **Conexões → Segmentos**:
   - envie um CSV fictício ou cadastre um PostgreSQL ou SQL Server somente leitura;
   - crie o segmento;
   - gere a prévia, que mostra o funil e 20 linhas mascaradas;
   - congele o snapshot.

### Marcas e fraseologia (Fase 1b)

1. Rode `pnpm db:migrate` (ou `pnpm db:local`) para aplicar a migration `0005`.
2. Em **Marcas**, os kits iniciais aparecem sozinhos no primeiro acesso, todos "a confirmar" e sem autorização (exportação bloqueada). Registre uma autorização fictícia para ver a liberação e o logo.
3. Em **Fraseologia → Novo texto**, escolha credor, fase e objetivo e clique em **Gerar variações**. Por padrão o provedor é o `fake` (sem rede). Para usar a IA de verdade, defina `LLM_PROVEDOR=anthropic` e `ANTHROPIC_API_KEY` no `.env`.
4. Salve uma variação com código, envie para revisão e aprove com um usuário que tenha a permissão "aprovar".

A API publica a documentação OpenAPI em http://localhost:3000/api/openapi.json.

### Ações, mailing e retorno (Fase 1c)

1. Rode `pnpm db:migrate` para aplicar a migration `0006`.
2. O **worker** executa snapshot, qualidade do lote, exportação e retorno. Ele usa o mesmo `.env` da API (`DATABASE_URL` e as chaves). Sem `REDIS_URL`, ele consulta a tabela `jobs` a cada segundo; com Redis, recebe os jobs pelo BullMQ. Em produção, `REDIS_URL` é obrigatório na API e no worker.
3. Em **Perfis de exportação**, cadastre o layout da plataforma (telefone, mensagem e Cod_Modelo são obrigatórios).
4. Em **Ações → Nova ação**, escolha credor, fase, segmento e de 1 a 5 textos aprovados (A/B). Na tela da ação:
   - **Gerar snapshot**: congela o público (com progresso).
   - **Conferir qualidade**: % OK, barrados por motivo, maior mensagem, A/B por faixa, rodízio de WhatsApp e amostra.
   - **Exportar mailing**: bloqueado sem autorização de marca vigente (P45) e sem texto aprovado. Gera as partes, o relatório de exceções e o manifesto com SHA-256. **Links** gera URLs assinadas (24 h); os arquivos somem em `MAILING_DIAS_ARQUIVO` dias (padrão 7) e o manifesto fica.
   - **Importar retorno**: "SAIR" e afins entram na lista de supressão do tenant.

Teste com 100 mil linhas fictícias: `pnpm --filter @crm/api exec vitest run test/acoes-mailing.e2e.test.ts`.

### Health-check ponta a ponta

```bash
pnpm e2e:health               # chama o web em /api/health; sai com código 1 se algo falhar
```

## Qualidade

```bash
pnpm lint
pnpm typecheck
pnpm test                     # todos os pacotes via Turborepo
pnpm build
```

- **Isolamento de tenant:** `apps/api/test/isolamento-tenant.test.ts`. As queries rodam como `crm_app`, **sem** `WHERE tenant_id`, e o teste confere que o RLS filtra, bloqueia escrita cruzada e não vaza contexto pelo pool. Sem Docker, o teste sobe um PostgreSQL embutido. Com `TEST_DATABASE_ADMIN_URL`, usa o servidor indicado (como faz a CI).
- **Contraste (DT-05):** `packages/ui/test/contraste.test.ts` lê `docs/11-design-tokens.json` e falha abaixo de 4,5:1.
- **SMS:** `packages/sms-counter/test/` reúne os casos-limite de codificação, segmentação, transliteração e pior caso.

## Banco e multi-tenant

- `DATABASE_ADMIN_URL`: dono do schema, só para migrations.
- `DATABASE_URL`: papel `crm_app` (não é superusuário, não tem BYPASSRLS e não é dono das tabelas). A senha vem de `APP_DB_PASSWORD` e é aplicada pelo runner de migration.
- Na API, todo acesso a dados de tenant passa por `Banco.comTenant(tenantId, fn)`, que abre uma transação com `set_config('app.tenant_id', …, true)`.
- `audit_logs` só aceita inserção. Um trigger bloqueia UPDATE, DELETE e TRUNCATE, inclusive para o dono das tabelas.

## Design system

- Os valores vêm só de `docs/11-design-tokens.json`. Ao rodar `pnpm --filter @crm/ui build`, são gerados `dist/tokens.css`, `dist/ui.css`, `dist/tailwind-preset.cjs` e `dist/tokens.json`.
- Os componentes `crm-*` reescrevem o kit de painéis conforme o DT-02: neutros frios, Inter, cor de ação fixa (Tinta), sem tema por credor, sem modo escuro e sem sombra em repouso.
- A cor do credor só aparece em `.crm-faixa-credor` e `.crm-chip-credor`, pela variável `--crm-credor-cor`, nunca em controles (DV-08).
