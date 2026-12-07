# Estado atual — CRM de Ações — 2026-11-28

Fonte: código e git da branch `feat/fase-1b` (diretório de trabalho), não os docs de especificação.
Projeto: SaaS multi-tenant de cobrança. Monorepo pnpm + Turborepo: `apps/web` (Next.js 16), `apps/api` (NestJS),
`apps/worker` (BullMQ), `packages/{contracts,ui,sms-counter,sql-guard,leads,fraseologia}`. PostgreSQL com RLS.
Diretório de trabalho tem 6 arquivos **sem commit** (2 correções, ver §9): `apps/api/package.json`,
`apps/api/scripts/dev.mjs`, `apps/web/lib/api.ts`, `apps/web/lib/espera-api.ts`, `apps/web/lib/espera-api.test.ts`,
`apps/web/app/_ui/estados.tsx`.

## 1. Branches

| Branch | Último commit | vs main | Conteúdo |
|---|---|---|---|
| `main` | `4d97426` chore: postgres nativo sem docker, migrations e RLS confirmados | — | Fase 0 + Fase 1a + dev sem Docker |
| `feat/fase-1b` (atual) | `ba1e7a1` docs: premissas da 1b com o que foi verificado e os desvios do doc 04 | +13 / −0 | Fase 1b: Brand Kits, fraseologia SMS, telas; 54 arquivos, +5095 linhas. Não mergeada |
| `feat/fase-1a` | `bdb49f7` fix(web): redefinir-senha nao perde o token com o efeito duplo do StrictMode em dev | +0 / −3 | Já contida em main (obsoleta) |
| `feat/dev-sem-docker` | `4d97426` (igual a main) | +0 / −0 | Já contida em main (obsoleta) |
| `feat/deploy` | `4d97426` (igual a main) | +0 / −0 | Criada, vazia; nenhum trabalho de deploy feito |

## 2. Fase atual (roadmap docs/09)

Fase em curso: **1b concluída na branch, aguardando revisão/merge**. Próxima: 1c.

| Fase | Item | Situação | Onde |
|---|---|---|---|
| 0 | Scaffold monorepo, CI (lint/typecheck/build/test/e2e:health) | Pronto | main |
| 0 | Auth básica + tenant | Pronto | main |
| 0 | `sms-counter` (GSM-7, 160, pior caso) com testes | Pronto | main |
| 1 | Upload CSV/XLSX + conexão direta PostgreSQL e SQL Server (somente leitura) | Pronto | main (1a) |
| 1 | Segmentos visuais + SQL avançado validado por parser (`sql-guard`) | Pronto | main (1a) |
| 1 | Pipeline de higienização, prévia mascarada, snapshot imutável | Pronto | main (1a) |
| 1 | Brand Kits com autorização e vigência; logo bloqueado sem autorização | Pronto | feat/fase-1b |
| 1 | Fraseologia SMS: geração por IA (fake padrão; Anthropic opcional), validador, aprovação | Pronto | feat/fase-1b |
| 1 | Entidade **Ação** (liga segmento, fraseologia, marca, canal) | Pendente | 1c |
| 1 | Perfis de exportação de mailing (bloqueio real por autorização) | Pendente | 1c |
| 1 | Importação de retorno com opt-out automático | Pendente | 1c (lista de supressão manual já existe) |
| 2 | Templates de e-mail, fraseologia de e-mail, painel de resultados, A/B | Pendente | — (`usage_events` já grava tokens) |
| 3 | Multi-tenant com RLS, RBAC 5 papéis, auditoria, aceites legais | Parcial (feito) | main |
| 3 | Convite com aceite, planos, gateway, metering, indicação, MFA | Pendente | Interfaces fake / TODO |
| 3 | Hardening de segurança e LGPD | Parcial | CPF mascarado/HMAC, credenciais cifradas, anti-SSRF |
| 4 | Agente on-premise, novos canais, SSO | Pendente | Só especificação (`docs/12`) |

## 3. Telas existentes (apps/web)

