#!/usr/bin/env bash
# Instala as units e o crm-deploy e faz o primeiro deploy.
source "$(dirname "$0")/lib.sh"
exigir_root

[ -d "$APP/.git" ] || falhar "rode antes o 02-usuario.sh"
[ -f "$ETC/worker.env" ] || falhar "rode antes o 05-ambiente.sh"
for porta in 4000 4001; do
  if ss -ltnH "sport = :$porta" | grep -q . && ! systemctl is-active --quiet crm-api crm-web; then
    falhar "a porta $porta já está em uso"
  fi
done

for u in crm-api crm-worker crm-web; do
  install -m 644 "$PASTA_DEPLOY/systemd/$u.service" "/etc/systemd/system/$u.service"
done
install -m 755 "$PASTA_DEPLOY/bin/crm-deploy" /usr/local/sbin/crm-deploy
systemctl daemon-reload
systemctl enable crm-api crm-worker crm-web
/usr/local/sbin/crm-deploy
