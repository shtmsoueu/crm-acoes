# 13 · Reestruturação do produto: navegação, identidade, mensagens e segurança

> Decisões de 03/12/2026. Substitui a organização de menus atual.
> Escopo do produto agora: **SMS**. Gerar mensagens de cobrança automaticamente e o arquivo pronto
> para a plataforma de disparo (hoje o Kolmeya), em todos os formatos e opções que ela aceita.
> Fora de escopo agora: integração por API (Kolmeya e SIC), e-mail.
> **07/12/2026:** as etapas da seção 6 foram substituídas pelo plano `docs/14-produto-sms.md` (S0–S6). O resto deste doc continua valendo como especificação.

## 1. Princípios

1. **Cada coisa no seu lugar.** Uma tela por assunto, um botão por ação, sem dois caminhos para o mesmo resultado.
2. **Para qualquer idade.** Linguagem do dia a dia e nenhum termo técnico na tela. O que é técnico fica em "Detalhes" ou some.
3. **Configurar uma vez, usar sempre.** O que é do credor fica no credor. O que é da equipe fica na equipe. O operador do dia a dia não vê configuração.
4. **Cara de produto pago.** Visual sóbrio, denso na medida, números em destaque, sem telas de formulário cru.
5. **Seguro por padrão.** O registro de tudo continua existindo no servidor, só deixa de ser uma tela do menu.

## 2. Nova navegação (barra lateral à esquerda)

```
┌──────────────────────┐
│  [logo] Produto      │
│                      │
│  OPERAÇÃO            │
│  ▸ Início            │  painel do dia: ações por etapa, próximos passos, avisos
│  ▸ Ações             │  lista por etapa + Nova ação
│  ▸ Resultados        │  importar retorno + desempenho por credor, fase e texto
│                      │
│  PÚBLICO             │
│  ▸ Públicos          │  segmentos (e, no futuro, a fonte SIC)
│  ▸ Bloqueios         │  quem pediu para sair, lista de não perturbe
│                      │
│  CONTEÚDO            │
│  ▸ Mensagens         │  biblioteca de textos
│  ▸ Credores          │  tudo de cada credor num lugar só
│                      │
│  ─────────────       │
│  ▸ Equipe            │  usuários, papéis e regra de aprovação
│  ▸ Minha conta       │  perfil, senha, verificação em 2 etapas, plano
│  ▸ Ajuda             │
└──────────────────────┘
```

- Recolhível (só ícones), com o item atual destacado e o nome da empresa no rodapé.
- No celular vira menu de gaveta.
- Itens por papel: o **operador** vê Operação, Público e Mensagens. **Credores** e **Equipe** só para gestor e dono.

### Para onde vai cada tela de hoje

| Hoje | Vai para | Observação |
|---|---|---|
| Ações | Operação › Ações | Fluxo "um caminho só" (prompt da etapa 1) |
| Retornos | Operação › Resultados | Junto com o desempenho |
| Segmentos | Público › Públicos | |
| Conexões | Público › Públicos › aba "Fontes de dados" | Só para gestor. Onde o SIC vai entrar |
| Supressões | Público › Bloqueios | |
| Textos | Conteúdo › Mensagens | Biblioteca nova (etapa 4) |
| Marcas | Conteúdo › Credores | Vira o "perfil do credor" |
| Kolmeya (centros de custo) | Credores › aba "Envio" | **Sem o nome da plataforma na configuração**: "Centro de custo", "Produto", "Faixa de entrega" |
| Formatos de arquivo | **Some da tela** | O formato é escolhido sozinho pela plataforma e pelo tipo de envio. Os perfis viram presets internos |
| Bancos de origem | Credores › aba "Produtos" | Os nomes de produto e banco que vão na mensagem |
| Empresa | Equipe (regra de aprovação) e Minha conta (dados e plano) | |
| Usuários | Equipe | |
| Auditoria | **Some do menu** | Continua gravando tudo. Aparece como "Histórico" dentro de cada ação, texto e credor. O dono exporta o registro completo em Minha conta › Segurança |

### Credores (perfil do credor), em abas

