# 12 — Agente on-premise (modo B): especificação

> Especificação pedida no prompt do doc 02 (item 7). **Não implementado na Fase 1a.** Entra na V1, conforme a recomendação de MVP do doc 02 §3 (C + A agora, B depois).
> Itens que dependem de fornecedor ou infraestrutura ainda não escolhida estão marcados com `TODO(confirmar-doc-oficial)`.

## 1. Problema

O banco da operação quase sempre fica atrás de firewall. Abrir porta de entrada para a plataforma é inaceitável para a TI do cliente. O agente resolve isso assim:

- Ele é instalado **dentro** da rede do cliente.
- Abre só conexões **de saída** (HTTPS 443) para a plataforma.
- Executa localmente a consulta já aprovada.
- Devolve o resultado **cifrado**.

## 2. Princípios (herdam do doc 02 §2 e do CLAUDE.md)

1. **Credencial do banco nunca sai da rede do cliente.** Ela fica no agente, cifrada pelo cofre do SO: DPAPI no Windows, ou um arquivo `0600` com chave derivada no Linux. A plataforma só conhece um **apelido** da conexão.
2. **Somente leitura, validado duas vezes.**
   - A plataforma valida o SQL com `@crm/sql-guard`, usando parser e nunca regex.
   - O agente **revalida** com a mesma versão do pacote antes de executar.
   - O agente executa em transação `READ ONLY` (PostgreSQL) ou em transação sempre desfeita com `ROLLBACK` (SQL Server). É o mesmo comportamento dos conectores do modo A (`apps/api/src/dados/conectores`).
3. **Timeout e limite de linhas** vêm no job. O agente aplica `min(job, teto local)`: o administrador do cliente pode configurar tetos menores.
4. **Zero dado de lead em log**, tanto no agente quanto na plataforma. Log só tem id do job, contagens, duração e categoria de erro.
5. **Sem execução arbitrária.** O agente só executa jobs do tipo `consulta_segmento`. Não existe "rodar comando".

## 3. Componentes

```
Rede do cliente                                   Plataforma
┌─────────────────────────────┐                   ┌────────────────────────────────────┐
│ Agente (serviço do SO)       │  HTTPS + mTLS    │ Gateway de agentes (/agente/v1)     │
│  - cofre local de credenciais├─────────────────►│  - autentica pelo certificado       │
│  - sql-guard (mesma versão)  │  só saída (443)  │  - fila de jobs por agente (BullMQ) │
│  - executor PG / SQL Server  │◄─────────────────┤  - recebe resultado cifrado         │
└──────────────┬──────────────┘   long-poll       └──────────────┬─────────────────────┘
               │ conexão local read-only                          │ decifra no worker,
        ┌──────▼──────┐                                           ▼ roda o pipeline (doc 02 §6)
        │ Banco do    │                                     snapshot (segment_snapshots)
        │ cliente     │
        └─────────────┘
```

Do lado da plataforma, o agente vira mais uma implementação de `DataSourceConnector` (`ConectorAgente`):

- `testar()` enfileira um job `teste_conexao`.
- `extrair()` enfileira `consulta_segmento` e consome as linhas decifradas como um `AsyncIterable`.

O resto do sistema (pipeline, funil, snapshot) não muda.

## 4. Autenticação mútua e registro (enrollment)

1. O Admin cria o agente na tela **Conexões → Agente**. A plataforma gera um **token de registro**:
   - de uso único;
   - válido por 1 h;
   - guardado só como hash, como os tokens de `auth_tokens`.
2. O instalador roda `crm-agente registrar --token …`. O agente:
   - gera um par de chaves **localmente**: Ed25519 para assinatura e X25519 para decifrar jobs que tragam segredo. A chave privada nunca sai da máquina.
   - envia um CSR mais o token.
3. A plataforma valida o token e responde com:
   - um **certificado de cliente** assinado pela CA interna de agentes, válido por 90 dias. O CN é o `agente_id` e o tenant vai na extensão SAN URI `crm:tenant:<uuid>`;
   - a **chave pública de resultado da plataforma** (X25519), com o id de versão.
4. Todas as chamadas seguintes usam **mTLS**. O gateway extrai `agente_id` e `tenant_id` **do certificado**, nunca do corpo da requisição, e abre a transação com `Banco.comTenant`, então o RLS vale também aqui.
5. **Renovação:** a partir de 30 dias antes do vencimento, o agente pede um novo certificado com o atual.
6. **Revogação:** o botão "Revogar" na tela põe o certificado na lista de revogação, e o gateway recusa a próxima chamada.

`TODO(confirmar-doc-oficial)`: escolher a CA (ex.: CA interna em KMS/HSM do provedor de nuvem) e onde a terminação mTLS acontece (load balancer com repasse do certificado × terminação no próprio gateway).

## 5. Protocolo (HTTPS, JSON, versão no caminho)

| Chamada | Método | Uso |
|---|---|---|
| `/agente/v1/registro` | POST | Troca token de registro + CSR por certificado (única chamada sem mTLS) |
| `/agente/v1/batimento` | POST | A cada 30 s: versão do agente, versão do sql-guard, conexões locais (apelido, tipo, último teste) e relógio. Atualiza "online" na tela |
| `/agente/v1/jobs/proximo` | GET (long-poll de 25 s) | Retorna 0 ou 1 job; ao entregar, a plataforma cria um **lease** de 60 s |
| `/agente/v1/jobs/{id}/lease` | POST | Renova o lease enquanto executa |
| `/agente/v1/jobs/{id}/partes/{n}` | PUT | Envia a parte `n` do resultado cifrado (idempotente por `(job, n)`) |
| `/agente/v1/jobs/{id}/concluir` | POST | Manifesto final assinado (ver §7) ou erro categorizado |

