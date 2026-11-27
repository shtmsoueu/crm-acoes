# 08 — Arquitetura Técnica

## 1. Visão de componentes

```
┌──────────────────────── Frontend (Next.js + TS + Tailwind) ────────────────────────┐
│ Auth │ Ações │ Segmentos │ Marcas/Templates │ Fraseologia │ Exportação │ Resultados │
└───────────────────────────────────────┬─────────────────────────────────────────────┘
                                        │ REST/JSON (OpenAPI)
┌───────────────────────────── API (monólito modular) ────────────────────────────────┐
│ identity │ billing │ datasources │ segments │ brands │ templates │ phrasing │ actions │
│ exports  │ channels │ results │ audit │ metering                                      │
└──────┬──────────────┬──────────────────┬───────────────────┬────────────────────────┘
       │              │                  │                   │
  PostgreSQL     Redis + Fila       Object Storage       Provedor LLM
  (RLS)          (jobs async)       (S3: logos,          (somente
                                     mailings, PNG)       placeholders)
       │
  Agente on-premise ⇄ (conexão de saída, mTLS) ⇄ Banco do cliente (read-only)
```

## 2. Decisões arquiteturais (ADRs resumidos)

| # | Decisão | Alternativa | Motivo |
|---|---|---|---|
| ADR-01 | **Monólito modular** | Microsserviços | Time pequeno e domínio ainda em descoberta. Os módulos têm fronteiras claras e podem ser extraídos depois |
| ADR-02 | **PostgreSQL + RLS** para multi-tenant | Banco por tenant | Menor custo operacional; RLS dá defesa em profundidade. Banco dedicado fica como opção Enterprise |
| ADR-03 | **Fila de jobs** (BullMQ/Redis ou equivalente) | Processamento síncrono | Mailings de milhões de linhas e renderização de imagens não cabem numa requisição HTTP |
| ADR-04 | **Templates determinísticos + IA só para texto** | IA generativa de imagem | Fidelidade de marca e reprodutibilidade (módulo 03) |
| ADR-05 | **Agente on-premise** para BD | Exigir banco exposto | Aceitação da TI dos clientes e segurança (módulo 02) |
| ADR-06 | **Camada de abstração** para gateway de pagamento, LLM e plataforma de disparo | Acoplamento direto | Trocar fornecedor sem reescrever |

Stack sugerida (ajustável ao que você já domina): **TypeScript de ponta a ponta** com Next.js no front e NestJS no back. Se a equipe for mais forte em Python, FastAPI é uma alternativa equivalente para o backend, e o worker de dados pode ficar em Python mesmo assim.

## 3. Modelo de domínio central

```
Tenant 1─* User
Tenant 1─* DataSource 1─* Segment 1─* SegmentVersion
Tenant 1─* BrandKit 1─* Template(Layout aplicado)
Tenant 1─* Action
Action *─1 BrandKit
Action *─1 SegmentVersion
Action 1─* PhraseVariant (aprovadas, com aprovador)
Action 1─1 Snapshot
Action 1─* Export 1─1 Manifest
Action 1─* DeliveryEvent
Tenant 1─* OptOut
```

**Estados da Ação:**
```
rascunho → gerando → em_revisao → aprovada → exportando → exportada → em_execucao → concluida
                         ↘ reprovada → rascunho                        ↘ cancelada
```

## 4. Requisitos não funcionais
| Requisito | Meta inicial |
|---|---|
| Disponibilidade | 99,5% (MVP) |
| Geração de mailing | 1 milhão de linhas em < 5 min |
| Geração de fraseologia | < 15 s por lote de variações |
| Tempo de resposta da API (p95) | < 400 ms (exceto jobs) |
| Observabilidade | Logs estruturados, métricas, tracing e alertas de falha de job |
| Ambientes | dev, homologação e produção, com CI/CD e migrations versionadas |

## 5. Estrutura de repositório sugerida

```
/apps
  /web            # Next.js
  /api            # NestJS (módulos por domínio)
  /worker         # consumidores de fila (mailing, render, retorno)
  /agent          # agente on-premise (V1)
/packages
  /sms-counter    # contagem GSM-7/UCS-2 (compartilhado front/back)
  /ui             # design system (tokens espelhando o Figma)
  /contracts      # tipos e schemas compartilhados (zod/OpenAPI)
/infra            # docker-compose, IaC
/docs             # estes .md + ADRs
```

## 5.1 Atualização pós-ROD · Design system

- `/packages/ui` consome o **`11-design-tokens.json`** como fonte única (DT-01), com build para CSS variables, Tailwind, Figma Variables e tema JSON do Power BI (Style Dictionary ou equivalente).
- **Reaproveitar o CSS do kit existente** (DT-02): renomear o prefixo `li-`, trocar para os neutros frios e Inter, e tirar o tema por credor dos controles do shell. O motor de temas continua nas **prévias e peças**.
- **Teste de contraste no CI** (DT-05): o build falha se algum par semântico de texto ficar abaixo de 4,5:1.
- MVP só em modo claro; modo escuro na V1 (DT-03).

## 6. Prompt de construção

```
Atue como arquiteto de soluções sênior. Crie o esqueleto (scaffold) do monorepo do CRM de Ações
seguindo esta arquitetura [cole este .md].

Entregue: monorepo configurado (pnpm workspaces ou Turborepo), apps web/api/worker iniciais,
packages sms-counter/ui/contracts, docker-compose com PostgreSQL e Redis, migration inicial com
tenants/users e RLS habilitado, pipeline de CI (lint, testes, build), e README com execução local.
Não implemente regras de negócio dos módulos ainda; apenas as fundações e um health-check ponta a ponta.
```
