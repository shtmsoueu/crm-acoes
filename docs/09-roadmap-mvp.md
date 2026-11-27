# 09 — Roadmap e Ordem de Construção

## 1. Princípio
Entregar valor real cedo: **o primeiro MVP deve substituir o processo manual da sua própria operação**, antes de virar produto para outras empresas. A operação real valida a fraseologia, o layout de mailing e a conversão.

## 2. Fases

### Fase 0 — Fundações (1–2 semanas)
- Scaffold (08), auth básica e um único tenant (01, parcial)
- Pacote `sms-counter` com testes (04)

### Fase 1 — MVP interno (4–6 semanas)
**Meta:** criar uma ação de SMS do início ao fim sem planilha manual.
- Upload de CSV + 1 conexão direta (PostgreSQL ou SQL Server) (02)
- Segmentos visuais + SQL avançado com validação (02)
- 1–2 Brand Kits com autorização registrada (03)
- Fraseologia SMS com IA + validador + aprovação (04)
- 1–2 perfis de exportação das plataformas que você já usa (05)
- Importação de retorno com opt-out automático (05)

### Fase 2 — E-mail e resultados (3–4 semanas)
- Templates de e-mail com 4 layouts (03)
- Fraseologia de e-mail: assunto, pré-header e slots (04)
- Painel de resultados + A/B (06)

### Fase 3 — Produto SaaS (4–6 semanas)
- Multi-tenant completo, RBAC, convites (01)
- Planos, gateway, metering, inadimplência (01)
- Programa de indicação (01)
- Hardening de segurança e LGPD (07)

### Fase 4 — Escala
- Agente on-premise (02)
- Importação assistida de referências de marca (03)
- Novos canais: WhatsApp, RCS, URA (06)
- SSO e banco dedicado (Enterprise)

## 3. Como usar os prompts destes .md
1. Abra uma sessão de desenvolvimento por módulo, na ordem das fases.
2. Cole o `00-visao-geral.md` + o `.md` do módulo + o `08-arquitetura-tecnica.md` como contexto.
3. Use o "Prompt de construção" do módulo.
4. Só avance de módulo quando os **critérios de aceite** estiverem marcados.
5. Toda decisão nova volta para o `00` (seção "Decisões em aberto") ou vira um ADR no `08`.

## 4. Métrica de sucesso do MVP
- Tempo para montar uma campanha de SMS: de **horas → < 15 minutos**.
- Zero mailings rejeitados na importação da plataforma.
- 100% das ações com fraseologia aprovada e rastreável.