**Por que long-poll e não WebSocket:** atravessa proxy corporativo com inspeção TLS sem configuração extra e funciona com `HTTPS_PROXY`. WebSocket pode virar opção futura.

**Proxy com inspeção TLS:** nesse caso o mTLS quebra. O instalador detecta o problema e orienta a TI a liberar `agente.<dominio>` da inspeção. Não há modo degradado sem mTLS.

## 6. Fila de jobs

- Uma fila BullMQ por agente (`agente:<id>`). O job é criado pelo worker de segmentos com:

```json
{
  "id": "uuid",
  "tipo": "consulta_segmento",
  "criado_em": "2026-11-27T12:00:00Z",
  "expira_em": "2026-11-27T12:10:00Z",
  "conexao": "carteira-principal",
  "dialeto": "postgresql",
  "sql": "SELECT … WHERE credor = :credor",
  "parametros": [{ "nome": "credor", "tipo": "texto", "valor": "Credor Ficticio" }],
  "colunas_esperadas": ["contrato", "documento", "nome"],
  "limite_linhas": 100000,
  "timeout_ms": 120000,
  "sql_sha256": "…",
  "assinatura": "Ed25519 da plataforma sobre o JSON canônico"
}
```

- **Assinatura da plataforma:** o agente rejeita job sem assinatura válida, vencido (`expira_em`) ou com `sql_sha256` divergente. Isso protege contra um gateway comprometido injetando SQL.
- **Entrega:**
  - pelo menos uma vez;
  - lease expirado devolve o job à fila (no máximo 3 tentativas);
  - partes já recebidas são descartadas no reenvio.
- **Concorrência:** 1 job por vez por conexão local (padrão), configurável pelo administrador do cliente.
- **Cancelamento:** a plataforma marca o job como cancelado. O próximo `lease` responde `410` e o agente cancela a consulta no banco (`pg_cancel_backend` / `Request.cancel()`).

## 7. Formato de retorno cifrado

- **Linhas:** NDJSON (uma linha = objeto com as colunas esperadas), comprimido com gzip e cortado em **partes de até 5 MB** antes da cifra.
- **Cifra por job (envelope):**
  1. O agente gera uma chave de dados AES-256-GCM aleatória para o job.
  2. Cada parte é cifrada com essa chave:
     - nonce de 96 bits: prefixo aleatório de 4 bytes do job + contador da parte em 8 bytes;
     - AAD = `job_id || n || total_parcial`.
  3. A chave de dados é selada para a chave pública de resultado da plataforma com **HPKE** (RFC 9180, `DHKEM(X25519) + HKDF-SHA256 + AES-256-GCM`) e enviada no manifesto.
- **Manifesto (`/concluir`):**

```json
{
  "job_id": "uuid",
  "partes": 3,
  "linhas": 18234,
  "truncado": false,
  "sha256_partes": ["…", "…", "…"],
  "chave_selada": "base64 (HPKE enc + ct)",
  "versao_chave_plataforma": "2026-11",
  "versao_agente": "1.0.0",
  "versao_sql_guard": "0.1.0",
  "duracao_ms": 8450,
  "assinatura": "Ed25519 do agente sobre o manifesto canônico"
}
```

- **Quem decifra:** só o **worker** decifra, com a chave privada de resultado guardada em KMS. A API e o gateway só armazenam partes opacas, com TTL de 24 h; depois do snapshot elas são apagadas.
- **Erro:** o mesmo `CategoriaErroConexao` do modo A (`rede`, `credencial`, `permissao`, `timeout`, `tls`, `bloqueado`, `consulta`, `desconhecido`) com mensagem já redigida (CPF mascarado). O texto bruto do driver nunca sai do agente.

## 8. Operação

- **Distribuição:**
  - Windows: serviço via MSI assinado.
  - Linux: `.deb`/`.rpm` e imagem de contêiner.
- **Atualização automática:** pacote assinado (Ed25519 da plataforma), checado antes de instalar. Janela configurável pelo cliente.
- **Telemetria:** só batimento e métricas agregadas (jobs, linhas, duração, erros por categoria).
- **Tela "Agentes"** (plataforma): status online/offline, versão, conexões locais, último job, botões **Revogar** e **Gerar novo token**.
- **Auditoria:** `agente.registrado`, `agente.revogado`, `agente.job_concluido` (contagens), `agente.job_falhou` (categoria).

## 9. Critérios de aceite (para a V1)

- [ ] Nenhuma porta de entrada aberta no cliente; só saída 443.
- [ ] Senha do banco do cliente não aparece em nenhuma tabela, log ou tráfego da plataforma.
- [ ] Job adulterado (SQL trocado, assinatura inválida, vencido) é recusado pelo agente.
- [ ] DML/DDL recusado **no agente** mesmo que chegue assinado (defesa em profundidade).
- [ ] Resultado interceptado no gateway não é legível sem a chave do worker.
- [ ] Certificado revogado é recusado na chamada seguinte.
- [ ] Funil e snapshot idênticos aos do modo A para a mesma massa fictícia.
