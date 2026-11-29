# Decisões pendentes

Premissas adotadas enquanto Q1–Q5 do ROD não são respondidas. O Claude Code mantém este arquivo atualizado.

## Pendências do ROD (Q1–Q5)

| # | Pergunta | Premissa provisória | Onde impacta | Status |
|---|---|---|---|---|
| Q1 | BTG: credor direto ou banco de origem? | Tratado como **banco de origem da ARC4**: Brand Kit BTG em status `pendente`, peças **sem logo** e sem nome de banco quando não mapeado (DC-03) | Brand Kits (Fase 1b) | aberta |
| Q2 | Autorização de marca dos credores | Nenhuma autorização registrada: todos os Brand Kits nascem `a confirmar`; peça sai **sem logo, com o nome do credor por escrito**; exportação com logo bloqueada | Brand Kits, exportação | aberta |
| Q3 | Sams Club no MVP | **Fora do MVP**. Se aparecer, entra como credor sem kit (só nome) | Brand Kits | aberta |
| Q4 | Nome e marca do produto | Nome provisório **"CRM de Ações"**, sem logo. Prefixo técnico do design system: **`crm-`** (classes `crm-*`, variáveis `--crm-*`, pacotes `@crm/*`). Trocar o prefixo quando houver nome definitivo é um *find/replace* | Shell, `packages/ui` | aberta |
| Q5 | Reaproveitamento do kit Leal | Só **componentes e regras** do `identidade.css` foram reaproveitados, **reescritos** em `packages/ui/src/componentes.css` (DT-02). Nada da marca Leal (ouro, logo, Roboto como fonte do shell, temas por contratante) entra no produto | `packages/ui` | aberta |

## Premissas técnicas da Fase 0

