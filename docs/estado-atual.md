# Estado atual

Atualizado em 07/12/2026, ao fim da **S0 · Base limpa** do plano `docs/14-produto-sms.md`.
Resumos anteriores (Fases 1b e 1c, correções Kolmeya, Etapas 0 e 1): `docs/arquivo/estado-atual/`.

## O que a S0 mudou

| # | Item | Resultado |
|---|---|---|
| 1 | Branch de trabalho a partir da `main` (a `feat/fase-1c` já estava mergeada pelo PR #1) | Feito |
| 2 | Teste "não vazar a senha" dava falso positivo com o banco embutido (senha = nome do papel) | Corrigido (P106) |
| 3 | Testes da API não rodavam como root | Corrigido: o banco embutido roda como o usuário `postgres` (P106) |
| 4 | Fila Redis/BullMQ (nunca testada) | Removida. Fila só na tabela `jobs` do PostgreSQL; sai o Redis do compose e o `REDIS_URL` (P103) |
| 5 | Conexão direta com banco e SQL avançado | Congelados: 403 `conexao_direta_desligada` na API e só o envio de arquivo na tela. Religar com `CONEXOES_DIRETAS=1` e `NEXT_PUBLIC_CONEXOES_DIRETAS=1` (P104) |
| 6 | Documentação | `docs/14-produto-sms.md` é a fonte do escopo; prompts executados, agente on-premise e resumos antigos em `docs/arquivo/` (P107) |
| 7 | Telas abertas no navegador | Feito pela primeira vez (ver abaixo) |

## Verificação (07/12/2026, banco embutido, só dados fictícios)

- `pnpm lint` 18/18 · `pnpm typecheck` 18/18 · `pnpm build` 10/10.
- `TEST_PG=embutido pnpm test --force`: **829 testes ok, 1 pulado (SQL Server real), 0 falhas** — api 264, leads 113, contracts 94, sql-guard 92, sms-counter 66, fraseologia 65, ui 58, mailing 39, web 33, worker 5.
- Com um `.env` na raiz, os testes da API usam o PostgreSQL do `.env` (precisa estar no ar). Para o embutido, use `TEST_PG=embutido`.
- `pnpm e2e:health`: web → API → banco com RLS ativo, ok.
- **Teste de fumaça no navegador** (Playwright, 1366×860 e 390×844): cadastro de uma empresa fictícia, confirmação do e-mail, login e as 17 telas do menu. Todas abriram com status 200, título certo e **nenhum erro de console, de página ou 5xx**.

## Achados nas telas (entram nas próximas etapas)

- O menu ocupa duas linhas no desktop e quase meia tela no celular antes do conteúdo: confirma a necessidade da barra lateral e da gaveta (S1).
- Conexões: o botão "Cadastrar fonte" do estado vazio repete o formulário logo abaixo; os campos "Nome da base" e "Arquivo" têm alturas diferentes (S1).
- O campo de arquivo usa o texto nativo do navegador ("Choose File" num navegador em inglês) (S1/S3).
- A nova ação ainda começa por "segmento"; o fluxo do doc 14 começa por credor → Vencimentos/Ativo → arquivo do público (S4).

## Pendências

- P105: autorização de marca no SMS (bloqueio × alerta) aguardando resposta. Até lá o bloqueio continua.
- Arquivo de exemplo do Kolmeya para os produtos com link e com WhatsApp.
- Branch `feat/fase-1b` (obsoleta) ainda no `origin`: apagar só com OK.
- Próxima etapa: **S1 · Barra lateral e lugar de cada coisa**.
