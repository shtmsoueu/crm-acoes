# 12 · Integração com o Kolmeya (plataforma oficial de disparo SMS)

> Varredura feita em 28/11/2026 na conta do operador (perfil de usuário comum do tenant da Leal), em modo somente leitura.
> Nada foi criado, enviado ou alterado no Kolmeya. Nenhum dado pessoal de devedor foi copiado para este documento.

## 1. Resumo executivo

| Pergunta | Resposta |
|---|---|
| O Kolmeya tem API? | **Sim.** REST, `https://kolmeya.com.br/api/v1/...`, autenticação Bearer, documentação OpenAPI em `kolmeya.com.br/docs/api` |
| Dá para disparar pela API? | Sim (`POST /v1/sms/store`, até 1.000 mensagens por requisição), **mas** a API pula recursos que a operação usa hoje na Web: filtro de Score, aprovação por um segundo usuário, remoção de duplicados e o relatório "Resumo dos jobs" |
| Dá para ler resultados pela API? | **Sim, inclusive de jobs criados pela Web**: status por job, respostas Web, acessos de link, resumo mensal e saldo |
| Pré-requisitos da API | Token do usuário (válido por tempo indeterminado; gerar outro invalida o anterior), **liberação de IP pelo suporte** e, para webhook, um endpoint HTTPS público |
| Recomendação | **Híbrido em 3 ondas**: (A) exportar o arquivo pronto no Layout Leal + ficha de disparo; (B) API somente leitura para trazer resultados por job; (C) disparo por API só depois de um piloto, com a aprovação feita no CRM |

## 2. Mapa da plataforma (o que existe na tela)

| Área | URL | Uso para o CRM |
|---|---|---|
| Dashboard | `/dashboard` | KPIs do dia: enviados, entregues, falhas, efetividade, histórico negativo, duplicados, WhatsApp válido/inválido, inválidos Anatel |
| Campanhas SMS | `/sms` | Lista de jobs com filtros por API, centro de custo e status (Aguardando aprovação, Em andamento, Finalizado, Pausado) |
| Novo envio | `/sms/create/{produto}` | Formulário de upload (detalhado na seção 3) |
| Detalhe do job | `/sms/{job}/estatisticas · lotes · mensagens · respostas · informacoes` | Estatísticas por WhatsApp e por faixa de Score, lotes, mensagens, respostas (com "resolvido") e ficha do job (quem aprovou, custo e opções usadas) |
| Downloads do job | `/sms/{job}/download/...` e `/generator/download/{2..6}` | Arquivo de entrada, rejeitados, enviados, entregues, não entregues, rejeitados no broker, expirados, respostas e completo |
| Relatórios de SMS | `/sms/reports` | Relatórios assíncronos: Disparos, Respostas, Acessos WhatsApp, Acessos Link, Inválidos, Disparos API e Respostas API |
| Resumo dos jobs | `/report/sms/quantity-jobs/{AAAA-MM}` | Uma linha por job com todo o funil (arquivo → inválidos → Anatel → histórico → duplicados → Não Perturbe SP → Score → blacklist → válidos → enviados → entregues → respostas → acessos) |
| Busca | `/report/sms/phones`, `/report/sms/cpfs` | Histórico por telefone e por CPF |
| Não Perturbe | `/blacklist-not-disturb` | Consulta de telefone na lista de São Paulo |
| Financeiro | `/report/sms/tickets`, `/tickets/file`, `/balance` | Extrato por dia e centro de custo, com saldo pré-pago |
| Blacklist | `/tenants/{id}/blacklist` | Inclusão manual ou por arquivo `.csv`/`.txt` com cabeçalho `telefone;cpf` (nessa ordem; só o telefone é obrigatório), com bloqueio por telefone ou por telefone + CPF (P84, confirmada) |
| Centros de custo | `/tenants/{id}/segments` | 16 centros (seção 5) |
| Usuários | `/tenants/{id}/users` | Usuários do tenant |
| Perfil | `/password/change` | Senha, 2FA (hoje **desativado** nesta conta) e sessões |
| Documentação da API | `/docs/api` | OpenAPI e artigos de autenticação e webhooks |

## 3. Formulário "Novo envio" (Web)

### 3.1 Produtos