| # | Assunto | Premissa | Motivo |
|---|---|---|---|
| P1 | Stack do backend | **NestJS** (o 08 e o 01 citam FastAPI como alternativa; o CLAUDE.md fixa TypeScript de ponta a ponta) | CLAUDE.md prevalece |
| P2 | Auth na Fase 0 | O roadmap cita "auth básica" na Fase 0, mas o escopo pedido para a Fase 0 não inclui login e o Prompt 2 coloca Argon2id/RBAC na Fase 1a. **Login fica para a Fase 1a**; a Fase 0 entrega `users` com papel e RLS | Evitar implementar auth duas vezes |
| P3 | Tenant na Fase 0 | `tenant_id` + RLS (ENABLE + FORCE) **desde já**, mesmo com um tenant só. A aplicação usa o papel `crm_app` (sem superusuário, sem BYPASSRLS, não-dono) | Regra inegociável 1 |
| P4 | Criação de tenant | `crm_app` **não** tem INSERT em `tenants`. Onboarding (Fase 1a) usará função/rota privilegiada | Menor privilégio |
| P5 | Banco sem Docker | Para máquinas sem Docker, `embedded-postgres` (binários reais do PostgreSQL 18) em `pnpm db:local` e nos testes. **Caminho oficial continua sendo o docker-compose**; a CI usa container | Ambiente de dev atual não tem Docker |
| P6 | SMS: codificação × política | `analisarSms` mede a **codificação real** (GSM-7/UCS-2, 3GPP TS 23.038). `validarSmsDf01` aplica a **política DF-01** por cima: barra acento mesmo quando o GSM-7 aceita (`é`, `à`, `Ç`), barra `^ { } [ ] ~ \ |`, emoji e qualquer não-ASCII (inclui `€`) | Separar fato técnico de regra de negócio |
| P7 | `Ç` × `ç` | `Ç` maiúsculo é GSM-7 básico (posição 0x09); `ç` minúsculo força UCS-2. Fixado em teste | 3GPP TS 23.038 |
| P8 | Extensão GSM-7 | `€ [ ] { } \ ~ ^ \|` e form feed contam **2**; um par de escape nunca é partido entre segmentos (idem par substituto de emoji em UCS-2) | Doc 04 §3 |
| P9 | Pior caso | Nome: 12 letras (`Maximilianos`); valores: `R$ 99.999,99`; **maior nome de banco: 30 caracteres (`Banco Ficticio Cooperativo S/A`) até existir a tabela de mapeamento DF-08**; link: 39 caracteres; data: `31/12`; WhatsApp: `(11) 99999-9999`. Todos sobrescrevíveis por chamada | DF-01, doc 04 §8.1 |
| P10 | Marcador sem pior caso | Fica no texto e gera `MARCADOR SOBRANDO` (não é contado como caractere proibido) | Doc 04 §8.1 |
| P11 | Transliteração | Remove acentos/cedilha, troca aspas curvas, `…`→`...`, travessões→`-`, `º/ª`→`o/a`, espaço inquebrável→espaço. **Não remove emoji**: deixa para o validador barrar | Não esconder perda de conteúdo |
| P12 | Primeiro nome | Remove títulos (Sr., Sra., Dr., Dra., Prof., Dona, Seu), mantém só letras, capitaliza, corta em 12; vazio → `Cliente` | DF-01, doc 02 §4 |
| P13 | Contraste (DT-05) | A CI checa só pares **do shell** (texto/superfície, ação, fases, estados, canais, selos). Pares de credor ficam para o editor de Brand Kit (Serasa branco/`#E80070` = 4,50:1 exato) | Evitar falso positivo por arredondamento |
| P14 | **Achado nos tokens** | `estado.ok-texto` (`#1A7F4B`) sobre Cinza 20 (`#EFF2F5`) = **4,47:1** — reprova. Regra: texto de estado **nunca** sobre cabeçalho de tabela. Registrado em `PARES_PROIBIDOS` (o teste confirma que continua reprovando). Se quiser liberar, o token precisa escurecer (ex.: ajuste no ROD) | DT-05 |
| P15 | Selos de estado | Fundo = `color-mix` de 6% da cor do texto com branco (12% reprovava: OK 4,29:1, Barrado 4,36:1) | DT-05 |
| P16 | Hover da ação | Derivado em CSS (`color-mix` de `--crm-acao-fundo` 86% com branco); não há hex novo | DT-01 |
| P17 | Peso 500 do kit | Mapeado para 600 (`semibold`), porque os tokens só têm 300/400/600/700 | `11-design-tokens.json` |
| P18 | Inter Display | Mesma fonte variável da Inter (eixo `opsz`) com `font-optical-sizing: auto`; família registrada como `Inter` e `Inter Display` a partir do pacote OFL `@fontsource-variable/inter` | DV-03 |
| P19 | Tailwind | Tailwind **3.4** (suporta `presets`, pedido no escopo). O preset aponta para as variáveis CSS, então a fonte de verdade continua sendo o JSON de tokens | DT-01 |
| P20 | Modo escuro | Removido do CSS do shell (inclusive `prefers-color-scheme`) | DT-03 |

## Premissas técnicas da Fase 1a (identidade e dados)