| Aba | Conteúdo |
|---|---|
| Visão geral | Situação "pronto para disparo" com o checklist (autorização, domínio, horário, envio, textos aprovados) |
| Identidade | Nome, prefixo, cores e logo (com autorização) |
| Voz e regras | Tom de voz, palavras proibidas, termos preferidos (o gerador e o validador usam) |
| Ofertas | Descontos e parcelamentos vigentes, com fonte e validade |
| Canais oficiais | Site, WhatsApp, telefone e links permitidos |
| Horário | Dias e horários de envio (limitado a 08h–20h) |
| Envio | Centro de custo, produto padrão, faixa de entrega, não perturbe, WhatsApp de redirecionamento |
| Produtos | Produtos e bancos de origem citados nas mensagens |
| Histórico | Quem mudou o quê |

## 3. Cobertura total do Kolmeya (sem integração, só arquivo e ficha)

O operador escolhe **o tipo de envio** com nomes simples, e o sistema decide o resto:

| Na tela | Produto no Kolmeya | O que o sistema gera |
|---|---|---|
| SMS simples | SMS (short code) | Arquivo Leal + ficha |
| SMS com filtro de entrega (recomendado) | SMS Score (short code) | Arquivo Leal + ficha com a faixa |
| SMS com link rastreado | SMS Encurtador de Link / Score + Link | Arquivo + o link para colar no campo "Link" + ficha |
| SMS que leva ao WhatsApp | SMS Encurtador de WhatsApp / Score + WhatsApp | Arquivo + número e mensagem do WhatsApp + ficha |
| SMS Plus | SMS PLUS | Arquivo + ficha (sem filtro de entrega) |

Regras:
- **Layout padrão:** Leal de 3 colunas (`Telefone;Msg;CPF/CNPJ`). O Leal de 2 colunas e o 2489 com variáveis ficam como alternativas internas, só se o credor exigir.
- **Ritmo:** as 4 opções do Kolmeya (tudo de uma vez, 1.000 por minuto, lotes agendados, início e fim com intervalo), sempre dentro do horário do credor e de 08h–20h.
- **Opções do formulário Kolmeya** (histórico negativo, blacklist, não perturbe, duplicados): definidas no credor e repetidas na ficha. "Ignorar blacklist" sempre "não".
- **Arquivo acima de 200 MB:** divide sozinho.
- O que depende de confirmação com arquivo de exemplo (o 2489 e os campos dos produtos com link ou WhatsApp) fica marcado "a confirmar" e escondido do operador até ser confirmado.

## 4. Biblioteca de mensagens (profissional)

Hoje: uma lista de textos com status. Proposta:

1. **Matriz credor × fase × objetivo.** Ver na hora onde falta texto (célula vazia com "Criar") e onde há texto aprovado.
2. **Ciclo claro:** Rascunho → Em revisão → Aprovado → Pausado → Arquivado, com quem e quando em cada passo. Quem escreve não aprova.
3. **Prévia num celular** com o pior caso (nome longo, valor máximo), o contador e quantos SMS vai custar.
4. **Verificação automática visível**, item a item: tamanho, acentos, link no domínio oficial, oferta dentro da vigente, palavra proibida, "SAIR" presente, coerência com a fase.
5. **Desempenho do texto** vindo dos retornos: entrega, respostas, pedidos para sair e custo, comparando as versões A e B. Selo "melhor desempenho" na fase.
6. **Gerador guiado:** escolhe credor, fase, objetivo e tom e recebe 3 opções já verificadas. Usa a voz, as ofertas e os canais do credor (é aqui que o perfil do credor vale de verdade, não só na cor).
7. **Modelos base** por fase, para começar um credor novo, e "Copiar para outro credor" com adaptação automática.
8. **Busca e filtros** (credor, fase, situação, desempenho), versões com comparação lado a lado e código do modelo automático (S-ATR-04).

## 5. Identidade visual (v2)

Base já decidida no ROD: Inter, neutros frios, Tinta `#16202B` como cor de ação, cores do credor só no contexto.