| Produto | Rota | Campos a mais |
|---|---|---|
| SMS (short code) | `sms-short-code` | — |
| SMS Encurtador de Link | `sms-short-code-link-shortener` | Link (a Kolmeya encurta e mede o acesso) |
| SMS Encurtador de WhatsApp | `sms-short-code-whatsapp-shortener` | Número do WhatsApp, mensagem do WhatsApp e "apenas telefones com WhatsApp?" |
| SMS PLUS | `sms-plus` | Sem Score, sem remoção de histórico e sem deduplicação |
| **SMS Score (short code)** | `sms-score-short-code` | **Faixa de Score** — produto mais usado pela operação |
| SMS Score + Encurtador de Link | `sms-score-short-code-link-shortener` | Score + Link |
| SMS Score + Encurtador de WhatsApp | `sms-score-short-code-whatsapp-shortener` | Score + WhatsApp |

### 3.2 Campos

| Campo | Valores | Observação |
|---|---|---|
| Arquivo | .csv ou .txt, até 200 MB | Aceita vários arquivos no mesmo envio (botão "+" ao lado do centro de custo) |
| Centro de custo | id da tabela da seção 5 | Lista **por usuário**: este usuário não vê ARC4-DESAFIANTES nem os PAN |
| Remover histórico negativo | liga/desliga (padrão: ligado) | Não envia para telefones com histórico ruim de entrega |
| Ignorar blacklist | liga/desliga (padrão: desligado) | **Risco**: o CRM nunca deve recomendar ligar |
| Remover Não Perturbe | liga/desliga (padrão: desligado) | Lista de São Paulo. Definir a regra por credor |
| Faixa de Score | 3 = Alta · 2 = Média e alta | Obrigatório nos produtos Score |
| Remover duplicados | Não remover · Telefones | |
| Layout | 7 = **Leal** · 2489 = TELEFONE, NOME, PRODUTO, CODIGO DE BARRAS | No Leal, a mensagem vem pronta no arquivo |
| Broker | 47 = Kolmeya | |
| Mensagem | contador "0 / 160 (sem contar as variáveis)" | Só aparece no layout 2489. Variáveis: TELEFONE, NOME, PRODUTO, COD_BARRAS e _PRIMEIRO_NOME |
| Lotes | Disparar tudo · 1.000 por minuto (padrão) · Dividir em lotes e agendar · Início e fim com intervalo | Agendamento **só entre 08:00 e 20:00** |
| Aprovação | status "Aguardando aprovação" | A ficha mostra "Aprovado por ..." |

## 4. Layout de arquivo que a operação usa (Layout 7 · Leal)

Conferido em cinco jobs reais, olhando só cabeçalho, contagem e tamanho (sem ler conteúdo pessoal):

| Item | Regra observada |
|---|---|
| Cabeçalho | `Telefone;Mensagem` **ou** `Telefone;Msg;CPF/CNPJ` (as duas versões são aceitas) |
| Separador | `;` |
| Quebra de linha | CRLF |
| Codificação | UTF-8 (um arquivo veio com BOM e também foi aceito) |
| Telefone | 13 dígitos: `55` + DDD + número (por exemplo, `5511999999999`) |
| Mensagem | Já mesclada, sem acentos, sem `;`, até 160 caracteres |
| CPF/CNPJ | Só dígitos (11 ou 14), na terceira coluna |
| Nome do arquivo | Vira o nome do job e aparece em relatórios e webhooks |

**Falhas encontradas nos arquivos de hoje** (é exatamente o que o CRM resolve):
- O job BTG de 27/11 tinha mensagens de **até 166 caracteres e com acentos**. No layout Leal o Kolmeya não valida o tamanho, então cada uma vira 2 SMS (ou 3 em UCS-2) e o custo e a entrega pioram sem ninguém perceber.
- Em vários jobs, o arquivo de entrada tinha muito mais linhas do que o total enviado (por exemplo, 58.606 linhas → 35.418 enviados). Duplicados, histórico negativo e Score são removidos lá, sem retorno para a origem.
- Os nomes de arquivo variam por operador ("[SMS] [27-11] CARREFOUR- ANTECIPAÇÃO", "ARC4_VENCIMENTOS_2711_TXT"), e isso impede casar o job com a ação.

**Padrão proposto para o CRM** (sempre com 3 colunas, para habilitar a busca por CPF e a blacklist por CPF):

```
Telefone;Msg;CPF/CNPJ
5511999999999;Serasa: Ola Maria, ...;12345678909
```

