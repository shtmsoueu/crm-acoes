# Estado atual — CRM de Ações — 2026-11-28 · Fase 1c

Fonte: código e git da branch `feat/fase-1c` (rodando na VPS Ubuntu 26.04, usuário `dev`, PostgreSQL 18.6 nativo), não
os docs de especificação. Resumo anterior: [`../2026-11-28/resumo-claude.md`](../2026-11-28/resumo-claude.md) (Fase 1b).
Projeto: SaaS multi-tenant de cobrança. Monorepo pnpm + Turborepo: `apps/web` (Next.js 16), `apps/api` (NestJS),
`apps/worker` (BullMQ), `packages/{contracts,ui,sms-counter,sql-guard,leads,fraseologia,mailing}`. PostgreSQL com RLS.
Diretório de trabalho **limpo** (tudo commitado e enviado).

## 1. Branches

| Branch | Último commit | vs main | Conteúdo |
|---|---|---|---|
| `main` | `797defe` docs(rod): corrige DV-12 | — | Fases 0, 1a e 1b |
| `feat/fase-1c` (atual) | `e5dabd9` fix(web): proxy para a API repassa uploads de até 50 MB | +12 / −0 | Fase 1c + dev só em 127.0.0.1; 82 arquivos, +7140 linhas. **Não mergeada** |
| `feat/deploy` | `3ffc82d` feat(deploy): worker com banco, chaves e arquivos e API com REDIS_URL para a Fase 1c | +4 / −0 | Scripts do deploy de teste (`deploy/`), basic auth no Caddy, ajustes para a 1c. **Não executada, não mergeada** (por decisão) |
| `feat/fase-1b` | `797defe` (igual a main) | +0 / −0 | Já contida em main (obsoleta) |

O commit `feat(api): variável HOST` está nas duas branches de trabalho (`ef48edf` na 1c, `46d61bb` no deploy): é a mesma
mudança e não conflita no merge.

## 2. Fase atual (roadmap docs/09)

Fase em curso: **1c concluída na branch, aguardando revisão/merge**. Com ela, a **Fase 1 (MVP interno) está completa**:
uma ação de SMS do início ao fim sem planilha manual. Próxima: Fase 2.

| Fase | Item | Situação | Onde |
|---|---|---|---|
| 0 | Scaffold, CI, auth básica, `sms-counter` | Pronto | main |
| 1a | Upload/conexões somente leitura, segmentos, higienização, snapshot | Pronto | main |
| 1b | Brand Kits com autorização, fraseologia SMS com IA, validador e aprovação | Pronto | main |
| 1c | Entidade **Ação** (fase obrigatória, DC-04) ligando snapshot (`acao_id`), textos aprovados (A/B), marca e canal | Pronto | feat/fase-1c |
| 1c | Snapshot, qualidade, exportação e retorno **no worker**, com progresso na tela | Pronto | feat/fase-1c |
| 1c | Perfis de exportação; mailing em streaming com merge e recontagem por linha, A/B estratificado, rodízio de WhatsApp, janela por credor, Cod_Modelo por linha | Pronto | feat/fase-1c |
| 1c | Manifesto com SHA-256, relatório de exceções, URL assinada com expiração, remoção dos arquivos vencidos | Pronto | feat/fase-1c |
| 1c | Exportação bloqueada sem autorização de marca (P45) e sem texto aprovado | Pronto | feat/fase-1c |
| 1c | Importação de retorno com opt-out automático e telefone inválido recorrente | Pronto | feat/fase-1c |
| 1c | Ícones de traço (lucide-react) e estados vazios com ícone + frase + ação; espaçamento só em tokens | Pronto | feat/fase-1c |
| 2 | Templates de e-mail, fraseologia de e-mail, painel de resultados, A/B com intervalo | Pendente | — (`retorno_eventos` já guarda Cod_Modelo e variação) |
| 3 | Convites, planos, gateway, metering, indicação, MFA, hardening | Pendente | Interfaces fake / TODO |
| 4 | Agente on-premise, novos canais, SSO | Pendente | Só especificação (`docs/12`) |

### Critérios de aceite do doc 05 §6

- [ ] O arquivo é aceito na importação da plataforma real sem edição manual. **Não verificável aqui**: faltam o nome e o
  arquivo-modelo de cada plataforma (doc 05 §2). Os perfis são configuráveis; os prontos dependem desse material.
