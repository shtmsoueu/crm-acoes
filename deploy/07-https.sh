#!/usr/bin/env bash
# Pergunta o domínio, confere o DNS e só então instala/configura o Caddy (que pede o certificado).
source "$(dirname "$0")/lib.sh"
exigir_root

curl -fsS -o /dev/null http://127.0.0.1:4000/api/health || falhar "o web não está saudável em 127.0.0.1:4000 (06-servicos.sh)"

read -r -p "Domínio base (o site será app.<domínio>): " dominio
dominio=${dominio,,}
[[ "$dominio" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || falhar "domínio inválido"
[[ "$dominio" != app.* ]] || falhar "informe o domínio sem o 'app.'"
host=app.$dominio

avisar "Conferindo o DNS de $host"
# Consulta um resolvedor público, para não ser enganado por /etc/hosts ou cache local.
consultar() { dig +short "$1" "$host" @one.one.one.one | { grep -E "$2" || true; }; }
registros=$( { consultar A '^[0-9.]+$'; consultar AAAA '^[0-9a-fA-F:]+$'; } )
[ -n "$registros" ] || falhar "$host não tem registro A nem AAAA. Crie o registro e espere propagar."
# Endereços deste servidor. Se ele estiver atrás de NAT, informe IP_PUBLICO=... ao chamar.
meus=$( { ip -o addr show scope global | awk '{print $4}' | cut -d/ -f1; echo "${IP_PUBLICO:-}"; } )
while read -r ip_dns; do
  grep -qxF "$ip_dns" <<< "$meus" || falhar "$host aponta para $ip_dns, que não é deste servidor (vale para A e AAAA)."
done <<< "$registros"
echo "DNS confere."

if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then
  ufw allow 80/tcp
  ufw allow 443/tcp
fi

if ! command -v caddy >/dev/null; then
  avisar "Instalando o Caddy pelo repositório oficial"
  DEBIAN_FRONTEND=noninteractive apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y caddy
fi

avisar "Usuário e senha do basic auth"
# Gerados uma vez e guardados em $ETC (root, 600). Rodar de novo reaproveita.
credencial=$ETC/basic-auth.env
if [ ! -f "$credencial" ]; then
  ( umask 077; printf 'BASIC_AUTH_USUARIO=teste\nBASIC_AUTH_SENHA=%s\n' "$(openssl rand -hex 16)" > "$credencial" )
fi
usuario_ba=$(sed -n 's/^BASIC_AUTH_USUARIO=//p' "$credencial")
senha_ba=$(sed -n 's/^BASIC_AUTH_SENHA=//p' "$credencial")
[ -n "$usuario_ba" ] && [ -n "$senha_ba" ] || falhar "$credencial incompleto"
# A senha vai pela entrada padrão, para não aparecer na lista de processos.
hash_ba=$(printf '%s\n' "$senha_ba" | caddy hash-password)
[[ "$hash_ba" == '$2'* ]] || falhar "caddy hash-password não devolveu um hash bcrypt"

novo=$(mktemp)
modelo=$(<"$PASTA_DEPLOY/config/Caddyfile.modelo")
modelo=${modelo//__HOST__/$host}
modelo=${modelo//__USUARIO__/$usuario_ba}
printf '%s\n' "${modelo//__HASH__/$hash_ba}" > "$novo"
chmod 644 "$novo"
caddy validate --adapter caddyfile --config "$novo"
[ -f /etc/caddy/Caddyfile ] && cp -a /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.anterior-$(date +%Y%m%d-%H%M%S)"
install -m 644 "$novo" /etc/caddy/Caddyfile
rm -f "$novo"

# Links de e-mail passam a usar o endereço público.
sed -i "s|^WEB_URL=.*|WEB_URL=https://$host|" "$ETC/api.env"
systemctl restart crm-api
systemctl enable caddy
systemctl reload-or-restart caddy

avisar "Esperando o certificado e o HTTPS"
for _ in $(seq 1 45); do
  # Credencial pelo -K (entrada padrão), não pela linha de comando.
  if printf 'user = "%s:%s"\n' "$usuario_ba" "$senha_ba" | curl -K - -fsS -o /dev/null "https://$host/api/health"; then
    sem_senha=$(curl -s -o /dev/null -w '%{http_code}' "https://$host/api/health")
    [ "$sem_senha" = 401 ] || falhar "sem usuário e senha o site respondeu $sem_senha (esperado 401)"
    avisar "No ar: https://$host (protegido por usuário e senha)"
    echo "Usuário e senha: sudo cat $credencial"
    exit 0
  fi
  sleep 2
done
falhar "HTTPS não respondeu. Veja: journalctl -u caddy -n 50"