Nome do arquivo: `{CODACAO}_{CARTEIRA}_{FASE}_{CODMODELO}_{AAAAMMDD}_{SEQ}.txt`, por exemplo `A0142_SERASA_ATRASO_S-ATR-04_20261128_01.txt`.
O `CODACAO` no começo é a chave para casar o job do Kolmeya com a ação do CRM na volta (a API devolve `job_name`).

## 5. Centros de custo (tenant da Leal)

| id | Nome | Carteira no CRM | Visível para este usuário |
|---|---|---|---|
| 9157 | CARTÃO CARREFOUR | Carrefour | sim |
| 9158 | CARTÃO ATACADÃO | Atacadão | sim |
| 8143 | SERASA | Serasa | sim |
| 9318 | BTG PACTUAL | BTG | sim |
| 6252 | ARC4-G1 | ARC4 G1 | sim |
| 8726 | ARC4-G2 | ARC4 G2 | sim |
| 8680 | ARC4-CAIDOS | ARC4 caídos | sim |
| 3229 | ARC4-COINCIDENTES | ARC4 coincidentes | sim |
| 9679 | ARC4 - DESAFIANTES | ARC4 desafiantes | **não** |
| 6254 | TW CAPITAL | TW Capital | sim |
| 9 · 1306 · 7650 · 8731 | PAN CLEAN (cartão, empréstimo, reneg, limite) | Pan | **não** |
| 11 · 5 | RECOVERY OLD · CORPORATIVO | — | não (Corporativo é o padrão da API quando o centro não é informado) |

Custo observado: cerca de **R$ 0,047 por SMS válido enviado**, debitado de saldo pré-pago.

## 6. Retorno (resultados)

### 6.1 Relatório "Disparos" (arquivo baixado)
- Cabeçalho: `telefone;nome;cpf;mensagem;status;enviada_em;lote;job;centro_custo;operadora;api;broker;produto;codigo;produto;cod_barras` (**a coluna `produto` aparece duas vezes**)
- Codificação **Latin-1 (ANSI)**, quebra de linha LF, data `dd/mm/aaaa hh:mm`
- Status em texto minúsculo: `entregue`, `não entregue`, `rejeitado no broker`, `enviado`, `expirada` e `tentando enviar`
- Operadora: VIVO, CLARO, TIM e OUTRAS

### 6.2 Códigos de status (API e webhook)
| Código | Status | CRM |
|---|---|---|
| 1 | Tentando enviar | pendente |
| 2 | Enviado | enviado (sem confirmação) |
| 3 | Entregue | entregue |
| 4 | Não entregue | falha |
| 5 | Rejeitado no broker | falha |
| 6 | Expirada | falha |

Inválidos no webhook de campanhas: 7 inválido · 8 inválido Anatel · 9 duplicado · 10 Não Perturbe SP · 11 blacklist · 12 mensagem inválida · 13 rejeitado pela inteligência da Kolmeya.

## 7. API (`https://kolmeya.com.br/api`, todas as rotas são POST, Bearer)

| Grupo | Rota | Para que serve no CRM |
|---|---|---|
| Cadastros | `/v1/sms/apis`, `/v1/sms/segments`, `/v1/sms/segments/store`, `/v1/sms/layouts` | Sincronizar centros de custo e layouts (só leitura; não criar centro pelo CRM) |
| Saldo | `/v1/sms/balance` | Mostrar o saldo e bloquear a ação se o custo estimado passar do saldo |
| Envio | `/v1/sms/store` | 1 a 1.000 mensagens `{phone, message, reference}` + `tenant_segment_id` + `webhook_url`. Checa o Não Perturbe SP. **Sem Score, sem deduplicação e sem aprovação Web** |
| Envio token | `/v1/sms/store-token` | Só OTP, sem link: **não usar** em cobrança |
| Controle | `/v1/sms/jobs/{job}/pause` · `/play` | Pausar ou retomar um job (botão de emergência no CRM) |
| Status | `/v1/sms/status/request`, `/v1/sms/status/message` | Por requisição ou mensagem da API |
| Relatórios | `/v1/sms/reports/statuses/{jobId}` (paginado, até 5.000 por página) | **Resultado de um job Web** por mensagem (telefone, nome, CPF, status, data, lote, centro, produto) |
| | `/v1/sms/reports/statuses` (até 7 dias, até 30.000 por página) | Varredura por período |
| | `/v1/sms/reports/jobs` | Jobs dos últimos 7 dias, para casar pelo nome do arquivo |
| | `/v1/sms/reports/quantity-jobs` `{period: AAAA-MM}` | Funil completo por job |
| | `/v1/sms/reports/requests`, `/v1/sms/reports/invalid-records` | Requisições da API e inválidos por dia |
| Respostas | `/v1/sms/replys-web` `{period: horas ≤ 168}` | **Respostas dos jobs Web** → opt-out automático (SAIR) |
| | `/v1/sms/replys` | Respostas das requisições da API |
| Acessos | `/v1/sms/accesses` | Cliques no encurtador (com flag de robô) |
| Blacklist | `/v1/blacklist/store` · `/destroy` | Levar a supressão do CRM para o Kolmeya (telefone, com ou sem CPF) |
| Webhook | `/v1/sms/webhook` | Testar o endpoint antes de usar |

