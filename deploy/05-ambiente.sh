#!/usr/bin/env bash
# Gera os EnvironmentFile em /etc/crm-acoes (root, 600). Chaves existentes NUNCA são trocadas.
source "$(dirname "$0")/lib.sh"
exigir_root
umask 077

[ -f "$ETC/migracao.env" ] && [ -f "$ETC/api.env" ] || falhar "rode antes o 03-banco.sh"
[ -f "$ETC/redis.env" ] || falhar "rode antes o 04-redis.sh"

# acrescentar ARQUIVO NOME VALOR: só grava se o NOME ainda não existe.
acrescentar() { grep -q "^$2=" "$1" 2>/dev/null || echo "$2=$3" >> "$1"; }

api=$ETC/api.env
acrescentar "$api" NODE_ENV production
acrescentar "$api" HOST 127.0.0.1
acrescentar "$api" PORT 4001
acrescentar "$api" JWT_SEGREDO "$(openssl rand -base64 48 | tr -d '\n')"
acrescentar "$api" CRM_CHAVE_CIFRA "$(openssl rand -base64 32)"
acrescentar "$api" CRM_CHAVE_HASH "$(openssl rand -base64 32)"
acrescentar "$api" WEB_URL http://127.0.0.1:4000   # o 07-https.sh troca pelo endereço público
acrescentar "$api" TRUST_PROXY loopback
acrescentar "$api" STORAGE_DIR "$DADOS/arquivos"
acrescentar "$api" EMAIL_CAIXA_DIR "$DADOS/caixa-saida"
acrescentar "$api" SENHA_VAZADA_HIBP 0
acrescentar "$api" LLM_PROVEDOR fake
# Fase 1c: a API enfileira os jobs do worker no Redis (obrigatório com NODE_ENV=production).
acrescentar "$api" REDIS_URL "$(sed -n 's/^REDIS_URL=//p' "$ETC/redis.env")"

web=$ETC/web.env
acrescentar "$web" NODE_ENV production
acrescentar "$web" API_URL http://127.0.0.1:4001

# O worker também lê o api.env (banco, chaves e pasta de arquivos: ele gera snapshot, mailing e retorno).
worker=$ETC/worker.env
acrescentar "$worker" NODE_ENV production
acrescentar "$worker" REDIS_URL "$(sed -n 's/^REDIS_URL=//p' "$ETC/redis.env")"

chown root:root "$ETC"/*.env
chmod 600 "$ETC"/*.env
avisar "Arquivos em $ETC prontos. Guarde uma cópia de $api FORA do servidor:"
echo "sem CRM_CHAVE_CIFRA e CRM_CHAVE_HASH, um backup do banco não pode ser lido por completo."
