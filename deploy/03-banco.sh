#!/usr/bin/env bash
# Cluster PostgreSQL dedicado ao teste (porta 5433, só localhost), banco crm_acoes_teste e papéis.
source "$(dirname "$0")/lib.sh"
exigir_root

if ! pg_lsclusters -h | awk '{print $1, $2}' | grep -qx "$PG_VERSAO $PG_CLUSTER"; then
  ss -ltnH "sport = :$PG_PORTA" | grep -q . && falhar "a porta $PG_PORTA já está em uso"
  avisar "Criando o cluster $PG_VERSAO/$PG_CLUSTER"
  pg_createcluster --port "$PG_PORTA" --locale C.UTF-8 --start-conf auto "$PG_VERSAO" "$PG_CLUSTER"
fi
systemctl daemon-reload
systemctl enable --now "postgresql@$PG_VERSAO-$PG_CLUSTER"

porta_real=$(pg_lsclusters -h | awk -v v="$PG_VERSAO" -v c="$PG_CLUSTER" '$1==v && $2==c {print $3}')
[ "$porta_real" = "$PG_PORTA" ] || falhar "o cluster $PG_CLUSTER está na porta $porta_real, esperada $PG_PORTA"
[ "$(psql_teste -tAc 'SHOW listen_addresses')" = localhost ] || falhar "listen_addresses do cluster de teste não é localhost"

install -d -m 700 "$ETC"
if [ -f "$ETC/migracao.env" ] && [ -f "$ETC/api.env" ]; then
  avisar "Senhas já existem em $ETC: mantidas"
  senha_migracao=$(sed -n 's|^MIGRATION_DATABASE_URL=postgresql://[^:]*:\([^@]*\)@.*|\1|p' "$ETC/migracao.env")
  senha_app=$(sed -n 's|^DATABASE_URL=postgresql://[^:]*:\([^@]*\)@.*|\1|p' "$ETC/api.env")
else
  senha_migracao=$(openssl rand -hex 24)
  senha_app=$(openssl rand -hex 24)
fi
[ -n "$senha_migracao" ] && [ -n "$senha_app" ] || falhar "não consegui ler as senhas existentes em $ETC"

avisar "Papéis e banco $PG_BANCO"
# As senhas vão pela entrada padrão, para não aparecerem na lista de processos.
{
  printf "\\\\set senha_migracao '%s'\n\\\\set senha_app '%s'\n" "$senha_migracao" "$senha_app"
  cat "$PASTA_DEPLOY/sql/papeis.sql"
} | psql_teste -d postgres

# Guarda as URLs para o 05-ambiente.sh completar os demais valores.
(
  umask 077
  echo "MIGRATION_DATABASE_URL=postgresql://crm_teste_migracao:$senha_migracao@127.0.0.1:$PG_PORTA/$PG_BANCO" > "$ETC/migracao.env"
  [ -f "$ETC/api.env" ] || echo "DATABASE_URL=postgresql://crm_teste_app:$senha_app@127.0.0.1:$PG_PORTA/$PG_BANCO" > "$ETC/api.env"
)
avisar "Banco pronto"