- **Barra lateral** escura (Tinta) com ícones de traço fino e destaque do item atual. Conteúdo em fundo claro.
- **Cabeçalho de página** com título, uma linha de explicação e o botão principal à direita. Faixa fina com a cor do credor quando a tela é de um credor.
- **Cartões de indicador** (números grandes) no Início, em Resultados e na ação.
- **Tabelas** densas, com etiqueta de etapa colorida pela semântica (OK, Atenção, Barrado) e ações na linha.
- **Estados vazios** com ilustração simples, uma frase e um botão.
- **Linha do tempo** da ação como componente próprio.
- **Microinterações:** carregamento em esqueleto, aviso de "salvo", confirmações só para o que não tem volta.
- Primeiro em **protótipo** (Design ou Figma) para aprovação, depois no código.

## 6. Etapas

| Etapa | Nome | Entrega | Depende de |
|---|---|---|---|
| 0 | Estabilizar | Worker funcionando, push da branch, testes verdes | — |
| 1 | Ação em um caminho só | Prompt "Reorganize a aba Ações" (já entregue no chat) | 0 |
| 2 | Navegação e lugar de cada coisa | Barra lateral, telas movidas, menus removidos, permissões por papel | 1 |
| 3 | Identidade visual v2 | Protótipo aprovado → design system → telas | 2 |
| 4 | Biblioteca de mensagens | Itens da seção 4 | 2 |
| 5 | Cobertura total do Kolmeya | Seção 3 (tipos de envio, opções e ficha por produto) | 2 |
| 6 | Início e Resultados | Painel do dia, desempenho por credor, fase e texto | 1, 4 |
| 7 | **Segurança (próximo passo após a 6)** | Diagnóstico + correções (seção 7) | — |
| 8 | Merge e deploy com domínio | Produção com HTTPS | 7 |
| 9 | Integração SIC (futuro) | Públicos vindos do cadastro de clientes, só leitura | 8 + aprovação |
| 10 | E-mail (futuro) | Templates e mensagens de e-mail | 6 |
| 11 | Produto comercial (futuro) | Planos, cobrança, cadastro de empresas, termos | 8 |

## 7. Segurança: falhas já identificadas (para a etapa 7)

| # | Falha | Gravidade | Correção |
|---|---|---|---|
| S1 | Senhas e credenciais coladas em chat (CRM local, SIC) | Alta | Trocar as senhas expostas. Regra: credencial só no `.env` da VPS |
| S2 | SSH da VPS aceita senha (a chave não foi aceita e caiu para senha) | Alta | Consertar a chave, `PasswordAuthentication no`, fail2ban |
| S3 | Sem HTTPS (acesso só por túnel) e `COOKIE_INSEGURO=1` | Alta em produção | Caddy com HTTPS, cookie `Secure`, `HttpOnly` e `SameSite` |
| S4 | Sem verificação em 2 etapas no CRM (e desligada no Kolmeya) | Média | 2FA por aplicativo, obrigatório para dono e gestor |
| S5 | Conferência de senha vazada desligada (`SENHA_VAZADA_HIBP=0`) | Média | Ligar em produção |
| S6 | Fila sem Redis (em memória): trabalho perdido se o processo cai | Média | Redis local na VPS |
| S7 | Commits que já ficaram só na VPS | Média | Push frequente e backup do banco agendado e testado |
| S8 | Login sem limite de tentativas confirmado | Média | Limite por IP e por usuário, bloqueio temporário |
| S9 | Cabeçalhos de segurança (CSP, HSTS, X-Frame-Options) não verificados | Média | Configurar no Caddy e no Next |
| S10 | Dependências sem auditoria | Média | `pnpm audit` e atualização no CI |
| S11 | LGPD: retenção, exclusão a pedido, base legal e registro de tratamento | Alta para vender | Política de retenção por tipo de dado, exportar e apagar titular, termo de uso e privacidade |
| S12 | Endpoints do SIC por ngrok com dados reais | Alta (futuro) | Usuário técnico só leitura, endereço fixo e liberação formal |
| S13 | Arquivos antigos gerados antes das regras novas ainda baixáveis | Baixa | Bloquear até gerar de novo (etapa 1) |

