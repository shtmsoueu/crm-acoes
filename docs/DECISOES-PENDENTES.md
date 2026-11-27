# Decisões pendentes

Premissas adotadas enquanto Q1–Q5 do ROD não são respondidas. O Claude Code mantém este arquivo atualizado.

## Pendências do ROD (Q1–Q5)

| # | Pergunta | Premissa provisória | Onde impacta | Status |
|---|---|---|---|---|
| Q1 | BTG: credor direto ou banco de origem? | Tratado como **banco de origem da ARC4**: Brand Kit BTG em status `pendente`, peças **sem logo** e sem nome de banco quando não mapeado (DC-03) | Brand Kits (Fase 1b) | aberta |
| Q2 | Autorização de marca dos credores | Nenhuma autorização registrada: todos os Brand Kits nascem `a confirmar`; peça sai **sem logo, com o nome do credor por escrito**; exportação com logo bloqueada | Brand Kits, exportação | aberta |
| Q3 | Sams Club no MVP | **Fora do MVP**. Se aparecer, entra como credor sem kit (só nome) | Brand Kits | aberta |
| Q4 | Nome e marca do produto | Nome provisório **"CRM de Ações"**, sem logo. Prefixo técnico do design system: **`crm-`** (classes `crm-*`, variáveis `--crm-*`, pacotes `@crm/*`). Trocar o prefixo quando houver nome definitivo é um *find/replace* | Shell, `packages/ui` | aberta |
| Q5 | Reaproveitamento do kit Leal | Só **componentes e regras** do `identidade.css` foram reaproveitados, **reescritos** em `packages/ui/src/componentes.css` (DT-02). Nada da marca Leal (ouro, logo, Roboto como fonte do shell, temas por contratante) entra no produto | `packages/ui` | aberta |

## Premissas técnicas da Fase 0

| # | Assunto | Premissa | Motivo |
|---|---|---|---|
| P1 | Stack do backend | **NestJS** (o 08 e o 01 citam FastAPI como alternativa; o CLAUDE.md fixa TypeScript de ponta a ponta) | CLAUDE.md prevalece |
| P2 | Auth na Fase 0 | O roadmap cita "auth básica" na Fase 0, mas o escopo pedido para a Fase 0 não inclui login e o Prompt 2 coloca Argon2id/RBAC na Fase 1a. **Login fica para a Fase 1a**; a Fase 0 entrega `users` com papel e RLS | Evitar implementar auth duas vezes |
| P3 | Tenant na Fase 0 | `tenant_id` + RLS (ENABLE + FORCE) **desde já**, mesmo com um tenant só. A aplicação usa o papel `crm_app` (sem superusuário, sem BYPASSRLS, não-dono) | Regra inegociável 1 |
| P4 | Criação de tenant | `crm_app` **não** tem INSERT em `tenants`. Onboarding (Fase 1a) usará função/rota privilegiada | Menor privilégio |
| P5 | Banco sem Docker | Para máquinas sem Docker, `embedded-postgres` (binários reais do PostgreSQL 18) em `pnpm db:local` e nos testes. **Caminho oficial continua sendo o docker-compose**; a CI usa container | Ambiente de dev atual não tem Docker |
| P6 | SMS: codificação × política | `analisarSms` mede a **codificação real** (GSM-7/UCS-2, 3GPP TS 23.038). `validarSmsDf01` aplica a **política DF-01** por cima: barra acento mesmo quando o GSM-7 aceita (`é`, `à`, `Ç`), barra `^ { } [ ] ~ \ |`, emoji e qualquer não-ASCII (inclui `€`) | Separar fato técnico de regra de negócio |
| P7 | `Ç` × `ç` | `Ç` maiúsculo é GSM-7 básico (posição 0x09); `ç` minúsculo força UCS-2. Fixado em teste | 3GPP TS 23.038 |
| P8 | Extensão GSM-7 | `€ [ ] { } \ ~ ^ \|` e form feed contam **2**; um par de escape nunca é partido entre segmentos (idem par substituto de emoji em UCS-2) | Doc 04 §3 |
| P9 | Pior caso | Nome: 12 letras (`Maximilianos`); valores: `R$ 99.999,99`; **maior nome de banco: 30 caracteres (`Banco Ficticio Cooperativo S/A`) até existir a tabela de mapeamento DF-08**; link: 39 caracteres; data: `31/12`; WhatsApp: `(11) 99999-9999`. Todos sobrescrevíveis por chamada | DF-01, doc 04 §8.1 |
| P10 | Marcador sem pior caso | Fica no texto e gera `MARCADOR SOBRANDO` (não é contado como caractere proibido) | Doc 04 §8.1 |
| P11 | Transliteração | Remove acentos/cedilha, troca aspas curvas, `…`→`...`, travessões→`-`, `º/ª`→`o/a`, espaço inquebrável→espaço. **Não remove emoji**: deixa para o validador barrar | Não esconder perda de conteúdo |
| P12 | Primeiro nome | Remove títulos (Sr., Sra., Dr., Dra., Prof., Dona, Seu), mantém só letras, capitaliza, corta em 12; vazio → `Cliente` | DF-01, doc 02 §4 |
| P13 | Contraste (DT-05) | A CI checa só pares **do shell** (texto/superfície, ação, fases, estados, canais, selos). Pares de credor ficam para o editor de Brand Kit (Serasa branco/`#E80070` = 4,50:1 exato) | Evitar falso positivo por arredondamento |
| P14 | **Achado nos tokens** | `estado.ok-texto` (`#1A7F4B`) sobre Cinza 20 (`#EFF2F5`) = **4,47:1** — reprova. Regra: texto de estado **nunca** sobre cabeçalho de tabela. Registrado em `PARES_PROIBIDOS` (o teste confirma que continua reprovando). Se quiser liberar, o token precisa escurecer (ex.: ajuste no ROD) | DT-05 |
| P15 | Selos de estado | Fundo = `color-mix` de 6% da cor do texto com branco (12% reprovava: OK 4,29:1, Barrado 4,36:1) | DT-05 |
| P16 | Hover da ação | Derivado em CSS (`color-mix` de `--crm-acao-fundo` 86% com branco); não há hex novo | DT-01 |
| P17 | Peso 500 do kit | Mapeado para 600 (`semibold`), porque os tokens só têm 300/400/600/700 | `11-design-tokens.json` |
| P18 | Inter Display | Mesma fonte variável da Inter (eixo `opsz`) com `font-optical-sizing: auto`; família registrada como `Inter` e `Inter Display` a partir do pacote OFL `@fontsource-variable/inter` | DV-03 |
| P19 | Tailwind | Tailwind **3.4** (suporta `presets`, pedido no escopo). O preset aponta para as variáveis CSS, então a fonte de verdade continua sendo o JSON de tokens | DT-01 |
| P20 | Modo escuro | Removido do CSS do shell (inclusive `prefers-color-scheme`) | DT-03 |
