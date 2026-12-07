# 14 · Produto SMS: escopo, decisões e etapas

> Aprovado por Matheus em 07/12/2026. **É a fonte do escopo e da ordem de trabalho.** Substitui as etapas da
> seção 6 do doc 13 (a navegação, o perfil do credor, a biblioteca e a cobertura do Kolmeya do doc 13 continuam
> valendo como especificação). Em conflito visual, o ROD (doc 10) continua prevalecendo.
> Diagnóstico completo que originou este plano: entregue no chat do projeto em 07/12/2026.

## 1. Escopo

- **Dentro:** gerar mensagens de cobrança por SMS e o arquivo pronto para o Kolmeya (com a ficha de disparo), e importar o retorno baixado à mão.
- **Fora agora:** integração por API (Kolmeya e SIC), e-mail, conexão direta com banco, agente on-premise, planos e cobrança.
- **Método:** evoluir, não reescrever do zero. Os pacotes de regras (contagem, arquivo, retorno, higienização, RLS) ficam; telas e modelo duplicado são refeitos.

## 1.1 O que sai ou fica congelado

| Item | Proposta |
|---|---|
| Tela "Formatos de arquivo" e o CRUD de perfis | **Apagar** da tela e da API; os 3 presets viram código (`tipo de envio → preset`) |
| Colunas `fase`/`objetivo` antigas e a conversão P99 | **Apagar** numa migration nova, depois de converter os dados de teste |
| Tela de Auditoria | **Apagar** do menu; vira "Histórico" dentro de ação, mensagem e credor (a gravação fica) |
| Modo BullMQ/Redis do worker | **Apagar** por enquanto; fica só a fila em PostgreSQL (`SKIP LOCKED`), que é a testada e aguenta o volume de SMS. Redis volta se um dia houver necessidade medida |
| Conexões diretas, `sql-guard`, SQL avançado | **Congelar**: o código fica no repositório, desligado e fora do menu, até a etapa do SIC |
| Logos, templates visuais, motor de e-mail | **Congelar** (e-mail é futuro). Cor do credor só na faixa de contexto |
| Agente on-premise (`docs/12-agente-on-premise.md`), planos, cobrança, indicação | **Fora do plano**; mover os docs para `docs/arquivo/` |
| Branch `feat/fase-1b` | Apagar no `origin` (precisa do seu OK) |
| Prompts antigos e resumos de estado | Mover para `docs/arquivo/`; deixar um único `docs/estado-atual.md` |

## 2. Plano

### 2.1 Decisão de fundo: evoluir, não reescrever do zero

Reescrever tudo jogaria fora ~830 testes de regras que estão certas (contagem, arquivo Kolmeya, retorno, RLS). O que está ruim é a **casca** (telas, navegação, modelo duplicado). Então:

| Camada | Decisão |
|---|---|
| `packages/sms-counter`, `mailing`, `leads`, `fraseologia`, `ui` (tokens) | **Reaproveitar como estão** |
| `packages/contracts` | Reaproveitar, tirando `fase` antiga e os tipos de perfil configurável |
| API: auth, banco, RLS, cifra, download, auditoria, retorno, jobs (só PostgreSQL) | **Reaproveitar** |
| API: `acoes.service` (1.189 linhas) e `marcas.service` (859 linhas) | **Reescrever por partes**: ação simplificada; credor dividido por aba (identidade, voz, ofertas, canais, horário, envio, produtos) |
| API: perfis de exportação, conexões, segmentos SQL, BullMQ | Apagar ou congelar (seção 1.5) |
| Web (`apps/web`) | **Reescrever as telas** sobre a nova barra lateral; reaproveitar componentes que servem (celular, campos, estados vazios, linha do tempo, ficha) |
| Banco | Migrations **novas e aditivas** (0010+), sem reescrever as antigas; remoção de colunas só depois de migrar os dados de teste |

### 2.2 Fluxo-alvo do operador (o produto inteiro em uma frase)

> Escolhe o credor → escolhe **Vencimentos** ou **Ativo** → sobe o arquivo do público → escolhe as mensagens aprovadas da biblioteca → escolhe o tipo de envio → confere → baixa o arquivo do Kolmeya e a ficha → depois sobe o retorno.

### 2.3 Modelo de dados simplificado (o essencial)

```
Credor (brand_kits)  ── abas: identidade · voz e regras · ofertas · canais · horário · envio · produtos
Mensagem (fraseologias) ── credor + tipo (vencimentos | ativo)
                         + etapa (antecipação | preventivo | atraso | último aviso)   ← só Vencimentos
                         + objetivo (desconto | quitação | parcelamento | reativação) ← só Ativo
                         + versão + situação (rascunho → em revisão → aprovado → pausado → arquivado)
                         + Cod_Modelo automático (S-ATR-04)
Público (snapshot de arquivo) ── upload CSV/XLSX + mapeamento + higienização
Ação ── credor + tipo + régua + público + mensagens (A/B por etapa/faixa) + tipo de envio
       → arquivo(s) Kolmeya + ficha → retorno
```

