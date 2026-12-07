# Etapa 0 · Estabilizar (03/12/2026)

## Por que a ação ficou em "Aguardando o worker"
O worker tinha caído. O PostgreSQL encerrou uma conexão ociosa (`57P01 terminating connection due to
administrator command`), o `pg.Pool` de `apps/api/src/db/banco.ts` não tinha ouvinte de `error` e o
processo morreu. No `pnpm dev`, o `node --watch` não reinicia um processo que caiu: ele espera um
arquivo mudar. A API e a web continuaram no ar, então a tela aceitava pedidos que ninguém processava.

Correção: o `Banco` (usado pela API e pelo worker) registra o aviso, sem despejar o objeto da conexão,
e segue; o pool abre outra conexão. Teste: `apps/api/test/banco-conexao-caida.test.ts`.

## Como o worker sobe no `pnpm dev`
`pnpm dev` → `turbo run dev` → `@crm/worker#dev` (depois do build de `@crm/api`):
`tsc -p tsconfig.build.json && node --watch-path=./dist scripts/dev.mjs`, que carrega o `.env` da raiz.
Sem `REDIS_URL`, ele consulta a tabela `jobs` a cada segundo. Linha esperada no terminal:

    [worker] sem REDIS_URL: usando fila em memória ... Jobs da plataforma: consulta à tabela jobs a cada segundo.

## Prova
- O retrato que estava pendente desde 03:04 (ação "Teste fase 1c dezembro", dados de teste) foi concluído
  assim que o worker subiu: 301 linhas de entrada, 283 no retrato.
- Com a correção no ar, as conexões do banco de desenvolvimento foram encerradas de propósito: o worker e a
  API registraram `[banco] conexão ociosa encerrada (57P01)` e o worker continuou consultando a fila.

## Segundo defeito, achado ao rodar os testes
A importação do retorno passava de 5 minutos de forma intermitente (também sem a correção acima). Sob RLS,
a condição `sl.snapshot_id = (e.manifesto #>> '{snapshot,id}')::uuid` não entrava no índice; com
`snapshot_leads` ainda sem estatísticas, o plano varria o índice do tenant a cada linha exportada.
Correção em `apps/api/src/acoes/retorno.ts` (`SQL_EXPORTADOS`, CTE materializada).
Teste: `apps/api/test/retorno-plano.test.ts`.

## Fica em aberto
- Se o worker cair por outro motivo, o `pnpm dev` continua sem reiniciá-lo e a tela só diz
  "Aguardando o worker". Vale tratar: reinício automático e aviso de worker parado.
- Sem `REDIS_URL` o modo é só de desenvolvimento; produção exige Redis.
