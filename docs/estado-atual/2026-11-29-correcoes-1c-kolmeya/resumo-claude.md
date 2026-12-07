# Correções 1c + Kolmeya (só arquivo): o que mudou

Data: 29/11/2026 · Branch `feat/fase-1c` (sem merge) · Prompt em vigor: `docs/prompt-correcoes-1c-kolmeya.md`

**Regra seguida:** nenhuma integração com o Kolmeya (sem API, token, webhook ou rede). O CRM gera o arquivo e a ficha de disparo, e importa o relatório baixado à mão. Só SMS.

## Itens 1 a 30

| # | Item | Situação | O que foi feito / motivo |
|---|---|---|---|
| 1 | Link só no domínio oficial | Corrigido | Conferido ao salvar a ação (400), na qualidade (exceção `link_fora_do_dominio` por lead) e na exportação (bloqueio). Kit sem domínio = nenhum link aceito |
| 2 | Download seguro | Corrigido | Link de uso único por arquivo, 15 min, só para quem pediu e com sessão. Usado, vencido ou de outro usuário = 403. Só o hash fica no banco. Auditoria `exportacao.baixada` com usuário, IP e horário. A URL pública assinada saiu |
| 3 | Quem cria/edita não aprova | Corrigido | `editado_por` na versão. 403 `aprovacao_outra_pessoa`. Regra por empresa (ligada por padrão) em Configurações › Empresa |
| 4 | Janela obrigatória, teto 08–20 | Corrigido | `janelaEfetiva` corta toda faixa para 08:00–20:00. Sem janela, exportação bloqueada. Horário de início validado contra a faixa do dia |
| 5 | Retorno do Kolmeya | Corrigido | Relatório "Disparos" detectado pelo cabeçalho (Latin-1, coluna `produto` repetida). Status em PT e EN. Status não reconhecidos aparecem com valor e contagem |
| 6 | Fuso America/Sao_Paulo | Corrigido | Data do nome do arquivo por `hojeBr()`. Telas já formatavam em São Paulo; a ficha e o assistente também |
| 7 | Formulário de perfil | Corrigido | Limpa depois de criar; um `ref` barra o segundo envio antes de o botão desabilitar |
| 8 | Sem pré-seleção | Corrigido | Ação: fase vazia (API recusa `''` com "Escolha a fase da régua."). Novo texto: credor, fase e objetivo vazios |
| 9 | Objetivo × fase | Corrigido | Alerta `OBJETIVO_FORA_DA_FASE` (não bloqueia) no validador e aviso na tela. O gerador fake segue o tom da fase |
| 10 | Canais oficiais nas sementes | Corrigido | Lidos com `pdftotext` das fichas em `referencias/brandbooks`: site, WhatsApp, SAC/0800 e telefone de Serasa, ARC4, BTG, Carrefour e Atacadão, com `fonte` = nome do arquivo. TW Capital fica sem canal (não tem ficha); nenhuma ficha traz app. Todos entram **a confirmar** (`conferido = false`, migration 0008): aparecem em Marcas com o selo, mas não vão para o rodízio de WhatsApp até alguém clicar em "Conferi no site oficial" (P89, P93, P94) |
| 11 | Seta duplicada nos botões | Corrigido | Saiu o "→" escrito nos textos; a seta fica só no CSS do botão primário. Classe `crm-btn--sem-seta` para Voltar/Cancelar |
| 12 | Menu em grupos | Corrigido | Operação · Público · Conteúdo · Configurações, em duas linhas, sem rolagem horizontal |
| 13 | Mapeamento automático | Corrigido | Por nome de coluna (sinônimos, sem acento/caixa) e pelo modelo salvo da fonte (`data_sources.modelo_mapeamento`, gravado a cada versão de segmento). Botão "Preencher de novo". Teste em `apps/web/lib/mapeamento.test.ts` |
| 14 | Códigos DF/DC/M2/Q fora da tela | Corrigido | Removidos dos textos visíveis (bancos de origem, marcas, qualidade, perfis, rótulos). Ficam só em comentários e na documentação OpenAPI |
| 15 | Estado vazio só como próximo passo | **Parcial** | Ajustado onde havia botão repetido ou estado sem próximo passo (lista de ações, arquivos gerados, retorno, retratos do segmento, ficha). Não revisei tela por tela no navegador |
| 16 | Campos de 40 px | Corrigido | `select` e campo de arquivo com `height: var(--crm-campo-altura)` (40 px), botão do arquivo estilizado com tokens |
| 17 | Auditoria legível | Corrigido | Rótulos em português por evento, filtros (evento ou grupo, pessoa, período em São Paulo) e paginação de 50. Detalhes como "chave: valor" |
| 18 | Tabela de textos sem rolagem | Corrigido | 4 colunas com `table-fixed`, texto quebrando na célula |
| 19 | Snapshot só pela ação | Corrigido | Rota `POST /v1/segmentos/:id/snapshots` removida (404); botão saiu da tela do segmento |
| 20 | Credor só com kits de credor | Corrigido | Tela filtra `tipo = credor`; a API recusa kit da assessoria (`kit_nao_credor`) |
| 21 | Cod_Modelo com prefixo | Corrigido | O prefixo é um campo do Brand Kit, único no tenant (S, C, AR, AT, B, TW nas sementes). Código sugerido: `S-ATR-01`. **1 a 3 letras**, conforme a decisão sobre a P82 (confirmada) |
| 22 | 3 perfis fixos do Kolmeya | Corrigido | Leal 3 colunas (padrão), Leal 2 colunas, Layout 2489 ("a confirmar com arquivo de exemplo"). Só leitura (409 ao editar ou arquivar), "Duplicar para editar". Perfis antigos arquivados |
| 23 | Nome do arquivo | Corrigido | `{CODACAO}_{CARTEIRA}_{FASE}_{CODMODELO}_{AAAAMMDD}_{SEQ}.txt`. CODACAO `A0001…` sequencial por tenant |
| 24 | Uma variação = um arquivo | Corrigido | Partes por linhas **e** por bytes (200 MB) dentro de cada variação; manifesto com variação e Cod_Modelo por arquivo |
| 25 | Centros de custo | Corrigido | CRUD `/v1/kolmeya/centros-custo` + tela Configurações › Kolmeya. Sementes fictícias inativas; exportação só com centro ativo e conferido |
| 26 | Ficha de disparo | Corrigido | Tela `/acoes/[id]/ficha` (passo a passo do "Novo envio", textos no pior caso, custo, checklist), `.md` para baixar e "Salvar em PDF" pela impressão do navegador |
| 27 | Assistente em 4 passos | Corrigido | O passo 4 ("Conferir e baixar") salva e faz tudo ali mesmo, em sequência e com progresso: retrato do público, conferência (resumo e exceções), arquivo e ficha de disparo (com os downloads). Se algo barrar, o motivo aparece em linguagem simples, com um botão que leva ao passo que resolve (Público, Mensagem ou Disparo) ou abre Marcas/Kolmeya em nova aba, além de "Tentar de novo". A API agora devolve `pendencias` com `onde` e `etapa` |
| 28 | Retorno manual | Corrigido | Tela Operação › Retornos e `POST /v1/retornos` sem ação: CODACAO no nome ou na coluna `job`, senão 422 com a lista de ações. Casa telefone + CPF. SAIR → supressão + arquivo de blacklist `telefone;cpf` (cifrado, com prazo, baixado por link de uso único) |
| 29 | Painel por variação | Corrigido | `GET /v1/acoes/:id/resultados` e seção "Resultados por texto": no arquivo, enviados, entregues, falhas, respostas, saídas, taxa de entrega e custo real. Barras na cor neutra de ação |
| 30 | Testes de ponta a ponta | Corrigido | `apps/api/test/kolmeya-arquivo.e2e.test.ts` (12 testes, dados fictícios) + isolamento de `kolmeya_centros_custo` e `download_tokens` |