Papéis: Owner, Admin, Analista, Aprovador, Visualizador. Permissões: Owner = todas; Admin = todas menos `faturamento`;
Analista = `criar_acao`, `exportar`, `ver`; Aprovador = `aprovar`, `ver`; Visualizador = `ver`.
A web só esconde; a API barra (guard RBAC).

| Rota | O que faz | Acesso |
|---|---|---|
| `/` | Health ponta a ponta web → api → banco (RLS) | Público |
| `/cadastro` | Cadastro da empresa em 3 passos (CNPJ, responsável, aceites) | Público |
| `/confirmar-email` | Confirma e-mail por token | Público |
| `/entrar` | Login | Público |
| `/recuperar-senha` | Pede link de redefinição (resposta não revela conta) | Público |
| `/redefinir-senha` | Redefine ou define primeira senha (token no fragmento) | Público (com token) |
| `/conta` | Dados do usuário e alteração de senha | Todos |
| `/segmentos` | Lista de segmentos | Ver: todos · criar: Owner, Admin, Analista |
| `/segmentos/novo` | Criar segmento (visual ou SQL) | Owner, Admin, Analista |
| `/segmentos/[id]` | Prévia (contagem, funil, 20 linhas mascaradas), snapshot, versões | Ver: todos · alterar: Owner, Admin, Analista |
| `/conexoes` | Conexões PG/SQL Server (somente leitura) e upload CSV/XLSX | Ver: todos · gerenciar: Owner, Admin |
| `/bancos-origem` | Mapa código do banco de origem → nome exibível (DF-08) | Ver: todos · editar: Owner, Admin |
| `/supressoes` | Lista de supressão (só HMAC; nunca mostra o valor) | Owner, Admin |
| `/marcas` | Brand Kits do tenant e dos credores, situação da autorização | Ver: todos · editar: Owner, Admin |
| `/marcas/[id]` | Editor do kit: identidade, autorização, regras verbais, ofertas, canais, logo | Ver: todos · editar: Owner, Admin |
| `/fraseologia` | Biblioteca de textos (filtros credor/objetivo/fase/status) | Ver: todos · criar: Owner, Admin, Analista |
| `/fraseologia/nova` | Gera variações, valida por código, simulador de SMS, salva com código | Owner, Admin, Analista |
| `/fraseologia/[id]` | Revisão: enviar, aprovar, reprovar | Ver: todos · editar: Owner, Admin, Analista · aprovar: Owner, Admin, Aprovador |
| `/usuarios` | Criar usuário, mudar papel/status | Owner, Admin |
| `/auditoria` | Trilha de auditoria | Owner, Admin |

## 4. API (apps/api) — 59 rotas

| Módulo | Rotas |
|---|---|
| health | `GET /health` |
| openapi | `GET /openapi.json` |
| auth | `POST /v1/auth/cadastro` · `POST /v1/auth/confirmar-email` · `POST /v1/auth/login` · `POST /v1/auth/renovar` · `POST /v1/auth/sair` · `POST /v1/auth/recuperar-senha` · `POST /v1/auth/redefinir-senha` · `GET /v1/auth/eu` · `POST /v1/auth/alterar-senha` |
| usuarios | `GET /v1/usuarios` · `POST /v1/usuarios` · `PATCH /v1/usuarios/:id` · `GET /v1/auditoria` |
| dados: conexões | `GET /v1/conexoes` · `POST /v1/conexoes` · `PUT /v1/conexoes/:id` · `DELETE /v1/conexoes/:id` · `POST /v1/conexoes/:id/testar` · `POST /v1/conexoes/arquivo` · `POST /v1/sql/validar` |
| dados: segmentos | `GET /v1/segmentos` · `POST /v1/segmentos` · `GET /v1/segmentos/:id` · `POST /v1/segmentos/:id/previa` · `POST /v1/segmentos/:id/versoes` · `GET /v1/segmentos/:id/snapshots` · `POST /v1/segmentos/:id/snapshots` · `GET /v1/snapshots/:id` |
| dados: apoio | `GET /v1/bancos-origem` · `PUT /v1/bancos-origem` · `GET /v1/supressoes` · `POST /v1/supressoes` · `DELETE /v1/supressoes/:id` |
| marcas | `GET /v1/marcas` · `POST /v1/marcas` · `GET /v1/marcas/:id` · `PUT /v1/marcas/:id` · `POST /v1/marcas/:id/arquivar` · `POST /v1/marcas/:id/autorizacoes` · `POST /v1/marcas/:id/autorizacoes/:aut/revogar` · `PUT /v1/marcas/:id/regras-verbais` · `POST /v1/marcas/:id/ofertas` · `POST /v1/marcas/:id/ofertas/:oferta/encerrar` · `POST /v1/marcas/:id/canais` · `POST /v1/marcas/:id/canais/:canal/encerrar` · `POST /v1/marcas/:id/logos/:variante` · `GET /v1/marcas/:id/logos/:variante` · `GET /v1/marcas/:id/exportacao` |
| fraseologia | `POST /v1/fraseologias/gerar` · `POST /v1/fraseologias/validar` · `GET /v1/fraseologias/codigo-sugerido` · `GET /v1/fraseologias` · `POST /v1/fraseologias` · `GET /v1/fraseologias/:id` · `PUT /v1/fraseologias/:id` · `POST /v1/fraseologias/:id/enviar` · `POST /v1/fraseologias/:id/aprovar` · `POST /v1/fraseologias/:id/reprovar` |