| # | Assunto | Premissa | Motivo |
|---|---|---|---|
| P21 | E-mail do usuário | **Único na plataforma** (não só no tenant). O login é só e-mail + senha, sem escolher empresa | Login sem passo extra; evita ambiguidade de tenant. Um consultor em duas assessorias usa dois e-mails |
| P22 | Login antes do tenant | O login precisa achar o tenant antes de existir contexto de RLS. Em vez de `BYPASSRLS`, um papel **`crm_auth` (NOLOGIN)** é dono de 4 funções `SECURITY DEFINER` (`auth_localizar_login`, `auth_resolver_token`, `auth_resolver_sessao`, `onboarding_criar_empresa`). Elas têm `search_path` fixo e não são executáveis por PUBLIC. As políticas `TO crm_auth` liberam só o necessário; o resto segue com RLS. Teste: `crm_app` não consegue `SET ROLE crm_auth` | Regra 1 (RLS em tudo) sem papel que fura RLS |
| P23 | CNPJ alfanumérico | Aceito desde já (IN RFB 2.229/2024, vigente a partir de jul/2026): 12 posições `[0-9A-Z]` + 2 DVs numéricos; DV pelo valor ASCII − 48 | Cadastro não pode recusar CNPJ novo válido |
| P24 | Codificação do banco | Banco sempre **UTF-8**; `migrar` recusa outra codificação. O PostgreSQL embutido no Windows nascia WIN1252 | Nomes com acento e `→` nas migrations |
| P25 | Rate limit e bloqueio | Login: 30/15 min por IP; 5 falhas/15 min por e-mail, depois bloqueio **progressivo** de 1, 2, 4… até 60 min (também para e-mail inexistente, para não revelar conta). Cadastro: 10/h por IP. Recuperação: 10/15 min por IP e 3/h por e-mail. O limitador é **em memória** (`LimitadorMemoria`); com mais de uma instância da API ele precisa ir para o Redis (interface `Limitador` pronta) | Doc 01 §2.2; MVP com uma instância |
| P26 | Senhas vazadas | Lista local de senhas comuns sempre ativa. O **Pwned Passwords** (k-anonymity: só os 5 primeiros caracteres do SHA-1 saem) é **opt-in** (`SENHA_VAZADA_HIBP=1`) e falha aberta se a API estiver fora | Não depender de serviço externo para cadastrar |
| P27 | Sessão | Access token JWT de 15 min + refresh rotativo de 7 dias por família. Reusar um refresh já trocado **revoga a família inteira**. Cada requisição confere no banco se o usuário está ativo e a família viva (bloquear usuário derruba a sessão na hora). Cookies `HttpOnly; Secure; SameSite=Strict`; refresh com `Path=/api/v1/auth`. CSRF: cabeçalho `X-CRM-Requisicao: 1` em todo método não-GET | Doc 01 §2.2 |
| P28 | Links de e-mail | O token vai no **fragmento** (`#token=…`), que o navegador não manda em `Referer` nem em log de servidor. Validade: confirmação de e-mail 24 h, redefinição 30 min, **definir senha (usuário criado pelo Admin) 72 h**, igual ao convite do doc 01 §2.4 | Doc 01 §2.2 e §2.4 |
| P29 | Envio de e-mail | Sem provedor escolhido: `EnviadorEmailArquivo` grava `.txt` em `EMAIL_CAIXA_DIR`. Interface `EnviadorEmail` pronta para o provedor real `TODO(confirmar-doc-oficial)` | CLAUDE.md: não inventar API de terceiro |
| P30 | Convite × criação de usuário | Na Fase 1a, Owner/Admin **cria** o usuário (status `pendente`), que recebe o link de definir senha. Assento do plano, convite com aceite e indicação ficam na **Fase 3** junto com billing (`VerificadorFranquia` hoje é `FranquiaSemLimite`) | Billing fora do escopo pedido |
| P31 | Escalada de privilégio | Só Owner cria/promove/altera Owner; ninguém altera o próprio papel/status; o último Owner ativo não pode ser rebaixado/bloqueado | RBAC do doc 01 §2.3 |
| P32 | MFA | Colunas `mfa_ativo`/`mfa_segredo_cifrado` e interface `ProvedorMfa` prontas; login de usuário com MFA ativo responde 501 até a Fase 3 | Pedido do usuário: MFA na Fase 3 |
| P33 | Limites do plano | `LimitesStarter`: **120 s** de timeout por consulta e `LIMITE_LINHAS_PADRAO` (padrão 100 000) linhas. A extração para no limite e marca `truncado` (aparece na prévia) | Doc 02 §7; plano real vem do billing (Fase 3) |
| P34 | Conexão direta e SSRF | Host da conexão é resolvido e **bloqueado se for loopback, privado, link-local (inclui 169.254.169.254), CGNAT ou ULA**. Liberação só em dev (`CONEXOES_PERMITIR_REDE_PRIVADA=1`). PostgreSQL conecta no IP já verificado; **SQL Server** resolve de novo dentro do driver (risco residual de DNS rebinding, `TODO` no conector) | Modo A expõe a plataforma a hosts informados pelo cliente |
| P35 | Usuário do banco do cliente | "Testar conexão" recusa superusuário (PG) e `sysadmin`/`db_owner` (SQL Server). A transação de extração é `READ ONLY` (PG) ou sempre desfeita com `ROLLBACK` (SQL Server); `statement_timeout`/`lock_timeout` no PG | Doc 02 §2.1, defesa em profundidade além do parser |
| P36 | Upload de arquivo | Exige permissão `conexoes_bd` (é uma fonte de dados). Até 50 MB; CSV em UTF-8 ou Windows-1252 (detectado), delimitador `;`/`,`/tab/`|` (empate vai para `;`, padrão do Excel BR); XLSX pela 1ª planilha; `.xls` antigo recusado. Arquivo **cifrado em repouso** (AES-256-GCM, AAD = tenant) | Excel brasileiro; LGPD |
| P37 | Segmento visual × SQL | O modo **visual** aplica os filtros (credor, faixa de atraso, valor, celular, e-mail) **sobre o lead canônico** depois do mapeamento, não gera SQL. Para arquivo, é o único modo. Para banco, o SQL avançado define as colunas e os filtros visuais refinam | Mesma regra para arquivo e banco; sem gerador de SQL na 1a |
| P38 | Banco de origem (DF-08) | Mapeamento por tenant `código → nome + exibir_nome`. `GERAL` e `DESENROLA` nunca exibem nome (DC-03). Sem mapeamento, o código não vira nome. O pior caso de "maior nome de banco" do validador de SMS (P9) passa a vir de `maiorNomeBancoOrigem()` quando a Fase 1b ligar o validador à ação | DF-08, DC-03 |
| P39 | Snapshot | ~~Feito na API, de forma síncrona~~ **Fase 1c: roda no worker** (P60, P61); prévia e snapshot usam o mesmo pipeline. CPF/CNPJ do snapshot fica como **HMAC por tenant** (busca/dedupe) + **cifrado** (merge no worker de mailing); o JSON do lead não tem o documento. Snapshot e versões de segmento são imutáveis por trigger. `acao_id` nulo até a Ação existir (1b/1c). Para bases grandes, mover para o worker (BullMQ) | Doc 02 §5; regra 9 |
| P40 | IP do cliente | A API confia em `X-Forwarded-For` só de proxy em loopback (`TRUST_PROXY`, padrão `loopback`), que é o caso do web (Next) repassando `/api/v1`. Em produção atrás de load balancer, ajustar `TRUST_PROXY` | IP certo no rate limit e no aceite dos termos |
| P41 | SQL Server | Conector implementado e com testes unitários (classificação de erro, SSRF). **Integração real não verificada localmente** (sem Docker/SQL Server); roda com `TEST_MSSQL_URL` | Ambiente de dev |
| P42 | Agente on-premise (modo B) | Só **especificação** (`docs/12-agente-on-premise.md`); implementação na V1 | Doc 02 §3 e prompt item 7 |

