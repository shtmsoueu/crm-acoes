#!/usr/bin/env bash
# ufw (só 22/80/443), fail2ban e atualizações automáticas de segurança.
source "$(dirname "$0")/lib.sh"
exigir_root

DEBIAN_FRONTEND=noninteractive apt-get install -y ufw fail2ban unattended-upgrades

portas_ssh=$(sshd -T | awk '$1=="port" {print $2}' | sort -u)
[ "$portas_ssh" = 22 ] || falhar "o SSH não está só na porta 22 ($portas_ssh): ajuste antes, para não se trancar fora"

avisar "Regras atuais do ufw"
ufw show added || true
if ufw show added | grep '^ufw ' | grep -Evq '^ufw allow (22|80|443)/tcp$'; then
  echo "Há regras além de 22, 80 e 443. Este script não apaga regras: revise-as (ufw status numbered)."
  confirmar "Continuar mesmo assim?"
fi
if command -v docker >/dev/null && docker ps --format '{{.Ports}}' 2>/dev/null | grep -Eq '(0\.0\.0\.0|\[::\]):'; then
  echo "ATENÇÃO: há contêiner Docker com porta publicada. O Docker ignora o ufw."
  confirmar "Continuar mesmo assim?"
fi

ufw default deny incoming
ufw default allow outgoing
for porta in 22 80 443; do ufw allow "$porta/tcp"; done
ufw --force enable
ufw status verbose

install -m 644 "$PASTA_DEPLOY/config/fail2ban.local" /etc/fail2ban/jail.d/crm-acoes.local
systemctl enable fail2ban
systemctl restart fail2ban

install -m 644 "$PASTA_DEPLOY/config/apt-auto.conf" /etc/apt/apt.conf.d/20auto-upgrades
systemctl enable --now unattended-upgrades
avisar "Firewall, fail2ban e atualizações automáticas ativos"
