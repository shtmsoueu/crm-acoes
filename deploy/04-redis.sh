#!/usr/bin/env bash
# Redis só em localhost, com senha.
source "$(dirname "$0")/lib.sh"
exigir_root

conf=/etc/redis/crm-acoes.conf
install -d -m 700 "$ETC"

if [ -f "$conf" ]; then
  senha=$(sed -n 's/^requirepass //p' "$conf")
else
  senha=$(openssl rand -hex 24)
fi
[ -n "$senha" ] || falhar "$conf existe sem requirepass"

(
  umask 077
  # Substituição dentro do bash: a senha não aparece na lista de processos.
  modelo=$(<"$PASTA_DEPLOY/config/redis.conf.modelo")
  printf '%s\n' "${modelo//__SENHA__/$senha}" > "$conf"
  echo "REDIS_URL=redis://:$senha@127.0.0.1:6379" > "$ETC/redis.env"
)
chown redis:redis "$conf"
chmod 640 "$conf"
grep -qxF "include $conf" /etc/redis/redis.conf || printf '\ninclude %s\n' "$conf" >> /etc/redis/redis.conf

systemctl enable redis-server
systemctl restart redis-server

for _ in $(seq 1 20); do
  [ "$(REDISCLI_AUTH=$senha redis-cli -h 127.0.0.1 ping 2>/dev/null)" = PONG ] && break
  sleep 0.5
done
[ "$(REDISCLI_AUTH=$senha redis-cli -h 127.0.0.1 ping)" = PONG ] || falhar "Redis não respondeu"
redis-cli -h 127.0.0.1 ping 2>&1 | grep -q NOAUTH || falhar "Redis aceita comandos sem senha"
if ss -ltnH 'sport = :6379' | awk '{print $4}' | grep -Evq '^(127\.0\.0\.1|\[::1\]):'; then
  falhar "Redis está escutando fora do localhost"
fi
avisar "Redis pronto (localhost, com senha)"