**Webhooks**: o de requisições traz status e respostas; o de campanhas traz inválidos (tipo 1), status (2), respostas (3), acessos (4), rejeição por homologação (5) e rejeição manual (6), todos com `job_id`, `job_name` e `custom_data`.

## 8. Arquitetura proposta no CRM

```
Ação (CRM) ──► Exportação "Kolmeya · Layout Leal" ──► arquivo .txt + ficha de disparo
                                                          │ (operador sobe na Web e outro usuário aprova)
                                                          ▼
                                                   Job Kolmeya (nome = CODACAO_...)
                                                          │
Onda B: worker "kolmeya-sync" (a cada 15 min) ◄───────────┘
   ├─ reports/jobs → casa job_name ↔ ação (CODACAO)
   ├─ reports/statuses/{jobId} → retorno_eventos (entregue/falha), por reference ou telefone+CPF
   ├─ replys-web (24 h) → opt-out → supressão no CRM + blacklist/store
   ├─ accesses → cliques por ação e variação (A/B)
   └─ balance → saldo no topo e bloqueio por falta de saldo
Onda C (opcional): disparo por /v1/sms/store, em lotes de 1.000, com reference = id da export_linha e webhook_url = https://app.{dominio}/v1/integracoes/kolmeya/webhook
```

### Componentes
1. **Conector `kolmeya`** (pacote `packages/conectores/kolmeya`): cliente HTTP tipado com base no OpenAPI, timeouts, retry com backoff só em 5xx e 429, e log sem o token.
2. **Credencial por tenant**: token cifrado com `CRM_CHAVE_CIFRA`, nunca devolvido para a tela (só os 4 últimos caracteres) e com botão "testar conexão" (chama `balance`).
3. **Mapa carteira ↔ centro de custo** (`kolmeya_segmentos`): sincronizado por `/v1/sms/segments` e vinculado ao Brand Kit. Exportar sem centro de custo vinculado = bloqueado (evita cair em "Corporativo").
4. **Perfil de exportação "Kolmeya · Layout Leal"** (semente): 3 colunas, `;`, CRLF, UTF-8 sem BOM, telefone com 55 e 13 dígitos, mensagem só ASCII GSM-7 de até 160 caracteres, CPF só com dígitos e nome de arquivo com o padrão da seção 4.
5. **Ficha de disparo** (gerada junto com o arquivo): produto, centro de custo (nome e id), faixa de Score, remover histórico = sim, ignorar blacklist = **não**, Não Perturbe conforme o credor, duplicados = telefones, layout = Leal, lote e horário (dentro de 08–20 h e da janela do credor), quantidade de linhas, custo estimado e o Cod_Modelo de cada variação.
6. **Importador de retorno manual** (enquanto não houver token): aceita o relatório "Disparos" (Latin-1, coluna `produto` duplicada, status em texto) e o "Completo" do job.
7. **Worker `kolmeya-sync`** (onda B) e **endpoint de webhook** (onda C): assinatura por segredo na URL e lista de IPs, idempotência por `id` da mensagem e auditoria.

## 9. Riscos e decisões