## Como testar

```bash
pnpm install && pnpm db:migrate          # aplica a 0007 e a 0008
pnpm build && pnpm test --force
pnpm dev
```

Fluxo manual sugerido:

1. Em Configurações › Kolmeya, cadastre o centro de custo da carteira.
2. Em Marcas, abra um credor: os canais da ficha aparecem como "A confirmar". Clique em "Conferi no site oficial" num WhatsApp.
3. Em Ações › Nova ação, passe pelos 4 passos. No 4º, "Salvar e preparar arquivo" roda retrato, conferência, arquivo e ficha sem sair do assistente.
4. Para ver a trava, use um credor sem centro de custo: o passo 4 para em "Arquivo" e mostra o botão "Abrir Configurações › Kolmeya". Depois de ajustar, use "Tentar de novo".
5. Baixe o arquivo pela ficha: o segundo clique no mesmo link dá 403.
6. Em Operação › Retornos, suba um "Disparos" fictício e baixe o arquivo de blacklist.
7. Confira o painel "Resultados por texto".

## Resultado da verificação

Rodado de novo em 29/11/2026, depois da continuação (P82, P84, itens 10 e 27). O PostgreSQL dos testes é o embutido:

- `pnpm lint`: 18 de 18 tarefas ok.
- `pnpm typecheck`: 18 de 18 ok.
- `pnpm build`: 10 de 10 ok.
- `pnpm test`: na primeira rodada, 2 testes de retorno em `acoes-mailing.e2e.test.ts` estouraram o limite de 300 s com todos os pacotes rodando em paralelo. Isolados, passaram, e a suíte da API sozinha também. Depois, `pnpm test --force` deu **797 testes passando, 1 pulado, nenhuma falha**. A falha parece ser de carga, mas não investiguei a causa.