- [x] Contagens do manifesto = linhas do arquivo + exceções (`contagens.conferencia`; testado com 100 mil linhas).
- [x] Nenhuma linha ultrapassa o limite configurado (cada linha baixada é recontada pelo `sms-counter` no teste).
- [x] Opt-out importado bloqueia o contato em todas as ações futuras do tenant (testado com uma segunda ação).

## 3. Telas (apps/web)

Novas ou alteradas na 1c (as demais seguem como no resumo da 1b). A web só esconde; a API barra (guard RBAC).

| Rota | O que faz | Acesso |
|---|---|---|
| `/acoes` | Lista de ações (fase, credor, público, Cod_Modelo, situação). Tela inicial após o login | Ver: todos · criar: Owner, Admin, Analista |
| `/acoes/nova` | Credor, fase (obrigatória), segmento, 1–5 textos aprovados vigentes (A–E), perfil, regra de telefone, divisão A/B, data limite, link | Owner, Admin, Analista |
| `/acoes/[id]` | Público (snapshot com progresso), textos, bloqueios, **qualidade do lote** (% OK, barrados por motivo, maior mensagem, A/B por faixa, rodízio de WhatsApp, amostra), exportação, manifesto, links assinados, retorno, editar, arquivar | Ver: todos · snapshot/qualidade/retorno: Owner, Admin, Analista · exportar/links: Owner, Admin, Analista |
| `/perfis-exportacao` | Layout da plataforma: formato, delimitador, codificação, cabeçalho, colunas, telefone, mensagem mesclada ou template, linhas por arquivo, nome do arquivo | Ver: todos · editar: quem exporta |
| `/marcas/[id]` | + Janela de disparo (DF-07) e estados vazios em cores, autorizações, regras, ofertas e canais | Como antes |
| `/segmentos/[id]` | "Congelar snapshot" agora roda no worker e mostra o progresso | Como antes |
| Menu | Ícones de traço (16 px) ao lado de cada rótulo; entradas **Ações** e **Perfis de exportação** | — |

## 4. API (apps/api) — 77 rotas (+18)

| Módulo | Rotas novas |
|---|---|
| acoes | `GET /v1/acoes` · `POST /v1/acoes` · `GET /v1/acoes/:id` · `PUT /v1/acoes/:id` · `POST /v1/acoes/:id/arquivar` · `POST /v1/acoes/:id/snapshot` (202) · `POST /v1/acoes/:id/qualidade` (202) · `POST /v1/acoes/:id/exportacoes` (202) · `POST /v1/acoes/:id/retornos` (202) |
| exportações | `GET /v1/exportacoes/:id` (manifesto) · `POST /v1/exportacoes/:id/links` (URLs assinadas) · `GET /v1/arquivos/:tenant/:id/:arquivo` (público, HMAC + expiração) |
| perfis | `GET /v1/perfis-exportacao` · `POST /v1/perfis-exportacao` · `PUT /v1/perfis-exportacao/:id` · `POST /v1/perfis-exportacao/:id/arquivar` |
| jobs | `GET /v1/jobs/:id` (progresso) |

Mudou: `POST /v1/segmentos/:id/snapshots` responde **202 com o job** (antes 201 com o snapshot). `GET /v1/fraseologias`
ganhou `vigentes=1` (última versão aprovada de cada código).

Worker (`apps/worker`) importa o executor de `@crm/api/jobs`: com `REDIS_URL` consome a fila BullMQ `jobs` (e varre a
tabela a cada 30 s como rede de segurança); sem Redis, consulta a tabela a cada 1 s. Manutenção a cada 60 s: jobs
abandonados e arquivos de mailing vencidos.

## 5. Banco

6 migrations aplicadas no banco local `crm_acoes` (0006 aplicada nesta fase); 31 tabelas. RLS conferido no catálogo
(`pg_class`) para as novas:

