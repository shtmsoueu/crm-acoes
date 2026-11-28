#!/usr/bin/env bash
# Backup diário (timer do systemd) e um primeiro backup para provar que funciona.
source "$(dirname "$0")/lib.sh"
exigir_root

install -d -m 700 -o postgres -g postgres "$BACKUPS"
install -m 755 "$PASTA_DEPLOY/bin/crm-backup" /usr/local/sbin/crm-backup
install -m 644 "$PASTA_DEPLOY/systemd/crm-backup.service" "$PASTA_DEPLOY/systemd/crm-backup.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now crm-backup.timer
systemctl start crm-backup.service
ls -lh "$BACKUPS"