Web acessa a API pelo rewrite `/api/v1/*` (mesma origem, cookies SameSite=Strict, CSRF por cabeçalho).

## 5. Banco

5 migrations SQL (`apps/api/db/migrations`), todas aplicadas no banco local: 0001 fundações, 0002 identidade,
0003 dados, 0004 permissões de banco (só GRANT/REVOKE), 0005 marcas e fraseologia. RLS conferido no catálogo do
PostgreSQL (`pg_class`), não só no SQL.

| Tabela | RLS ativo | RLS forçado | Guarda |
|---|---|---|---|
| tenants | s | s | Empresa (a linha é o tenant) |
| users | s | s | Usuários, papel, status, hash Argon2id |
| audit_logs | s | s | Trilha de auditoria, só inserção |
| legal_acceptances | s | s | Aceite de Termos/Privacidade/DPA com versão e data |
| auth_tokens | s | s | Links de uso único (só hash SHA-256) |
| sessions | s | s | Refresh token rotativo; reuso revoga a família |
| data_sources | s | s | Conexões e arquivos; credenciais cifradas |
| bancos_origem | s | s | Código do banco de origem → nome exibível |
| suppression_list | s | s | Supressão do tenant (HMAC do valor) |
| segments | s | s | Segmentos |
| segment_versions | s | s | Versões imutáveis do segmento |
| segment_snapshots | s | s | Resultado congelado; `acao_id` nulo até existir a Ação |
| snapshot_leads | s | s | Leads do snapshot; documento como HMAC + cifrado |
| brand_kits | s | s | Kits Tenant e Credor; arquiva, não apaga |
| brand_kit_autorizacoes | s | s | Autorização de marca: contrato, responsável, vigência |
| brand_kit_regras_verbais | s | s | Regras "usar/evitar" por credor |
| ofertas | s | s | Ofertas e selos com fonte e validade |
| canais_oficiais | s | s | Link, WhatsApp, 0800, aviso antifraude |
| brand_kit_logos | s | s | Logos versionados, arquivo cifrado fora de pasta pública |
| fraseologias | s | s | Uma linha por versão; `familia_id` agrupa o código |
| usage_events | s | s | Uso/custo de IA (tokens) |
| schema_migrations | n | n | Controle de migrations (sem tenant) |

## 6. Testes — run real de 2026-11-28 (diretório de trabalho, com as correções sem commit)

`pnpm lint`: 15/15 tarefas ok · `pnpm typecheck`: 15/15 ok · `pnpm test --force`: 15/15 ok.

