# Etapa 1 · Ação em um caminho só e tipo de ação (03/12/2026)

Branch `feat/fase-1c`, sem merge e sem push. `pnpm lint`, `pnpm typecheck`, `pnpm build` e `pnpm test` passam.

**Atenção:** o doc 13 não tem a seção 7.1. O tipo de ação foi feito pelo texto do pedido (P95).

## Critérios
"Teste" = coberto por teste automático. "Tela não vista" = compila e passa no lint, mas ninguém abriu no navegador.

| # | Item | Situação |
|---|------|----------|
| 1 | Ciclo rascunho → … → concluída, transições na API, auditoria, "Marcar como disparada" | Feito, teste |
| 2 | Lista com Etapa, próximo passo, filtro por etapa e credor | Feito, tela não vista |
| 3 | Assistente só cria/edita; "Credor pronto?"; link no passo 3; "Salvar" leva à ação | Feito; regras com teste, tela não vista |
| 4 | Página da ação em linha do tempo; Editar reabre o assistente | Feito; estados com teste, tela não vista |
| 5 | Retorno só em Operação › Retornos; sem "Clique" sem dado | Feito, tela não vista |
| 6 | "Gerada com regras antigas" com download bloqueado | Feito, teste |
| 7 | Linguagem e erros específicos; sem "fichas M2 (Q2)" | Feito nas telas revisadas; sem varredura visual |
| 8 | Vencimentos (várias etapas) / Ativo (faixas + objetivo) | Feito, teste na API; tela não vista |
| 9 | Sem segmento no texto; "Gerar agora" em painel lateral | Feito, tela não vista |
| 10 | Migração sem perder histórico | Aplicada no banco de desenvolvimento |
| 11 | Código com prefixo da carteira (S-ATR-01) | Feito, teste |
| 12 | Arquivar o kit "gltkghth" | Já estava arquivado (auditoria: 03/12, 05:25 UTC); nada mudou |
| 13 | Worker reinicia sozinho; aviso de processamento parado | Feito, teste; **reinicie o `pnpm dev`** para o supervisor valer |

## Defeito achado e corrigido
A importação do retorno ainda podia passar de 5 minutos (a correção da Etapa 0 não bastava: o teste de plano
falhava de forma intermitente e um teste de ponta a ponta estourou o tempo). O retrato agora é lido numa
passada só, sem JOIN com as linhas exportadas. Depois disso, seis rodadas seguidas da API passaram.

## Banco de desenvolvimento
- Backup antes da migration: `.data/backups/antes-0009-2026-12-03.dump` (fora do git; contém dados do banco local).
- `0009_etapa1_ciclo_tipo.sql` aplicada: 2 ações em "retorno importado", 1 em "arquivo gerado"; 5 textos de
  Vencimentos e 4 de Ativo; 1 arquivo marcado como regras antigas.

## Como testar
1. Parar e subir de novo o `pnpm dev`.
2. Nova ação: escolher credor (ver o quadro), tipo Vencimentos com duas etapas, "Gerar agora", aprovar com
   outro usuário, salvar.
3. Na ação: retrato → conferir → gerar arquivo → marcar como disparada → importar retorno → concluir.
4. Encerrar o processo do worker (`scripts/dev.mjs` em `apps/worker`): ele volta sozinho. Parar o `pnpm dev`
   do worker e pedir um retrato: em 30 s aparece "Processamento parado".

## Pendente
- Conferir as telas no navegador (não havia navegador disponível nesta sessão).
- Premissas P95 a P102 em `docs/DECISOES-PENDENTES.md`.
- No assistente, o texto gerado só pode ser escolhido depois de aprovado; sair antes de salvar perde o preenchimento.
- Ação antiga de Vencimentos sem etapa nos textos: ao editar, é preciso escolher os textos de novo.