| Pacote | Testes |
|---|---|
| `@crm/api` | 246 (+1 pulado) |
| `@crm/leads` | 113 |
| `@crm/sql-guard` | 92 |
| `@crm/contracts` | 84 |
| `@crm/sms-counter` | 66 |
| `@crm/fraseologia` | 65 |
| `@crm/ui` | 58 (inclui o contraste ≥ 4,5:1) |
| `@crm/mailing` | 38 |
| `@crm/web` | 24 |
| `@crm/worker` | 11 |

## Pendências e avisos

- **Canais das sementes:** todos "a confirmar". Alguém precisa conferir cada um no site oficial do credor antes de usar. Os WhatsApps de Carrefour e Atacadão têm 8 dígitos, como estão na ficha (P93).
- **Blacklist (P84, confirmada):** cabeçalho `telefone;cpf`, só o telefone é obrigatório e o arquivo pode ser `.csv` ou `.txt`. O CRM gera `.txt` e deixa de fora as linhas sem telefone.
- **Layout 2489** continua a confirmar com um arquivo de exemplo do Kolmeya (P78).
- **Testes de retorno sob carga:** veja "Resultado da verificação".
- **As telas não foram abertas no navegador** nesta sessão nem na anterior, incluindo o passo 4 novo. O que está verificado: typecheck, lint, build e os testes automáticos (as regras do passo 4 em `apps/web/lib/preparo.test.ts`, as pendências e os canais nos e2e da API).
- Os arquivos da API que eu editei passaram pelo Prettier inteiros, então o diff deles traz reformatação junto com a mudança.
- Premissas novas: P77 a P94 em `docs/DECISOES-PENDENTES.md`. Elas revogam P49, P69 e P72. P82 e P84 estão confirmadas.

## Branch e histórico

Todo o trabalho está em **`feat/fase-1c`**, sem merge. Não existe branch `correcoes-1c-kolmeya`, nem local nem no `origin`. Os commits desta continuação vieram em cima dos anteriores. Nada foi enviado com push: `origin/feat/fase-1c` está atrás da branch local.
