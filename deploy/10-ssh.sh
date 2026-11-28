#!/usr/bin/env bash
# SSH só por chave e sem root. Só age depois de provar que o seu usuário entra por chave e usa sudo,
# e desfaz sozinho se você não confirmar em 5 minutos que uma NOVA sessão funciona.
source "$(dirname "$0")/lib.sh"
exigir_root

usuario=${SUDO_USER:-}
[ -n "$usuario" ] && [ "$usuario" != root ] || falhar "entre como o usuário de desenvolvimento e rode com sudo (não como root)"
id -nG "$usuario" | tr ' ' '\n' | grep -qx sudo || falhar "$usuario não está no grupo sudo"
casa=$(getent passwd "$usuario" | cut -d: -f6)
ssh-keygen -lf "$casa/.ssh/authorized_keys" >/dev/null 2>&1 || falhar "$usuario não tem chave válida em authorized_keys"
# (sem grep -q: com pipefail, ele encerraria o journalctl antes da hora e daria falso negativo)
journalctl -u ssh --no-pager 2>/dev/null | grep "Accepted publickey for $usuario " >/dev/null \
  || falhar "não há registro de login por chave de $usuario. Entre por chave e rode de novo."

destino=/etc/ssh/sshd_config.d/00-crm-endurecimento.conf
[ -f "$destino" ] && falhar "o endurecimento já está aplicado ($destino)"

echo "Antes de continuar: tenha o console do provedor da VPS à mão e mantenha ESTA sessão aberta."
confirmar "Você já testou, em outra sessão, entrar como $usuario por chave e rodar sudo?"

recarregar() { systemctl try-reload-or-restart ssh.service; }
desfazer() {
  rm -f "$destino"
  recarregar
  echo "Configuração do SSH desfeita." >&2
}

mkdir -p /run/sshd
trap desfazer EXIT
trap 'exit 1' INT TERM HUP
install -m 644 "$PASTA_DEPLOY/config/sshd.conf" "$destino"
sshd -t
efetivo=$(sshd -T)
for regra in "passwordauthentication no" "kbdinteractiveauthentication no" "permitrootlogin no" "pubkeyauthentication yes"; do
  grep -qx "$regra" <<< "$efetivo" || falhar "regra não ficou efetiva: $regra"
done
recarregar

echo
echo "AGORA, sem fechar esta sessão: abra uma NOVA conexão SSH como $usuario e rode 'sudo -v'."
resposta=
read -r -t 300 -p "Funcionou? [digite sim em até 5 minutos] " resposta || true
[ "$resposta" = sim ] || falhar "sem confirmação"
trap - EXIT INT TERM HUP
avisar "SSH só por chave; login de root desativado"
