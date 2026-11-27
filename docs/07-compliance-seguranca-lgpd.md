# 07 — Compliance, Segurança e LGPD

> **Aviso:** este documento é um checklist técnico de produto, não um parecer jurídico. Valide os pontos legais com um advogado especializado em direito do consumidor e proteção de dados antes de vender o produto.

## 1. Papéis LGPD
- **Credor:** controlador dos dados da carteira.
- **Assessoria (assinante):** em geral operadora em nome do credor (verificar contrato).
- **Plataforma (você):** suboperadora. Precisa de **DPA** com cada assinante, registro das operações de tratamento e um encarregado (DPO) indicado.

## 2. Bases legais e princípios aplicáveis
- Cobrança costuma se apoiar em **execução de contrato** e **exercício regular de direitos** (LGPD, art. 7º). Confirmar com o jurídico do credor.
- **Minimização:** só os campos necessários trafegam e ficam armazenados (ver módulo 02).
- **Retenção:** snapshots e arquivos de mailing com prazo curto e expurgo automático. Manifesto sem dado pessoal em claro.
- **Direitos do titular:** processo para atender pedidos de acesso, correção e oposição. O opt-out é global no tenant.

## 3. Regras de cobrança (conteúdo e contato)
- **CDC art. 42:** o consumidor inadimplente não pode ser exposto ao ridículo nem submetido a constrangimento ou ameaça. **Art. 71:** crime em caso de cobrança com ameaça, coação ou afirmações falsas. O validador do módulo 04 implementa salvaguardas técnicas para isso.
- **Superendividamento (Lei 14.181/2021):** atenção às práticas de oferta e assédio.
- **Horários e frequência:** há legislação estadual e regras de credores e de autorregulação do setor. O sistema mantém **regras configuráveis por UF, por credor e por canal** (janela horária e frequência máxima por CPF).
- **Identificação:** toda mensagem identifica quem cobra e em nome de quem.
- **SMS:** respeitar as regras da operadora/agregador (remetente, conteúdo proibido, opt-out).

## 4. Segurança da aplicação
| Área | Controle |
|---|---|
| Isolamento | `tenant_id` em todas as tabelas + Row Level Security + testes automatizados |
| Criptografia | TLS 1.2+ em trânsito; AES-256 em repouso; segredos em KMS/Vault |
| Dados sensíveis | CPF com hash para busca e cifrado para exibição autorizada; mascaramento na UI e nos logs |
| Acesso | RBAC (módulo 01), MFA para Admin/Owner, sessão com expiração |
| SQL do cliente | Read-only, parser de validação, timeout, limite de linhas |
| Uploads | Validação de tipo/tamanho, antivírus, armazenamento privado com URL assinada |
| IA | Enviar ao LLM **apenas variáveis fictícias/placeholders**, nunca dados reais de leads. Verificar a política de retenção do provedor |
| Auditoria | Log imutável de login, exportação, aprovação, alteração de segmento e Brand Kit |
| OWASP | Revisão do Top 10 a cada release; dependências escaneadas no CI |
| Backups | Diários, cifrados, com teste de restauração mensal |

> **Destaque:** a fraseologia é gerada com **placeholders** (`{primeiro_nome}`) e o merge com dados reais acontece **só no módulo 05**, dentro da sua infraestrutura. Assim nenhum dado pessoal da carteira vai para o provedor de IA.

## 5. Uso de marca
- Brand Kit exige autorização registrada (módulo 03).
- Termos de Uso proíbem o uso de marca sem contrato com o credor e preveem suspensão da conta.
- Links só de domínios cadastrados e verificados.

## 6. Prompt de construção

```
Atue como engenheiro de segurança de aplicações (AppSec) e especialista em LGPD.
Revise a arquitetura e o código do CRM de Ações com base nesta especificação [cole este .md e o 08].

Entregue:
1. Threat model (STRIDE) dos fluxos: login, conexão de BD, geração de fraseologia, exportação.
2. Lista de controles faltantes, priorizada por risco.
3. Implementação de: RLS por tenant, mascaramento de CPF em logs, log de auditoria imutável,
   expurgo automático de arquivos de mailing.
4. Checklist de release (OWASP Top 10, dependências, segredos).
Não emita parecer jurídico; aponte onde é necessária validação legal.
```
