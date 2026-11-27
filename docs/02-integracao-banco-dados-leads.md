# 02 — Integração com Banco de Dados e Captação de Leads

## 1. Objetivo

Conectar a plataforma ao banco de dados da empresa assinante para **ler** a carteira, montar segmentos reutilizáveis e entregar à Ação uma lista de leads limpa e padronizada.

## 2. Princípios inegociáveis
1. **Somente leitura.** O usuário de banco da conexão só tem `SELECT` nas views autorizadas. O sistema nunca escreve no banco do cliente.
2. **Mínimo necessário (LGPD).** Só trafegam as colunas usadas na ação. Nada de `SELECT *`.
3. **Credenciais cifradas** (KMS/Vault), nunca em log, nunca devolvidas para o frontend.
4. **Timeouts e limites** em toda consulta, para não derrubar o banco de produção da operação.

## 3. Modos de conexão

| Modo | Quando usar | Como funciona |
|---|---|---|
| **A — Conexão direta** | Banco acessível pela internet com IP liberado (allowlist) | A plataforma conecta via TLS com usuário read-only |
| **B — Agente on-premise** (recomendado) | Banco interno, atrás de firewall (o caso mais comum) | Um agente leve instalado na rede do cliente abre conexão **de saída** para a plataforma, recebe a consulta aprovada, executa localmente e devolve o resultado cifrado |
| **C — Upload de arquivo** | Clientes sem TI disponível / MVP | Upload de CSV/XLSX com mapeamento de colunas |

> **Recomendação de MVP:** começar com **C + A** e entregar **B** na V1. O modo C também serve de contingência quando a conexão falha.

SGBDs-alvo: SQL Server, PostgreSQL, MySQL/MariaDB, Oracle (priorizar conforme os clientes reais).

## 4. Modelo canônico de lead

Toda origem é mapeada para um formato único, para que fraseologia e mailing não dependam do layout de cada banco.

| Campo canônico | Tipo | Obrigatório | Observação |
|---|---|---|---|
| `id_externo` | string | ✅ | Contrato ou ID do cliente na origem |
| `cpf_cnpj` | string | ✅ | Armazenado com hash para dedupe; mascarado na tela |
| `nome_completo` | string | ✅ | |
| `primeiro_nome` | string | derivado | Tratado (capitalização, sem títulos) |
| `telefones[]` | lista | SMS | Normalizados em E.164 (+55DDDNÚMERO), com flag de celular |
| `emails[]` | lista | E-mail | Validação de sintaxe + domínio |
| `credor` | string | ✅ | Vincula ao Brand Kit |
| `produto` | string | | Cartão, empréstimo etc. |
| `dias_atraso` | int | | |
| `faixa_atraso` | string | derivado | Regras configuráveis (ex.: 0-30, 31-60…) |
| `valor_divida` | decimal | | |
| `valor_proposta` | decimal | | Valor com desconto, se houver |
| `link_negociacao` | string | | URL única/encurtada |
| `flags` | json | | `acordo_ativo`, `opt_out`, `cpc`, `obito`, `judicial` etc. |

## 5. Segmentos

- **Segmento = consulta SQL parametrizada + mapeamento para o modelo canônico.**
- Dois modos de criação:
  - **Visual (no-code):** filtros por credor, faixa de atraso, valor, flags, telefone válido etc.
  - **SQL avançado:** editor com validação. Só aceita `SELECT`/`WITH` e bloqueia DDL/DML (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `EXEC`…) com parser, não só com regex.
- Parâmetros tipados (`:credor`, `:atraso_min`, `:data_ref`) evitam SQL injection e permitem reaproveitar o segmento.
- **Pré-visualização:** contagem total + amostra de 20 linhas mascaradas antes de usar na ação.
- **Versionamento:** toda alteração no SQL gera uma nova versão. A ação guarda a versão exata usada (auditoria).
- **Snapshot:** ao gerar o mailing, o resultado é congelado (snapshot) com data e hora. Assim é possível responder "para quem foi enviado em 27/11?".

## 6. Regras de higienização (pipeline)

```
Extrair → Mapear → Normalizar → Validar → Enriquecer (faixas, primeiro nome)
→ Aplicar supressões (opt-out, acordo ativo, óbito, judicial, blacklist) → Deduplicar → Snapshot
```

Cada etapa registra quantos registros entraram, saíram e por qual motivo foram descartados. Isso vira o **funil de higienização** na tela da ação.

## 7. Critérios de aceite
- [ ] A conexão é testada com o botão "Testar conexão" e uma mensagem de erro clara (rede, credencial, permissão).
- [ ] Consulta com DML/DDL é rejeitada antes de chegar ao banco.
- [ ] Timeout padrão de 120 s e limite de linhas por plano.
- [ ] O funil de higienização bate: entrada − descartes = saída.
- [ ] CPF nunca aparece completo em log ou tela (só mascarado: `***.456.789-**`).

## 8. Prompt de construção

```
Atue como engenheiro de dados e backend sênior. Construa o módulo "Integração de Dados e Segmentos"
do CRM de Ações, conforme a especificação abaixo [cole este .md].

Implemente:
1. Interface DataSourceConnector com implementações: FileUpload (CSV/XLSX), PostgreSQL, SQL Server.
   Credenciais cifradas; somente leitura; timeout e limite de linhas configuráveis.
2. Validador de SQL baseado em parser (não regex) que aceita apenas SELECT/CTE.
3. Mapeador de colunas da origem → modelo canônico de lead, salvo por segmento.
4. Pipeline de higienização em etapas, com contadores de entrada/saída/motivo de descarte.
5. Normalização de telefone BR para E.164, com identificação de celular.
6. Versionamento de segmento e snapshot do resultado vinculado à ação.
7. Especificação (não implementação completa) do Agente on-premise: protocolo, autenticação mútua,
   fila de jobs e formato de retorno cifrado.

Entregue testes unitários de cada etapa do pipeline e massa de dados fictícia (nunca dados reais).
```