| Tabela | RLS ativo | RLS forçado | Guarda |
|---|---|---|---|
| export_profiles | s | s | Perfis de exportação (arquiva, não apaga) |
| acoes | s | s | A Ação: fase, credor, segmento, snapshot, perfil, regras de telefone e A/B |
| acao_variacoes | s | s | Variações A–E → versão aprovada de fraseologia |
| jobs | s | s | Estado, progresso e resultado dos trabalhos do worker |
| action_exports | s | s | Manifesto (fica), arquivos (expiram), contagens, expiração |
| export_linhas | s | s | Uma linha por contato exportado: telefone (HMAC), Cod_Modelo, variação, estrato. Imutável |
| retornos | s | s | Retorno enviado (arquivo apagado após processar) e resumo |
| retorno_eventos | s | s | Evento por telefone com Cod_Modelo e variação. Imutável |
| telefones_invalidos | s | s | Ocorrências de número inválido (2+ = descartado no mailing) |

Também: `brand_kits.janela_disparo` (DF-07); FK `segment_snapshots.acao_id → acoes`. Funções `SECURITY DEFINER` novas
(dono `crm_auth`, sem EXECUTE para PUBLIC): `jobs_reservar`, `jobs_encerrar_abandonados`, `exportacoes_expiradas`.

## 6. Testes — run real de 2026-11-28 (branch `feat/fase-1c`, PostgreSQL local)

`pnpm lint`: 18/18 · `pnpm typecheck`: 18/18 · `pnpm build`: 10/10 · `pnpm test --force`: 18/18.

| Pacote | Arquivos | Testes | Resultado |
|---|---|---|---|
| api | 9 | 222 | 221 ok, 1 pulado (SQL Server real, exige `TEST_MSSQL_URL`) |
| leads | 3 | 113 | ok |
| sql-guard | 2 | 92 | ok |
| contracts | 5 | 84 | ok (+7: ação, perfil, janela) |
| sms-counter | 3 | 59 | ok |
| ui (tokens, contraste, escala de espaço) | 2 | 58 | ok |
| fraseologia | 3 | 55 | ok |
| mailing (novo) | 1 | 22 | ok |
| web | 3 | 16 | ok (+3: escala, imagem decorativa, estados vazios) |
| worker | 3 | 11 | ok (+2) |
| **Total** | **34** | **732** | **731 ok, 1 pulado, 0 falhas** |

**100 mil linhas fictícias** (`apps/api/test/acoes-mailing.e2e.test.ts`, 13 testes, ~23 s): upload → segmento →
snapshot no worker (100 000 leads) → qualidade → exportação bloqueada sem autorização → exportação em 3 partes de até
40 000 linhas (106 971 linhas + 3 028 exceções = 109 999 contatos) → download pela URL assinada com SHA-256 conferido e
cada linha recontada (≤ 160, GSM-7, sem marcador) → URL adulterada/expirada = 403 → retorno com 50 SAIR e 30
inválidos → nova ação sem esses contatos → arquivos expirados removidos, manifesto mantido → isolamento entre tenants.
A/B por faixa de atraso com diferença < 2% e WhatsApp em partes iguais (diferença ≤ 1).

**Fluxo de ponta a ponta no `pnpm dev`** (web → API → worker sem Redis → PostgreSQL), 20 mil linhas, 5,6 s: 19 500
linhas + 500 exceções (sem celular); A/B 9 750 × 9 750; WhatsApp 9 750 × 9 750; exportação bloqueada sem autorização;
2 partes + exceções com SHA-256 conferido pela URL assinada; retorno com 10 SAIR → 10 itens na supressão.

Também verificado: upload de 17,5 MB pela web (proxy do Next) chega inteiro (antes: cortado em 10 MB, HTTP 500).

Sem teste:
- Telas React (não há Playwright); as páginas novas só foram conferidas por build, typecheck e HTTP 200, **sem navegador**.
- Redis/BullMQ real (não instalado no dev): o modo BullMQ do worker e o despacho da API não rodaram.
- Basic auth do Caddy (`feat/deploy`): o download do binário do Caddy para validar o Caddyfile foi negado; não testado.

## 7. Identidade visual (vs docs/10-ROD e docs/11-design-tokens.json)