## Premissas técnicas da Fase 1b (Brand Kits e fraseologia SMS)

| # | Assunto | Premissa | Motivo |
|---|---|---|---|
| P43 | Kits iniciais | Na primeira vez que o tenant abre Marcas (inclusive tenants anteriores à 1b), cria-se o kit de **Tenant** (nome da empresa, `confirmado`) e os 5 de credor da coleção `credor` dos tokens (Serasa, ARC4, BTG, Carrefour CSF, Cartão Atacadão), todos **sem autorização**. BTG nasce `pendente` (Q1), os demais `a confirmar` (Q2). Só roda se o tenant nunca teve kit: arquivar não traz de volta | Doc 03 §6.1 |
| P44 | Exclusão | Brand Kits são **arquivados**, nunca apagados; autorizações são **revogadas**; ofertas e canais são **encerrados**. O papel `crm_app` não tem DELETE nessas tabelas (exceto regras verbais, que são substituídas em bloco) | Trilha de auditoria e histórico de peças |
| P45 | Autorização e exportação | Situação: `autorizado`, `vencendo` (≤ 30 dias), `vencida`, `sem_autorizacao`. Sem autorização vigente: exportação **bloqueada** e logo **não servido** (403); a peça usa o nome por escrito. A regra fica em `liberacaoExportacao()` e em `GET /v1/marcas/:id/exportacao`; o exportador que a consome é da **Fase 1c** | Doc 03 §2 e §6, DC-03 |
| P46 | Logo | Só **PNG** (assinatura de arquivo conferida), até 1 MB, por variante (horizontal, vertical, negativo), versionado, **cifrado** no armazenamento do tenant. SVG recusado (pode carregar script) | DT-06, segurança |
| P47 | Ofertas | Validador compara texto com ofertas **vigentes** do kit: `%` e parcelas exigem "até" e não podem passar do publicado; valor mínimo exige "a partir de". Oferta vencida ou encerrada não conta | DF-03 |
| P48 | Provedor de IA | `LLM_PROVEDOR=fake` por padrão (modelos fixos, sem rede). `anthropic` usa o SDK oficial (`@anthropic-ai/sdk`), modelo `LLM_MODELO` (padrão `claude-opus-5-5`), saída estruturada por schema zod, `effort: medium` e **fallback de recusa no servidor** (`server-side-fallback-2026-07-01`) ligado. **Verificado só com cliente simulado e typecheck: nenhuma chamada real foi feita.** O gerador revalida tudo por código, recusa pedido que pareça ter CPF, e-mail ou telefone e descarta exemplos aprovados com esse padrão | Regra 3; ADR-06 |
| P49 | Aprovação | `rascunho → em_revisao → aprovada \| reprovada`. **Mais restrito que o doc 04 §8** (que admite aprovar texto reprovado pelo validador com justificativa): status do validador ≠ OK **nunca** aprova, porque `ACIMA DO LIMITE`, `CARACTERE INVÁLIDO` e `OFERTA INVÁLIDA` violam DF-01/DF-03. Alertas (sem opt-out, link fora da lista, palavra proibida…) só aprovam com **justificativa ≥ 10 caracteres**, registrada. Revalida no envio e na aprovação. Quem escreve pode ser quem aprova se tiver as duas permissões (fica na auditoria); "quatro olhos" obrigatório fica para decisão | Doc 04 §8 |
| P50 | Versões | Aprovada é imutável (trigger). Editar uma aprovada cria a **versão seguinte em rascunho, com o mesmo código**; a aprovada continua valendo até a nova ser aprovada. Código único por tenant (DF-02) | DF-02, rastreabilidade do mailing |
| P51 | Variáveis disponíveis | Com segmento: `primeiro_nome`, `cpf_final` e os campos mapeados (`valor_divida`, `valor_proposta`, `link_negociacao`→`{link}`, `banco_origem`), mais as da ação (`data_limite`, `data`, `whatsapp`, `link`). Sem segmento: lista padrão. Pior caso de `{banco_origem}` = maior nome exibível do mapeamento do tenant (P38) | Doc 04 §4 |
| P52 | Limites de uso | Cada chamada ao provedor grava `usage_events` (tokens). Limite de gerações por plano e de kits por plano ficam para o billing (**Fase 3**) | Doc 04 §9, Fase 3 |
| P53 | Ação | A ligação Fraseologia → Ação, o bloqueio real de exportação e templates de e-mail/PNG ficam para as fases seguintes (1c/2) | Roadmap |
| P54 | Custo estimado no card | O card mostra caracteres, codificação e segmentos; o **custo** depende do preço por SMS do plano e entra com o billing (Fase 3) | Doc 04 §7 |
| P55 | Reuso da biblioteca | `origem: 'biblioteca'` existe no contrato, mas ainda não há o fluxo "usar texto aprovado numa ação": ele nasce com a Ação (1c) | Doc 04 §7 |

