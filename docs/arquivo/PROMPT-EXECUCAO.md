# Prompt de execução para o Claude Code

## Como usar
1. Descompacte o pacote e entre na pasta: `cd crm-acoes`
2. Inicie o git: `git init && git add . && git commit -m "docs: especificacao inicial do CRM de Acoes"`
3. Abra o Claude Code na pasta: `claude`
4. Cole o **Prompt 1 (kickoff)**. Quando ele terminar e você aprovar, cole o prompt da fase seguinte.

Dica: comece cada fase em modo de planejamento (Shift+Tab até "plan mode"). Aprove o plano antes de ele escrever código.

---

## Prompt 1 · Kickoff + Fase 0 (Fundações)

```
Você é o engenheiro de software sênior e arquiteto responsável pelo CRM de Ações.

1. Leia o CLAUDE.md e todos os arquivos de docs/ na ordem de precedência indicada.
   Leia docs/11-design-tokens.json. Consulte referencias/ apenas para entender o kit visual existente.
2. Antes de codar, me entregue um resumo de no máximo 15 linhas:
   - o que entendeu do produto;
   - conflitos ou lacunas encontrados entre os docs;
   - premissas que vai adotar para as pendências Q1–Q5 (registre-as em docs/DECISOES-PENDENTES.md).
3. Execute a FASE 0 do docs/09-roadmap-mvp.md, seguindo o prompt de construção do docs/08-arquitetura-tecnica.md:
   - monorepo pnpm + Turborepo com apps/web, apps/api, apps/worker e packages/ui, packages/sms-counter, packages/contracts;
   - docker-compose com PostgreSQL e Redis;
   - migration inicial (tenants, users, audit_logs) com Row Level Security habilitado e teste de isolamento;
   - packages/ui gerando CSS variables e preset Tailwind a partir de docs/11-design-tokens.json;
     reaproveite os componentes de referencias/kit-leal/css/identidade.css como base, aplicando DT-02
     (novo prefixo, neutros frios, Inter, sem tema de credor nos controles);
   - teste de contraste automatizado sobre os pares semânticos de texto (DT-05);
   - packages/sms-counter com TDD: GSM-7 vs UCS-2, caracteres de extensão, segmentação 160/153 e 70/67,
     transliteração PT-BR, cálculo no pior caso. Pelo menos 20 casos-limite;
   - CI (lint, testes, build) e README com execução local;
   - health-check ponta a ponta: web → api → banco.
4. Ao terminar, pare e me mostre: critérios atendidos, comandos para eu testar e próximos passos.
   Não comece a Fase 1 sem a minha aprovação.
```

---

## Prompt 2 · Fase 1a (Plataforma mínima + Dados)

```
Fase 0 aprovada. Execute a primeira parte da FASE 1 do roadmap:

A) Do docs/01: cadastro da empresa (CNPJ validado), login com Argon2id, recuperação de senha, RBAC com os 5 papéis,
   audit log. MFA e billing ficam para a Fase 3, mas deixe as interfaces prontas.
B) Do docs/02: conector de upload CSV/XLSX + conector PostgreSQL e SQL Server somente leitura; validador de SQL
   por parser; mapeamento para o modelo canônico de lead (inclua banco_origem, DF-08); pipeline de higienização
   com funil de contagens; segmentos versionados e snapshot.
Siga os prompts de construção e os critérios de aceite de cada doc. Use massa de dados fictícia.
Ao terminar, pare e apresente o checklist de aceite marcado.
```

## Prompt 3 · Fase 1b (Marcas + Fraseologia)

```
Execute a segunda parte da FASE 1:

A) Do docs/03 (com a seção 6.1): Brand Kit de Tenant e de Credor, pré-carregados com a coleção "credor" de
   docs/11-design-tokens.json (status "a confirmar"); autorização com vigência e bloqueio de exportação;
   regras verbais; ofertas e canais oficiais como entidades com validade (DF-03).
B) Do docs/04 (com a seção 8.1, que prevalece): motor de fraseologia SMS com LlmProvider abstrato
   (implementação fake + uma real atrás de variável de ambiente), saída JSON validada por schema, validador
   determinístico, tom por fase, código obrigatório por texto, fluxo de aprovação e biblioteca de textos aprovados.
   Tela: simulador de SMS em formato de celular com contador ao vivo.
Pare ao final e apresente o checklist.
```

## Prompt 4 · Fase 1c (Mailing + Retorno)

```
Execute a última parte da FASE 1, do docs/05 (com a seção 6.1):
perfis de exportação configuráveis, gerador de mailing em streaming no worker, dedupe, supressões, merge e
recontagem por linha (usando packages/sms-counter), A/B estratificado, rodízio de WhatsApps em partes iguais,
janela de disparo por credor, Cod_Modelo por linha, manifesto com SHA-256, relatório de exceções, URL
assinada com expiração, importação de retorno com opt-out automático e tela de qualidade do lote.
Teste com 100 mil linhas fictícias. Depois rode o fluxo completo de uma Ação SMS de ponta a ponta e me mostre o resultado.
```

## Prompt 5 · Fase 2 (E-mail + Resultados)

```
Execute a FASE 2: templates de e-mail (4 layouts, 600 px, Arial, CSS inline, texto puro, DF-05 e DT-04),
renderizador de PNG @2x para as peças de imagem (DF-09), fraseologia de e-mail (assunto ≤ 50 com nome,
pré-header) e o painel de resultados do docs/06 (com a seção 4.1): funil, série temporal, ranking por
Cod_Modelo e A/B com intervalo de confiança.
```

## Prompt 6 · Fase 3 (SaaS completo)

```
Execute a FASE 3: multi-tenant completo, convites, MFA TOTP, planos e metering, PaymentProvider com webhooks
idempotentes e máquina de estados da assinatura, inadimplência em modo somente leitura, programa de indicação.
Depois faça a revisão de segurança do docs/07 (STRIDE + OWASP Top 10) e corrija o que encontrar.
```

---

## Prompt de retomada (qualquer sessão nova)

```
Leia o CLAUDE.md, docs/09-roadmap-mvp.md e docs/DECISOES-PENDENTES.md. Rode os testes e me diga em que fase
estamos, o que está pronto, o que está quebrado e qual é o próximo passo. Não altere código antes de eu confirmar.
```