| Ponto | ROD/tokens | Implementação | Situação |
|---|---|---|---|
| DV-06 espaçamento base 4 | 4·8·12·16·24·32·48·64 | `componentes.css` sem px fora da escala (2, 5, 6, 7, 10, 14, 22 → tokens). Escala do Tailwind **substituída** pelos tokens | **Corrigido** (testes no `@crm/ui` e `@crm/web`) |
| Ícones | — (pedido da 1c) | lucide-react 1.72.0, traço 1,75, sempre com rótulo; `Vazio` com ícone + frase + ação em todas as listas | Novo |
| Imagens | Sem decorativa nas telas de trabalho | Só o logo do credor (conteúdo, com `alt`); teste barra outras | Ok |
| DV-08 cor do credor | Só faixa, chip e prévia | Ação usa faixa de contexto e chip; botões seguem a Tinta | Ok |
| DV-09 fases | 6 cores de fase | Selo de fase na lista e no detalhe da Ação | Uso real ok |
| DV-09 uma codificação por visual | — | Barras de A/B e WhatsApp na cor de ação (neutra), não em cor de fase/credor | Ok |
| DV-12, DV-03 | — | Sem mudança desde a 1b | Ver resumo anterior |

## 8. Premissas e decisões (docs/DECISOES-PENDENTES.md)

**Abertas (não bloqueiam; default do ROD aplicado):** Q1 BTG · Q2 Autorização de marca dos credores · Q3 Sams Club ·
Q4 Nome e marca do produto · Q5 Reaproveitamento do kit Leal.

| Fase | Itens |
|---|---|
| 0, 1a, 1b | P1–P58 (ver resumo anterior); P39 atualizada (snapshot no worker) |
| 1c | P59 Ação · P60 Jobs do worker · P61 Snapshot no worker · P62 Supressões finais · P63 Melhor telefone · P64 A/B estratificado · P65 Rodízio de WhatsApp · P66 Janela de disparo · P67 Merge · P68 Contagem fechada · P69 Arquivos e links · P70 CSV · P71 Retorno · P72 Perfis · P73 Permissões · P74 Espaçamento · P75 Ícones · P76 Dev só em 127.0.0.1 |

## 9. Bugs e pendências técnicas conhecidas

| # | Item | Impacto | Estado |
|---|---|---|---|
| 1 | Proxy do Next cortava uploads em 10 MB (carteira e retorno) | Upload > 10 MB falhava | **Corrigido** na 1c (`e5dabd9`), reproduzido e verificado |
| 2 | Perfis prontos por plataforma | Critério "aceito sem edição" não verificado | Precisa do nome e do arquivo-modelo de cada plataforma |
| 3 | Pipeline do snapshot em memória (P61) | Bases de milhões de linhas | Extração por cursor dentro do pipeline |
| 4 | Lista de bloqueio do credor e "acordos depois do snapshot" (P62) | Supressão final incompleta | Sem fonte de dados ainda |
| 5 | Janela de disparo por UF (P66) | Só por credor | Pendente |
| 6 | Valores de status do retorno por plataforma (P71) | Lista fixa | Perfil de retorno |
| 7 | Rate limit em memória (P25) | Não vale entre instâncias | TODO(escala): Redis |
| 8 | Modo BullMQ não testado com Redis real | Produção usa esse caminho | Testar no deploy de teste |
| 9 | Arquivos em disco local (cifrados pela aplicação) | Sem objeto cifrado (S3/KMS), sem cópia | TODO(infra) |
| 10 | E-mail transacional em `.txt` (P29); chave em variável (sem KMS) | — | TODO(confirmar-doc-oficial) |
| 11 | SQL Server: DNS rebinding residual (P34) | Segurança | TODO(seguranca) |
| 12 | `feat/deploy` não executada; basic auth não testado com o Caddy | Sem ambiente compartilhado | Executar os scripts |
| 13 | `feat/fase-1b` igual à main | Organização | Pode ser apagada |

## 10. Próximos passos sugeridos

1. Revisar e mergear `feat/fase-1c` em `main` (fecha a Fase 1).
2. Executar a `feat/deploy` no servidor (01 → 10), com Redis, e repetir o fluxo de ponta a ponta lá (cobre os itens 8 e 12).
3. Pedir à operação o nome e um arquivo-modelo de cada plataforma de disparo e cadastrar os perfis prontos (item 2).
4. Playwright para os fluxos críticos (login, ação → snapshot → exportação → retorno), após autorização para instalar.
5. Fase 2: e-mail e painel de resultados (o retorno já liga cada evento ao Cod_Modelo e à variação).
