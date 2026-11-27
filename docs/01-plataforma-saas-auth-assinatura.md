# 01 — Plataforma SaaS: Autenticação, Usuários, Convites e Assinatura

## 1. Objetivo

Ser a "porta de entrada" do produto: cadastro oficial da empresa, login seguro, gestão de usuários e um plano pago que libera o uso da plataforma e controla os limites de consumo.

## 2. Escopo funcional

### 2.1 Cadastro (onboarding da empresa)
- Dados da empresa: razão social, **CNPJ (com validação de dígito)**, nome fantasia, responsável e e-mail corporativo.
- Criação do **tenant** e do usuário Owner.
- Confirmação de e-mail obrigatória antes do primeiro login.
- Aceite de Termos de Uso, Política de Privacidade e DPA (contrato de operador LGPD), com versão e data registradas.

### 2.2 Autenticação
- Login com e-mail e senha. Hash **Argon2id** (ou bcrypt com custo ≥ 12).
- **MFA (TOTP)** obrigatório para Owner e Admin, opcional para os demais.
- Recuperação de senha por token de uso único com expiração de 30 min.
- Alteração de senha logado, exigindo a senha atual.
- Política de senha: mínimo de 10 caracteres e checagem contra senhas vazadas (lista k-anonymity).
- Bloqueio progressivo após tentativas falhas e rate limit por IP e por conta.
- Sessão: access token curto + refresh token rotativo em cookie `HttpOnly; Secure; SameSite`.
- Futuro: SSO (Google Workspace / Microsoft Entra ID) para planos Enterprise.

### 2.3 Usuários e papéis (RBAC)

| Papel | Faturamento | Usuários | Conexões BD | Marcas | Criar ação | Aprovar | Exportar | Ver |
|---|---|---|---|---|---|---|---|---|
| Owner | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Admin | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Analista | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ | ✅* | ✅ |
| Aprovador | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ | ✅ |
| Visualizador | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |

\* O Analista só exporta ações já aprovadas.

### 2.4 Convite interno × Indicação (referral)
- **Convite interno:** Admin convida pelo e-mail, o convite expira em 72 h e o usuário entra no mesmo tenant. **Consome um assento do plano.**
- **Indicação:** um assinante gera um link/código de indicação. Quando uma nova empresa assina por esse link, as duas ganham um benefício (ex.: 1 mês de desconto). Regras antifraude: CNPJ diferente, domínio de e-mail diferente e benefício liberado só após o primeiro pagamento confirmado.

### 2.5 Planos e assinatura

Proposta inicial (valores a definir):

| Recurso | Starter | Pro | Enterprise |
|---|---|---|---|
| Usuários | 3 | 10 | Ilimitado/negociado |
| Ações por mês | 30 | 200 | Negociado |
| Leads processados por mês | 100 mil | 1 milhão | Negociado |
| Gerações de IA (fraseologia) | 300 | 3.000 | Negociado |
| Brand Kits (credores) | 2 | 10 | Ilimitado |
| Conexões de BD | 1 | 3 | Ilimitado |
| Agente on-premise | ❌ | ✅ | ✅ |
| SSO | ❌ | ❌ | ✅ |

- Cobrança recorrente mensal ou anual por **cartão, Pix ou boleto**.
- Gateways a avaliar: Asaas, Pagar.me, Stripe, Iugu. Compare as taxas, o suporte a Pix recorrente e a emissão de NFS-e.
- **O sistema nunca armazena dados de cartão.** A tokenização fica no gateway.
- Webhooks do gateway atualizam o status: `trial → active → past_due → suspended → canceled`.
- **Inadimplência:** carência de 7 dias com aviso. Depois disso, modo somente-leitura (pode ver e exportar o histórico, não pode criar ações novas).
- **Medição de uso (metering):** cada ação, lead processado e geração de IA vira um evento contabilizado. Ao atingir 80% e 100% da franquia o usuário é avisado e pode comprar um pacote extra.

## 3. Telas

1. Landing pública + página de planos
2. Cadastro da empresa (wizard em 3 passos)
3. Login / MFA / Recuperar senha
4. Minha conta (perfil, senha, MFA)
5. Usuários e convites
6. Assinatura (plano atual, uso da franquia, faturas, forma de pagamento)
7. Programa de indicação (link, indicados, benefícios)

Estados obrigatórios de cada tela: carregando, vazio, erro, sucesso e sem permissão.

## 4. Modelo de dados (resumo)

```
tenants(id, cnpj, razao_social, status, plan_id, created_at)
users(id, tenant_id, email, password_hash, mfa_secret_enc, role, status, last_login_at)
invitations(id, tenant_id, email, role, token_hash, expires_at, accepted_at)
plans(id, code, limits_json, price_monthly, price_yearly)
subscriptions(id, tenant_id, plan_id, gateway_ref, status, current_period_end)
usage_events(id, tenant_id, metric, quantity, ref_id, created_at)
referrals(id, referrer_tenant_id, code, referred_tenant_id, status, reward_applied_at)
audit_logs(id, tenant_id, user_id, action, entity, entity_id, ip, created_at)
legal_acceptances(id, user_id, document, version, accepted_at, ip)
```

## 5. Critérios de aceite
- [ ] Nenhuma consulta retorna dados de outro tenant (testado com testes automatizados de isolamento).
- [ ] Recuperação de senha não revela se o e-mail existe.
- [ ] Ultrapassar a franquia bloqueia a criação de ação com uma mensagem clara e opção de upgrade.
- [ ] Webhook do gateway idempotente: o mesmo evento processado duas vezes não duplica efeito.
- [ ] Todo login, alteração de senha, convite e mudança de plano gera audit log.

## 6. Prompt de construção

```
Atue como engenheiro de software sênior. Construa o módulo "Plataforma SaaS" de um CRM multi-tenant
para operações de cobrança, conforme a especificação abaixo [cole este .md].

Requisitos técnicos:
- Backend: [NestJS + TypeScript | FastAPI] com PostgreSQL; isolamento por tenant_id + Row Level Security.
- Frontend: Next.js (App Router) + TypeScript + Tailwind; componentes acessíveis (WCAG 2.1 AA).
- Auth: Argon2id, MFA TOTP, refresh token rotativo em cookie HttpOnly, rate limit.
- Billing: camada de abstração "PaymentProvider" com uma implementação inicial para [gateway escolhido];
  webhooks idempotentes; status de assinatura como máquina de estados.
- Metering: tabela usage_events e serviço de verificação de franquia reutilizável pelos outros módulos.

Entregue: estrutura de pastas, migrations, endpoints REST documentados (OpenAPI), telas listadas,
testes unitários e de isolamento de tenant, e instruções de execução local com Docker Compose.
Não invente APIs do gateway: use apenas a documentação oficial e sinalize o que precisa ser confirmado.
```
