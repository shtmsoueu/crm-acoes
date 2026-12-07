# CLAUDE.md — CRM de Ações

Instruções permanentes do projeto. Leia este arquivo inteiro no início de cada sessão.

## O que é este projeto
SaaS multi-tenant para operações de cobrança. A unidade central é a **Ação**:
`Credor + Assessoria (tenant) + Fase da régua + Público (SQL) + Canal + Fraseologia (com código) + Template + Mailing + Resultado`.

## Fonte da verdade
A especificação completa está em `docs/`. **Escopo e ordem de trabalho atuais: `docs/14-produto-sms.md`** (SMS por arquivo para o Kolmeya, sem API) e o estado em `docs/estado-atual.md`. `docs/arquivo/` é só histórico.

Ordem de leitura e precedência:
1. `docs/10-ROD-identidade-visual.md`: decisões registradas (DV/DC/DF/DT). **Prevalece sobre qualquer outro doc em caso de conflito.**
2. `docs/00-visao-geral.md`: conceito, glossário e decisões em aberto.
3. `docs/08-arquitetura-tecnica.md`: stack, módulos e ADRs.
4. O doc do módulo que estiver sendo construído (`01` a `07`).
5. `docs/14-produto-sms.md` (etapas S0–S6), `docs/13-reestruturacao-produto.md` (navegação, credor, biblioteca e Kolmeya) e `docs/12-integracao-kolmeya.md` (formatos). O `docs/09-roadmap-mvp.md` é o roadmap original, substituído pelo doc 14.
6. `docs/11-design-tokens.json`: **única** fonte de cores, tipografia, raios e espaços.

`referencias/` contém o material visual original (kit CSS, brandbooks em PDF, logos). Serve **só para consulta**: não importe nada de lá direto no código de produção. Os logos de credores nunca vão para pasta pública.

## Stack (ADR-01 a ADR-06)
- Monorepo pnpm + Turborepo: `apps/web` (Next.js App Router, TypeScript, Tailwind), `apps/api` (NestJS), `apps/worker` (fila na tabela `jobs`), `packages/ui`, `packages/sms-counter`, `packages/contracts` (zod).
- PostgreSQL com `tenant_id` em todas as tabelas + Row Level Security. A fila dos jobs é a tabela `jobs` no próprio PostgreSQL (sem Redis desde a S0 do plano SMS).
- Docker Compose para desenvolvimento local.

## Regras inegociáveis
1. **Isolamento de tenant:** toda query passa por RLS; todo módulo tem teste de isolamento.
2. **Banco do cliente é somente leitura:** só `SELECT`/`WITH`, validados por **parser** (não regex), com timeout e limite de linhas.
3. **Nenhum dado real de lead vai para o LLM:** a geração usa placeholders (`{primeiro_nome}`); o merge com dados reais acontece só no worker de mailing.
4. **A contagem de SMS é feita por código**, nunca pela IA. GSM-7, 160 caracteres, sem acento, pior caso (nome de 12 letras, `R$ 99.999,99`, maior nome de banco).
5. **Todo texto tem código** (`Cod_Modelo`) e vai para o mailing e para o log.
6. **Logo do credor só com Brand Kit autorizado e vigente**; sem isso, o nome vai por escrito.
7. **Cor do credor nunca pinta controles do shell** (DV-08). Cores, fontes e raios só via tokens de `docs/11-design-tokens.json`.
8. **Contraste:** teste no CI que falha abaixo de 4,5:1 em qualquer par semântico de texto.
9. CPF sempre mascarado em tela e em log. Credenciais cifradas e nunca devolvidas ao frontend.
10. Dados de teste **sempre fictícios**, inclusive nomes de pessoas.

## Forma de trabalhar
- Trabalhe **uma etapa por vez** (ver `docs/14-produto-sms.md`). Ao fim de cada fase, pare e apresente: o que foi feito, critérios de aceite marcados, como testar e o que ficou pendente.
- TDD nos pacotes de regra (`sms-counter`, validador de SQL, validador de fraseologia, pipeline de higienização).
- **Não invente** APIs de gateway de pagamento, LLM ou plataforma de disparo. Crie uma interface (`PaymentProvider`, `LlmProvider`, `DispatchPlatform`) com implementação fake e marque `TODO(confirmar-doc-oficial)`.
- Pendências Q1–Q5 do ROD: não bloqueiam. Use o default indicado no ROD e registre a premissa em `docs/DECISOES-PENDENTES.md`.
- Commits pequenos, mensagens em português, padrão Conventional Commits.
- Interface em português do Brasil.

## Comandos (atualizar quando existirem)
- `pnpm install` · `pnpm build` · `pnpm dev` · `pnpm test` · `pnpm lint` · `pnpm typecheck`
- `docker compose up -d` + `pnpm db:migrate` (ou, sem Docker, `pnpm db:local`)
- `pnpm e2e:health`: health-check web → api → banco (com web e api no ar)