| Pacote | Arquivos | Testes | Resultado |
|---|---|---|---|
| api | 8 | 193 | 192 ok, 1 pulado (SQL Server real, exige `TEST_MSSQL_URL`) |
| leads | 3 | 113 | ok |
| sql-guard | 2 | 92 | ok |
| contracts | 4 | 77 | ok |
| sms-counter | 3 | 59 | ok |
| ui (tokens + contraste) | 2 | 56 | ok |
| fraseologia | 3 | 55 | ok |
| web | 2 | 13 | ok |
| worker | 2 | 9 | ok |
| **Total** | **29** | **667** | **666 ok, 1 pulado, 0 falhas** |

Testes de API rodam contra PostgreSQL real; há teste de isolamento de tenant (`isolamento-tenant`, `dados.e2e`,
`marcas-fraseologia.e2e`).

Sem teste:
- Web: nenhuma tela/componente React testado; só `lib/saude` e `lib/espera-api`.
- Sem teste de navegador/E2E de UI (Playwright não instalado no projeto).
- SQL Server real: pulado por padrão.
- Provedor Anthropic real: só testado com cliente simulado (sem chamada de rede).
- Worker: só fila em memória e processadores simples; Redis real não testado.
- Scripts de dev (`scripts/dev.mjs` da api/worker, `fontes.mjs`).

## 7. Identidade visual (vs docs/10-ROD e docs/11-design-tokens.json)

Conferido: nenhuma cor hex/rgb fixa em `apps/web` ou `packages/ui` fora dos tokens gerados; sem classes
`rounded-*`/`shadow-*` do Tailwind nas telas; sem modo escuro (DT-03 ok); botão primário com cor de ação fixa
e seta "→" (DV-08/DV-12); foco por anel `--crm-acao-foco`; cor do credor só em chip (ponto de 8 px), faixa
decorativa e prévia (DV-08 ok); selos de fase com rótulo escrito (DV-10); teste de contraste ≥ 4,5:1 dos pares
semânticos roda no `pnpm test` do CI (DT-05).

| Ponto | ROD/tokens | Implementação | Divergência |
|---|---|---|---|
| DV-12 squircle | ROD: squircle 16,8% no botão primário | Botão usa `raio-sm` (8 px), retângulo arredondado | Segue os tokens (`botao-primario.raio = raio-px.sm`); ROD e tokens divergem entre si; squircle só previsto para ícone |
| DV-03 Inter Display | Família separada para títulos ≥ 24 px | `Inter Display` é alias do mesmo arquivo Inter variável (eixo `opsz`) | Aproximação registrada em P18 |
| DV-06 espaçamento base 4 | 4·8·12·16·24·32·48·64 | `componentes.css` tem px literais fora da escala: 2, 5, 6, 7, 10, 14 (paddings/gaps) | Pequena; não são tokens |
| Regra 7 "só via tokens" | Raios/espaços por token | Alguns tamanhos literais (`max-width: 1088px`, `min-height: 72px`, ponto 8 px) | Pequena |
| DV-09 fases | 6 cores de fase | Classes e pares de contraste existem; Ação (que usa fase) ainda não existe | Uso real pendente da 1c |
| DF-09 / DT-04 | Render de e-mail 600 px, PNG @2x | Não implementado | Fase 2 |

## 8. Premissas e decisões (docs/DECISOES-PENDENTES.md)

**Abertas (todas não bloqueiam; default do ROD aplicado):**
Q1 BTG: credor direto ou banco de origem? · Q2 Autorização de marca dos credores · Q3 Sams Club no MVP ·
Q4 Nome e marca do produto · Q5 Reaproveitamento do kit Leal.

**Premissas registradas (ID e título):**