| # | Ponto | Decisão proposta |
|---|---|---|
| K1 | O token é **por usuário** e gerar outro derruba o anterior | Pedir à gestão um usuário técnico de integração ("crm-integracao") com o seu próprio token. Não usar o token pessoal do operador |
| K2 | A API exige **liberação de IP** | Pedir ao suporte do Kolmeya a liberação do IP da VPS (só depois do deploy) |
| K3 | Webhook exige HTTPS público | Depende do domínio e do Caddy (deploy). Até lá, só o worker com polling |
| K4 | A API não tem Score, deduplicação nem aprovação Web | O disparo pela API fica para a onda C. A deduplicação e os 4 olhos já existem no CRM; o Score é um custo a avaliar |
| K5 | Disparos via API não aparecem em "Campanhas" nem no "Resumo dos jobs" | Combinar com o MIS antes da onda C |
| K6 | Dados pessoais voltam pela API (nome, CPF e telefone) | Guardar só o hash e o telefone mascarado, como nas regras do CRM. Não mandar nada disso para o LLM |
| K7 | O Kolmeya não valida o tamanho no layout Leal | O CRM barra a mensagem acima de 160 caracteres ou com caractere fora do GSM-7 (já faz) |
| K8 | O toggle "Ignorar blacklist" existe | A ficha sempre diz "não". A auditoria compara com o `quantity-jobs` (`remover_*`) |
| K9 | 2FA desativado na conta | Ativar o 2FA no Kolmeya (recomendação de segurança) |
| K10 | O token aparece na página de documentação logada | Ninguém cola o token em chat, e-mail ou repositório. Ele fica só no `.env` da VPS |

## 10. Decisão em 28/11/2026

**Sem integração por enquanto** (a ligação direta ainda não foi aprovada). O CRM só **gera arquivos nos formatos exigidos pelo Kolmeya**, junto com a ficha de disparo, e importa o retorno baixado manualmente. O foco é SMS; e-mail vem depois. As ondas B e C ficam congeladas até haver aprovação.
O prompt em vigor é o "Correções 1c + Kolmeya (arquivo)" que foi entregue no chat. O prompt abaixo é **referência futura**.

## 10.1 Prompt de referência (congelado: só usar com aprovação da integração)

```
Leia docs/12-integracao-kolmeya.md. Implemente a ONDA A e a base da ONDA B em feat/kolmeya,
partindo de main atualizada. Plan mode primeiro. Não faça chamadas reais ao Kolmeya: use um mock
(msw ou nock) com base nos esquemas da seção 7.

ONDA A (sem rede):
1. Semente do perfil de exportação "Kolmeya · Layout Leal": cabeçalho Telefone;Msg;CPF/CNPJ, ';',
   CRLF, UTF-8 sem BOM, telefone 55+DDD+número (13 dígitos), mensagem GSM-7 até 160 sem ';',
   CPF/CNPJ só com dígitos. Testes com casos de borda (nome longo, R$ 99.999,99, acento, ';').
2. Nome do arquivo {CODACAO}_{CARTEIRA}_{FASE}_{CODMODELO}_{AAAAMMDD}_{SEQ}.txt (data em
   America/Sao_Paulo). CODACAO curto e único por tenant.
3. Tabela kolmeya_segmentos (tenant, carteira/brand_kit, segment_id, nome, visivel) com RLS. Tela
   em Configurações > Integrações > Kolmeya para vincular carteira ↔ centro de custo. Exportar uma
   ação Kolmeya sem vínculo = bloqueado.
4. Ficha de disparo (Markdown e PDF) gerada junto com o arquivo, com os campos da seção 8, item 5,
   e o custo estimado (preço por SMS configurável, padrão 0,047).
5. Importador de retorno: relatório "Disparos" do Kolmeya (Latin-1, LF, coluna produto duplicada,
   status em texto, data dd/mm/aaaa hh:mm). Casa por telefone+CPF dentro da ação. Mapeia os
   status pela tabela da seção 6.2. Mostra os status não reconhecidos.

ONDA B (base, desligada por padrão):
6. packages/conectores/kolmeya: cliente tipado (balance, segments, layouts, reports/jobs,
   reports/statuses/{jobId}, replys-web, accesses, blacklist/store), Bearer, timeout 20 s, retry
   com backoff em 429 e 5xx, sem logar token nem corpo com dados pessoais.
7. Credencial por tenant cifrada (CRM_CHAVE_CIFRA), tela com "testar conexão" (balance) e
   exibindo só os 4 últimos caracteres. Variável KOLMEYA_HABILITADO=0 por padrão.
8. Worker kolmeya-sync (BullMQ, a cada 15 min, só com KOLMEYA_HABILITADO=1): casa job_name ↔
   CODACAO, importa status por job (paginado), respostas Web das últimas 24 h (opt-out → supressão
   + blacklist/store com CPF) e acessos. Idempotente.
Não implemente o disparo por /v1/sms/store (onda C) nem o webhook público agora.

Ao final: testes, docs/estado-atual/AAAA-MM-DD-kolmeya/resumo-claude.md com o que mudou e
pendências (K1–K10).
```