`tipo de envio` substitui `perfil de exportação`:

| Na tela | Preset interno | Liberado agora? |
|---|---|---|
| SMS simples | Leal 3 colunas, produto SMS short code | Sim |
| SMS com filtro de entrega (recomendado) | Leal 3 colunas, produto Score + faixa | Sim |
| SMS com link rastreado | Leal + campo "Link" na ficha | A confirmar com arquivo de exemplo (escondido) |
| SMS que leva ao WhatsApp | Leal + número e mensagem do WhatsApp na ficha | A confirmar (escondido) |
| SMS Plus | Leal, sem Score | Sim |

### 2.4 Etapas

Cada etapa termina com parada para você aprovar (regra do CLAUDE.md): o que foi feito, critérios marcados, como testar e pendências. **Toda etapa inclui abrir as telas num navegador** (Playwright, já instalado aqui) e anexar capturas, para acabar com o "tela não vista".

| Etapa | Nome | Entrega | Critério de pronto |
|---|---|---|---|
| **S0** | Base limpa | Branch de trabalho a partir da `main`; docs consolidados (`docs/14-produto-sms.md` vira a fonte, o resto vai para `docs/arquivo/`); corrigir o teste falso; desligar BullMQ, conexões e SQL avançado; teste de fumaça das telas no navegador | Suíte verde, inclusive como usuário não-root; menu sem itens congelados |
| **S1** | Barra lateral e lugar de cada coisa | Navegação do doc 13 §2 (Início, Ações, Resultados · Públicos, Bloqueios · Mensagens, Credores · Equipe, Minha conta, Ajuda), recolhível e em gaveta no celular, itens por papel, rotas antigas redirecionadas | Testes de permissão por papel e dos redirecionamentos; capturas desktop e celular |
| **S2** | Perfil do credor | Credores em abas (Visão geral com checklist "pronto para disparo", Identidade, Voz e regras, Ofertas, Canais oficiais, Horário, Envio, Produtos, Histórico). A aba Envio absorve centros de custo e opções do formulário do Kolmeya, **sem o nome da plataforma nos rótulos** | Checklist reflete o que barra o arquivo; API dividida por aba com teste de isolamento |
| **S3** | Biblioteca de mensagens | Matriz credor × (etapa de Vencimentos \| objetivo de Ativo) com células vazias "Criar"; ciclo com quem escreve ≠ quem aprova; prévia num celular no pior caso com contador e custo; verificação item a item visível; gerador guiado com 3 opções já verificadas usando voz, ofertas e canais do credor; Cod_Modelo automático | Nenhum dado de lead no prompt (teste); nenhuma mensagem aprovada passa de 160 GSM-7 no pior caso |
| **S4** | Nova ação em um caminho só | Assistente único: credor → Vencimentos/Ativo → público (upload) → mensagens aprovadas → tipo de envio → conferir e gerar arquivo + ficha. Rascunho salvo a cada passo. Página da ação = linha do tempo, sem ficha separada | Arquivo gerado por fluxo e2e com 100 mil linhas fictícias, recontado linha a linha; formatos travados em preset |
| **S5** | Resultados e Início | Importar retorno em Resultados; desempenho por credor, etapa e mensagem (entrega, respostas, SAIR, custo, A × B); Início com ações por etapa e próximos passos | Painel bate com o relatório importado (teste com arquivo fictício) |
| **S6** | Segurança antes de ir para produção | Diagnóstico S1–S13 do doc 13 e correções | Diagnóstico entregue e aprovado |

A identidade visual v2 (doc 13 §5) entra **dentro** de S1 a S5, tela a tela, em vez de ser uma etapa à parte: assim cada tela nova já nasce no padrão e não precisa ser refeita.

### 2.5 Pontos em aberto (não bloqueiam; premissas em `docs/DECISOES-PENDENTES.md`)

1. ~~Recomeçar na `main`~~ **Decidido (07/12):** branch nova a partir da `main`.
2. Público só por arquivo nesta versão: aplicado na S0 (P104), reversível pela variável `CONEXOES_DIRETAS`.
3. Fila só no PostgreSQL: aplicado na S0 (P103).
4. Autorização de marca no SMS: hoje o arquivo é barrado sem Brand Kit autorizado (P45). Proposta: virar alerta no checklist do credor. **Até a resposta, o bloqueio continua** (P105).
5. Arquivo de exemplo do Kolmeya para os produtos com link e com WhatsApp (libera esses dois tipos de envio).

## 3. Situação das etapas

| Etapa | Situação |
|---|---|
| S0 · Base limpa | Entregue em 07/12/2026, aguardando revisão (ver `docs/estado-atual.md`) |
| S1 a S6 | Não começadas |