## Premissas técnicas da Fase 1c (Ação, mailing e retorno)

| # | Assunto | Premissa | Motivo |
|---|---|---|---|
| P59 | Ação | Fase da régua **obrigatória** (as 5 do DC-04; Quebra fica só interna). Credor = Brand Kit do tipo credor. Só entra texto **aprovado**, da **mesma fase** e do **mesmo credor**, até 5 variações (A–E), uma versão por código. Trocar o segmento descarta o snapshot da ação | DC-04, doc 04 §8 |
| P60 | Jobs do worker | Estado, progresso e resultado ficam na tabela `jobs` (sob RLS). Transporte: **BullMQ** quando há `REDIS_URL`; sem Redis (só em desenvolvimento) o worker consulta a tabela a cada 1 s. Produção exige `REDIS_URL` na API **e** no worker. O worker descobre o tenant pela função `jobs_reservar` (`SECURITY DEFINER`, dono `crm_auth`, como P22): sem `BYPASSRLS`. Até 3 tentativas; sem sinal de vida por 10 min, o job volta à fila; depois disso, falha | ADR de filas; regra 1 |
| P61 | Snapshot no worker | O snapshot saiu da API (P39). O pipeline de higienização ainda lê o resultado inteiro em memória: 100 mil linhas ok; para milhões, a extração precisa virar cursor dentro do pipeline | Doc 02 §5 |
| P62 | Supressões finais | O mailing reaplica, na geração, a lista de supressão do tenant (telefone e documento) e descarta telefone inválido em 2 retornos. **Pendentes**: lista de bloqueio própria do credor e "acordos fechados depois do snapshot" (não há fonte desses dados ainda) | Doc 05 §3.3 |
| P63 | Melhor telefone | Sem ranking de CPC/hot na base, "melhor celular" = o 1º celular válido na ordem das colunas do mapeamento. "Todos os celulares" vai até o máximo da ação (1–5), com dedupe na ação | Doc 05 §3.1 |
| P64 | A/B estratificado | Aleatorização em blocos por estrato (faixa de atraso), com semente = ação + snapshot: a qualidade do lote e a exportação sorteiam igual. O sorteio é feito antes do merge, então uma exceção posterior (ex.: mensagem longa numa variação) pode desbalancear um pouco | Doc 05 §3.5 |
| P65 | Rodízio de WhatsApp | WhatsApps vigentes do kit, na ordem de cadastro; o rodízio só avança em linha aprovada (diferença máxima de 1). Texto com `{whatsapp}` e kit sem WhatsApp vigente bloqueia a ação | DF-06 |
| P66 | Janela de disparo | Por credor, no Brand Kit (DF-07), registrada no manifesto e disponível como coluna. A ARC4 nasce com o exemplo do ROD (seg–sex 8h–20h, sáb 8h–14h), "a confirmar". **Pendente**: regra por UF (doc 05 §3.6). A plataforma é quem respeita o horário: o CRM não agenda disparo | DF-07 |
| P67 | Merge | Valores transliterados (sem acento); o texto aprovado não muda. `{data}` = data limite da ação; `{link}` = link do lead, senão o da ação; `{banco_origem}` = nome exibível (DF-08); `{cpf_final}` = últimos 5 dígitos (decifrados só se o texto ou o perfil usar). Variável sem valor vira exceção, nunca texto com marcador | Doc 05 §3.4, DF-01 |
| P68 | Contagem fechada | Cada contato avaliado vira **uma linha ou uma exceção** (lead sem celular conta como 1 exceção). O manifesto grava `entradas = linhas + exceções` e a tela de qualidade mostra a conferência | Doc 05 §6 |
| P69 | Arquivos e links | Partes e relatório de exceções cifrados (AES-256-GCM, AAD = tenant) no armazenamento do tenant; disponíveis por `MAILING_DIAS_ARQUIVO` (padrão 7 dias) e removidos pela manutenção do worker. O manifesto (sem dado de lead) fica. URL assinada com HMAC (chave derivada da chave de cifra), validade máxima de 24 h, sem sessão, com tenant na URL; todo download é auditado | Doc 05 §4, LGPD |
| P70 | CSV | Linhas em CRLF, aspas só quando precisa, proteção contra injeção de fórmula (apóstrofo), exceto nas colunas de telefone. Destino só **download**; SFTP e API de plataforma ficam atrás de `DispatchPlatform` — `TODO(confirmar-doc-oficial)` | Doc 05 §2 |
| P71 | Retorno | Colunas de telefone, status e resposta detectadas pelo nome ou informadas na tela. Status pela lista fixa `VALORES_RETORNO_PADRAO`; opt-out pela resposta (SAIR, PARE, STOP, CANCELAR, "não quero mais"…), que vence qualquer status. O evento guarda o Cod_Modelo da última exportação da ação. O arquivo enviado é apagado ao fim. **Pendente**: valores de status por plataforma (perfil de retorno) | Doc 05 §5 |
| P72 | Perfis | Não há perfis prontos: o doc 05 §2 pede o nome e um arquivo-modelo de cada plataforma. Todo perfil exige telefone, mensagem e Cod_Modelo | Doc 05 §2, DF-02 |
| P73 | Permissões | Criar/editar ação, snapshot, qualidade e retorno: `criar_acao`. Exportar, gerar links e gerenciar perfis: `exportar` | Doc 01 §2.3 |
| P74 | Espaçamento | Os px fora da base 4 do `componentes.css` (2, 5, 6, 7, 10, 14, 22) viraram tokens 4/8/12/16/24 (chips, abas, alertas e células ficaram de 1 a 4 px diferentes). A escala de espaço do Tailwind foi **substituída** pela dos tokens: `p-5`, `gap-2.5` etc. deixam de existir. Testes no `@crm/ui` e no `@crm/web` barram regressão | DV-06 |
| P75 | Ícones | `lucide-react` 1.72.0 (exato, ISC), traço 1,75, 16/20/24 px, sempre ao lado de texto. Toda lista vazia usa `Vazio` (ícone + frase + ação). Sem imagem decorativa nas telas de trabalho (só o logo do credor, que é conteúdo) | Pedido da 1c |
| P76 | Dev | `pnpm dev` escuta só em 127.0.0.1 (web com `-H`, API com `HOST`); acesso de fora pelo túnel SSH | Pedido da 1c |

