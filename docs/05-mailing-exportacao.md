# 05 — Geração de Mailing e Exportação para Plataformas de Disparo

## 1. Objetivo

Transformar **segmento higienizado + fraseologia aprovada** em um **arquivo (ou envio via API) no layout exato da plataforma de disparo**, pronto para importação, sem retrabalho manual.

## 2. Conceito: "Perfil de Exportação"

Cada plataforma de disparo aceita um layout diferente. Em vez de programar cada uma, o sistema usa **perfis configuráveis**:

| Configuração | Exemplo |
|---|---|
| Plataforma | "Plataforma SMS X" |
| Formato | CSV, TXT posicional, XLSX, JSON (API) |
| Delimitador / encoding | `;` / UTF-8 sem BOM (ou ISO-8859-1, se exigido) |
| Cabeçalho | sim/não |
| Colunas e ordem | `telefone;mensagem;id_cliente;var1;var2` |
| Formato de telefone | `5511999998888` ou `11999998888` |
| Mensagem | **Já mesclada** (texto final por linha) ou **template + variáveis** (a plataforma faz o merge) |
| Limite de linhas por arquivo | ex.: 50.000 (divide em partes automaticamente) |
| Nome do arquivo | `{credor}_{acao}_{data}_{parte}.csv` |
| Envio | Download, SFTP ou API |

> Perfis prontos para as plataformas que sua operação usa hoje serão cadastrados primeiro. **Preciso do nome delas e de um arquivo-modelo de cada uma.**

## 3. Regras de geração

1. **Um telefone por linha** (SMS) ou um e-mail por linha. Definir a regra quando o lead tem vários contatos:
   - `melhor_telefone` (por ranking de CPC/hot), **ou**
   - `todos_celulares` (até N por lead), com controle de duplicidade.
2. **Dedupe por contato:** o mesmo telefone não recebe duas vezes na mesma ação.
3. **Supressões finais:** opt-out global do tenant, lista de bloqueio do credor, acordos fechados depois do snapshot.
4. **Merge da mensagem:** substituir as variáveis e **recontar os caracteres por linha**. Linhas que estouram o limite vão para um relatório de exceção, não são cortadas silenciosamente.
5. **Divisão A/B:** quando há várias variações, distribuição aleatória estratificada (por faixa de atraso, por exemplo) e registro de qual variação cada linha recebeu.
6. **Janela de disparo:** registrar no arquivo/metadado o horário permitido para envio. A legislação de vários estados e os contratos dos credores restringem horários de contato de cobrança, então essas regras ficam configuráveis por UF e por credor.

## 4. Saída e rastreabilidade

Cada exportação gera:
- Arquivo(s) do mailing
- **Manifesto** (JSON): ação, segmento e versão, fraseologia e versão, aprovador, contagens, hash dos arquivos, data e hora, usuário
- **Relatório de exceções** (linhas descartadas e motivos)
- Registro em `action_exports` para auditoria

O arquivo fica disponível para download por tempo limitado (ex.: 7 dias) e depois é removido. Só o manifesto é mantido (minimização de dados, LGPD).

## 5. Importação do retorno (fecha o ciclo do CRM)

- Upload, API ou SFTP do **arquivo de retorno** da plataforma: entregue, não entregue, inválido, clique e resposta "SAIR".
- **"SAIR" e afins entram automaticamente no opt-out** do tenant.
- Telefones inválidos recorrentes recebem uma flag para higienizar as próximas ações.
- Opcional: cruzar com acordos/pagamentos do banco (via segmento de retorno) para medir **conversão por ação e por variação**.

## 6. Critérios de aceite
- [ ] O arquivo gerado é aceito na importação da plataforma real sem edição manual (validar com cada perfil).
- [ ] Contagens do manifesto = linhas do arquivo + exceções.
- [ ] Nenhuma linha ultrapassa o limite de caracteres configurado.
- [ ] Opt-out importado bloqueia o contato em todas as ações futuras do tenant.

## 6.1 Atualização pós-ROD

- **Rodízio de WhatsApps** (DF-06): quando o credor tem vários números do time, o gerador distribui em **partes iguais** e grava `{whatsapp}` por linha. O relatório mostra a distribuição (barras quase iguais = rodízio certo).
- **Janela de disparo por credor** (DF-07), cadastrada no Brand Kit. Exemplo: ARC4 seg–sex 8h–20h, sáb 8h–14h.
- **Código do texto** (`Cod_Modelo`) em toda linha do mailing (DF-02).
- **Qualidade do lote** antes de exportar: % OK, barrados por motivo, maior mensagem, telefone repetido, amostra lida (estruturas 23 e 31 do brandbook).

## 7. Prompt de construção

```
Atue como engenheiro de software sênior. Construa o módulo "Mailing e Exportação" do CRM de Ações,
conforme a especificação abaixo [cole este .md].

Implemente:
1. Entidade ExportProfile configurável (formato, encoding, colunas, telefone, merge, split, destino).
2. Gerador de mailing em streaming (suportar 1M+ linhas sem estourar memória), com dedupe,
   supressões finais, merge e recontagem por linha (reutilizar a lib de contagem do módulo 04).
3. Distribuição A/B estratificada com registro da variação por linha.
4. Manifesto + relatório de exceções + hash SHA-256 dos arquivos.
5. Destinos: download com URL assinada e expiração; SFTP; interface para API de plataforma.
6. Importador de retorno com mapeamento configurável e atualização automática de opt-out.

Processamento assíncrono em fila (jobs) com progresso exibido na tela da ação.
Testes com massa fictícia de 100 mil linhas.
```