## 8. Prompts

### Etapa 0 · Estabilizar (VPS)
```
Confira por que o worker não processa a fila (a ação ficou em "Aguardando o worker").
Mostre como o worker sobe no pnpm dev, corrija se precisar e prove com um retrato de público
processado. Depois faça push da feat/fase-1c para o origin (sem merge).
```

### Etapa 2 · Navegação e lugar de cada coisa
```
Leia docs/13-reestruturacao-produto.md, seção 2. Implemente a nova navegação (feat/fase-1c, sem merge).
1. Barra lateral esquerda recolhível (desktop) e gaveta (celular), com os grupos e itens da seção 2,
   item atual destacado e itens filtrados por papel (operador não vê Credores nem Equipe).
2. Mova as telas conforme a tabela "Para onde vai cada tela", com redirecionamento das rotas antigas.
3. Credores: perfil em abas (Visão geral, Identidade, Voz e regras, Ofertas, Canais oficiais,
   Horário, Envio, Produtos, Histórico). A aba Envio absorve o cadastro de centros de custo, sem
   o nome da plataforma nos rótulos. A Visão geral mostra o checklist "pronto para disparo".
4. Formatos de arquivo saem da tela: presets internos escolhidos pelo tipo de envio.
5. Auditoria sai do menu: "Histórico" dentro de ação, texto e credor; exportação completa só para
   o dono em Minha conta › Segurança. A gravação no servidor não muda.
6. Empresa → Equipe (regra de aprovação) e Minha conta (dados, plano). Bancos de origem → Credores › Produtos.
Testes de permissão por papel e dos redirecionamentos. Resumo em docs/estado-atual/AAAA-MM-DD-navegacao/.
```

### Etapa 3 · Identidade visual v2
```
Leia docs/13-reestruturacao-produto.md, seção 5, e 11-design-tokens.json. Atualize o design system
(packages/ui) com barra lateral, cabeçalho de página, cartão de indicador, tabela densa, etiqueta de
etapa, estado vazio, linha do tempo e esqueleto de carregamento, mantendo o teste de contraste ≥4,5:1.
Aplique em Início, Ações (lista e detalhe), Mensagens e Credores. Sem dependência nova sem me perguntar.
```

### Etapa 4 · Biblioteca de mensagens
```
Leia docs/13-reestruturacao-produto.md, seção 4. Implemente a biblioteca de mensagens: matriz
credor × fase × objetivo, ciclo Rascunho → Em revisão → Aprovado → Pausado → Arquivado (quem escreve
não aprova), prévia em celular no pior caso com custo em SMS, verificação item a item visível,
desempenho por texto vindo dos retornos (entrega, respostas, saídas, custo, A vs B), gerador guiado
com 3 opções já verificadas usando voz, ofertas e canais do credor, modelos base por fase,
"copiar para outro credor", busca, filtros e comparação de versões. Nenhum dado de cliente vai para o LLM.
```

### Etapa 5 · Cobertura total do Kolmeya
```
Leia docs/13-reestruturacao-produto.md, seção 3, e docs/12-integracao-kolmeya.md, seção 3.
Na Nova ação, troque "formato" por "tipo de envio" (SMS simples, com filtro de entrega, com link
rastreado, que leva ao WhatsApp, SMS Plus). Para cada tipo, gere arquivo + ficha com os campos exatos
do formulário daquele produto (link, número e mensagem do WhatsApp, faixa, ritmo com as 4 opções).
O que estiver "a confirmar" fica escondido do operador. Sem rede, sem API.
```

### Etapa 7 · Segurança (diagnóstico)
```
Faça um diagnóstico de segurança do projeto e da VPS, sem alterar nada: use a tabela S1–S13 de
docs/13-reestruturacao-produto.md como ponto de partida e procure outras falhas (autenticação,
sessões, RLS, uploads, downloads, cabeçalhos, dependências, segredos no repositório, logs com dados
pessoais, LGPD). Entregue docs/seguranca/AAAA-MM-DD-diagnostico.md com gravidade, evidência e correção
proposta. Não rode comando que altere o sistema sem me perguntar.
```