| Fase | Itens |
|---|---|
| 0 | P1 Stack do backend · P2 Auth na Fase 0 · P3 Tenant na Fase 0 · P4 Criação de tenant · P5 Banco sem Docker · P6 SMS: codificação × política · P7 `Ç` × `ç` · P8 Extensão GSM-7 · P9 Pior caso · P10 Marcador sem pior caso · P11 Transliteração · P12 Primeiro nome · P13 Contraste (DT-05) · P14 Achado nos tokens · P15 Selos de estado · P16 Hover da ação · P17 Peso 500 do kit · P18 Inter Display · P19 Tailwind · P20 Modo escuro |
| 1a | P21 E-mail do usuário · P22 Login antes do tenant · P23 CNPJ alfanumérico · P24 Codificação do banco · P25 Rate limit e bloqueio · P26 Senhas vazadas · P27 Sessão · P28 Links de e-mail · P29 Envio de e-mail · P30 Convite × criação de usuário · P31 Escalada de privilégio · P32 MFA · P33 Limites do plano · P34 Conexão direta e SSRF · P35 Usuário do banco do cliente · P36 Upload de arquivo · P37 Segmento visual × SQL · P38 Banco de origem (DF-08) · P39 Snapshot · P40 IP do cliente · P41 SQL Server · P42 Agente on-premise (modo B) |
| 1b | P43 Kits iniciais · P44 Exclusão · P45 Autorização e exportação · P46 Logo · P47 Ofertas · P48 Provedor de IA · P49 Aprovação · P50 Versões · P51 Variáveis disponíveis · P52 Limites de uso · P53 Ação · P54 Custo estimado no card · P55 Reuso da biblioteca |

## 9. Bugs e pendências técnicas conhecidas

| # | Item | Impacto | Estado |
|---|---|---|---|
| 1 | **Watch da API no Windows reinicia em loop**: `node --watch-path=./dist --env-file-if-exists=../../.env` observa o repositório inteiro (inclui `node_modules` e `apps/web/.next`); cada compilação do Next reinicia a API (50 reinícios num run de ~11 min; conexão recusada entre reinícios) | Dev instável | Corrigido sem commit: `apps/api/scripts/dev.mjs` lê o `.env` em runtime e o watch fica só em `dist` (mesma correção do worker, `c7cbefe`). Ainda não validado num `pnpm dev` limpo. Bug também está em main |
| 2 | Telas mostravam "Não deu certo" enquanto a API sobe (proxy do Next devolve 500 texto puro) | UX no boot/deploy | Corrigido sem commit: GET repete por até 15 s com "Conectando ao servidor…"; POST não repete; 8 testes novos. Não validado no navegador com a API fora |
| 3 | Rate limit em memória (P25) | Não funciona com mais de uma instância | TODO(escala): Redis |
| 4 | Snapshot síncrono na API (P39) | Bases grandes travam a requisição | Mover para worker |
| 5 | Worker sem `REDIS_URL` usa fila em memória | Jobs da API não chegam ao worker | Exigir Redis fora do dev |
| 6 | E-mail transacional grava `.txt` em disco (P29) | Sem envio real | TODO(confirmar-doc-oficial) |
| 7 | Chave de cifra em variável de ambiente | Sem KMS/Vault | TODO(confirmar-doc-oficial) |
| 8 | Logos/arquivos em disco local | Sem objeto cifrado (S3/KMS) | TODO(infra) |
| 9 | Conexão SQL Server: risco residual de DNS rebinding entre resoluções | Segurança | TODO(seguranca) |
| 10 | MFA, gateway de pagamento, limites de plano reais | Fase 3 | Interfaces fake (`FranquiaSemLimite`, `LimitesStarter`) |
| 11 | Branches obsoletas (`feat/fase-1a`, `feat/dev-sem-docker`) e `feat/deploy` vazia | Organização | Limpar |
| 12 | Nenhum deploy configurado (só dev local e CI) | Sem ambiente compartilhado | `feat/deploy` não iniciada |

## 10. Próximos passos sugeridos

1. Commitar as 2 correções (#1 e #2 da §9) em commits separados e validar com um `pnpm dev` limpo no Windows.
2. Revisar e mergear `feat/fase-1b` em `main`; apagar `feat/fase-1a` e `feat/dev-sem-docker`.
3. Fase 1c: entidade Ação + exportação de mailing com bloqueio por autorização + retorno com opt-out → fecha a Fase 1.
4. Testes de UI com Playwright para os fluxos críticos (login, segmento → snapshot, fraseologia → aprovação), após autorização para instalar.
5. Definir o alvo de deploy (`feat/deploy`) e resolver antes #3, #5 e #8 da §9.