## Premissas das correções 1c + Kolmeya (só arquivo, sem integração)

Prompt em vigor: `docs/prompt-correcoes-1c-kolmeya.md`. Revogam: **P49** (quem cria não aprova, regra ligada por padrão), **P69** (sai a URL assinada sem sessão) e **P72** (passa a haver perfis prontos do Kolmeya).

| # | Assunto | Premissa | Motivo |
|---|---|---|---|
| P77 | Sem integração | Nenhuma chamada ao Kolmeya (API, token, webhook). O CRM gera o `.txt` + a ficha e importa o relatório baixado à mão. Só SMS | Regra do prompt |
| P78 | Layout 2489 | Perfil "Kolmeya · Layout 2489" (TELEFONE;NOME;PRODUTO;CODIGO DE BARRAS, mensagem na ficha com @NOME, @PRODUTO, @COD_BARRAS, @_PRIMEIRO_NOME) fica marcado **a confirmar com um arquivo de exemplo**. Pior caso: nome 36, produto 31, código de barras 47 dígitos | docs/12 §4; `TODO(confirmar-doc-oficial)` |
| P79 | Aspas e `;` | O Kolmeya não lê aspas: nos perfis `semAspas`, mensagem com `;` ou `"` vira exceção (`delimitador_na_mensagem`) em vez de ir entre aspas | docs/12 §3 |
| P80 | CPF completo | CPF/CNPJ completo só dentro do arquivo do Kolmeya (Leal 3 colunas) e do arquivo de blacklist, porque a plataforma exige. Nunca em tela, log, manifesto, ficha ou auditoria | Regra 9 |
| P81 | TW Capital | Entra nas sementes com prefixo TW, **sem cores** (não está em `docs/11`): nome por escrito até ter Brand Kit | Regra 6/7 |
| P82 | Prefixo do Cod_Modelo | **Confirmada (29/11/2026):** campo do Brand Kit, único por tenant, de **1 a 3 letras** (S, C, B, AR, AT, TW). Códigos novos: `S-ATR-01`; os antigos (`SMS-ATR-1`) continuam válidos | Item 21; confirmada |
| P83 | Centros de custo | Um ativo por carteira. As sementes têm id fictício (`9000xx`), nascem **inativas** e marcadas como fictícias: a exportação só libera com um centro ativo e **conferido** (id ou nome editado à mão) | Regra 10 |
| P84 | Blacklist | **Confirmada (29/11/2026):** arquivo com cabeçalho `telefone;cpf` (nessa ordem), CRLF. **Só o telefone é obrigatório** (linha sem telefone fica de fora; CPF pode ficar vazio). O Kolmeya aceita `.csv` e `.txt`; o CRM gera `.txt`. Só com o que veio no relatório do operador; cifrado, expira em `MAILING_DIAS_ARQUIVO` | docs/12 §2; confirmada |
| P85 | Perfis do sistema | Os 3 perfis do Kolmeya são criados na primeira listagem do tenant (como as sementes de marca), são só leitura e duplicáveis. **Todos os perfis criados antes da migration 0007 foram arquivados** (eram de teste) | Item 22 |
| P86 | Download | Link de uso único **por arquivo**, 15 min, preso ao usuário que pediu, com sessão. Usado, vencido ou de outro usuário = 403; arquivo já removido = 410. Só o hash do token fica no banco; cada download é auditado com usuário, IP e horário | Item 2 |
| P87 | Janela | Teto de 08:00–20:00 em qualquer faixa do credor. Sem janela (ou vazia depois do corte) a exportação bloqueia. O horário de início da ação precisa cair dentro da faixa do dia da semana da data do disparo | Item 4 |
| P88 | Domínio do link | Link só em domínio oficial do kit (ou subdomínio). Kit sem domínio cadastrado = nenhum link permitido. Conferido ao salvar a ação, na qualidade (por lead) e na exportação | Item 1 |
| P89 | Canais oficiais nas sementes | **Não preenchidos**: as fichas de marca em PDF não puderam ser lidas neste ambiente (sem `poppler-utils`/`pypdf`). Nada foi inventado; `CANAIS_SEMENTE` fica vazio com `TODO` | Item 10, regra 10 |
| P90 | Retorno | Ação achada pelo CODACAO (`A0001`) no nome do arquivo ou na coluna `job`; sem isso, 422 com a lista para escolher. Com CPF no relatório, casa telefone **e** CPF; CPF diferente não entra na ação. Status desconhecidos são listados (até 20 valores). Na planilha de respostas, o evento gravado é a resposta (não conta como "entregue" no painel) | Itens 5 e 28 |
| P91 | Painel | Status = o último por telefone (o mesmo relatório pode subir duas vezes). Linha fora do mailing não entra em enviados nem no custo. Custo real = enviados × `tenants.preco_sms` (padrão R$ 0,047) | Item 29 |
| P92 | Nome do arquivo | Perfil sem `{codmodelo}` no nome e com mais de uma variação: o Cod_Modelo entra junto do número da parte, para A e B não terem o mesmo nome | Item 24 |
