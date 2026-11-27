# 00 — Visão Geral do Projeto: CRM de Ações (nome provisório)

> Documento-mestre. Todos os outros `.md` derivam deste. Atualize aqui primeiro quando uma decisão mudar.

## 1. O problema

Em operações de cobrança, cada campanha de disparo (SMS, e-mail) passa por um ciclo manual e fragmentado:

1. Alguém extrai a carteira do banco de dados (SQL, planilha, MIS).
2. Alguém segmenta (CPC, faixa de atraso, telefone válido, sem acordo ativo…).
3. Alguém escreve a fraseologia, conta os caracteres e ajusta para caber no SMS.
4. Alguém monta a arte/template do e-mail com a identidade do credor (Carrefour, Serasa, BTG Pactual…).
5. Alguém formata o mailing no layout que a plataforma de disparo aceita.
6. Ninguém registra de forma estruturada o que foi enviado, para quem e com que resultado.

**Proposta:** uma plataforma SaaS única onde a "Ação" é a unidade central. Uma ação junta **público (leads do banco)**, **mensagem (fraseologia + template)**, **canal (SMS/e-mail)** e **saída (mailing pronto para a plataforma)**, com rastreabilidade completa.

## 2. Conceito central: a "Ação"

```
AÇÃO = Credor/Marca + Público (query/segmento) + Canal + Fraseologia + Template + Mailing + Resultado
```

| Elemento | O que é | Etapa (.md) |
|---|---|---|
| Plataforma | Login, assinatura, usuários, convites | 01 |
| Público | Leads vindos do banco da empresa via SQL | 02 |
| Marca/Template | Identidade visual do credor e layouts | 03 |
| Fraseologia | Textos gerados dentro do limite de caracteres | 04 |
| Mailing | Arquivo exportado no layout da plataforma de disparo | 05 |
| Canais | SMS e e-mail agora; outros canais depois | 06 |
| Compliance | LGPD, regras de cobrança, uso de marca | 07 |
| Arquitetura | Stack, módulos, modelo de dados | 08 |
| Roadmap | MVP → V1 → V2 | 09 |

## 3. Personas

| Persona | Objetivo | Permissões típicas |
|---|---|---|
| **Owner (assinante)** | Paga o plano e administra a conta | Tudo, incluindo faturamento |
| **Admin da operação** | Configura conexões de banco, marcas e usuários | Tudo, exceto faturamento |
| **Analista de MIS/Planejamento** | Cria segmentos e ações e gera mailings | Criar e editar ações |
| **Aprovador (coordenação/compliance)** | Aprova a fraseologia antes da exportação | Aprovar e reprovar |
| **Visualizador** | Acompanha os resultados | Somente leitura |

## 4. Fluxo macro (happy path)

```
[Login] → [Escolher credor/marca] → [Selecionar/crear segmento SQL]
   → [Escolher canal: SMS | E-mail]
   → [Sistema gera: assunto + fraseologias + template visual]
   → [Revisão/aprovação humana]
   → [Gerar mailing (dedupe, blacklist, opt-out, validação)]
   → [Exportar arquivo / enviar via API para plataforma de disparo]
   → [Importar retorno (entregues, cliques, acordos) → Resultado da ação]
```

## 5. Sugestões de mudança sobre a ideia original

Estas são recomendações minhas, não requisitos. Marque cada uma como aceita ou rejeitada.

| # | Ideia original | Sugestão | Por quê |
|---|---|---|---|
| S1 | O sistema "busca links de referência automaticamente" (logos e artes do Carrefour, Serasa, BTG) | **Brand Kit cadastrado pelo assinante**, com upload oficial do material recebido do credor e campo para registrar a autorização de uso. Importar de uma URL fica como recurso assistido, com revisão humana | Puxar marca da internet automaticamente gera risco jurídico (uso indevido de marca) e de qualidade (logo errado, versão antiga). Uma mensagem de cobrança com marca mal aplicada fica parecida com golpe de phishing e derruba a conversão |
| S2 | "O sistema cria as imagens" | **Templates determinísticos** (HTML/SVG com slots) renderizados em imagem. IA só para sugerir layout e texto | Geração por IA distorce logos e cores. Em comunicação de credor, fidelidade é obrigatória |
| S3 | Conexão SQL direta com o banco da empresa | **Conector read-only + agente on-premise opcional** | O banco da operação quase nunca fica exposto à internet. Um agente local que só lê é mais seguro e mais aceito pela TI |
| S4 | Gerar e já disparar | **Etapa obrigatória de aprovação** antes da exportação | Um erro de fraseologia enviado a 200 mil CPFs gera Procon, reclamação e risco com o credor |
| S5 | Cadastro de usuários com recomendação | Separar **convite interno** (usuário da mesma conta) de **indicação/referral** (nova empresa assinante, com benefício) | São fluxos diferentes, com regras de cobrança diferentes |
| S6 | Plano por assinatura | Plano **base + franquia de uso** (ações/mês, leads processados, gerações de IA) | O custo real está em IA e processamento. Uma assinatura fixa sem franquia pode dar prejuízo |
| S7 | — | Registrar o **resultado da ação** (retorno da plataforma + acordos) | Sem esse retorno é só um gerador de textos. Com ele vira CRM, e permite comparar fraseologias (teste A/B) |

## 6. Glossário

- **Ação:** campanha unitária de disparo com público, canal, mensagem e mailing.
- **Credor / Marca:** empresa dona da carteira (ex.: Carrefour, Serasa, BTG Pactual).
- **Brand Kit:** pacote oficial de logo, cores, fontes e regras de uso de uma marca.
- **Fraseologia:** texto da mensagem com variáveis (`{primeiro_nome}`, `{valor}`, `{link}`).
- **Segmento:** consulta SQL salva e parametrizada que define o público.
- **Mailing:** arquivo final (CSV/TXT) no layout da plataforma de disparo.
- **CPC:** Contato com a Pessoa Certa.
- **Tenant:** empresa assinante, isolada das demais.

## 7. Decisões em aberto (responder no chat)

1. O sistema é para **uso da sua operação** ou vai ser **vendido para outras assessorias**? Isso muda a prioridade do multi-tenant e do billing.
2. Quais **plataformas de disparo** precisam ser suportadas primeiro (nome e layout do arquivo)?
3. Qual é o **SGBD** da empresa (SQL Server, PostgreSQL, MySQL, Oracle)?
4. O e-mail é **disparado pelo sistema** ou só **gerado e exportado** para outra ferramenta?
5. Existe **autorização formal** dos credores para uso de marca nas comunicações?

## 8. Atualização pós-ROD (ver `10-ROD-identidade-visual.md`)

- **Ação ganha o atributo `fase`** (Antecipação, Preventivo, Atraso, Último aviso, Pós-quebra; Quebra é só interna). A fase define cor, tom e regras (DC-04).
- **Fórmula atualizada:** `AÇÃO = Credor + Assessoria (tenant) + Fase + Público + Canal + Fraseologia (com código) + Template + Mailing + Resultado`.
- **Identidade em 4 camadas:** shell neutro do produto → gramática da cobrança → marca da assessoria → marca do credor (seção 7 do ROD).
- **Princípios do produto** (DC-06): clareza primeiro, segurança visível, verdade na oferta, cor tem significado, tudo é medido.
- O produto tem **identidade própria**, separada da Leal e dos credores (DC-01).
- Novas perguntas em aberto: Q1–Q5 do ROD.
