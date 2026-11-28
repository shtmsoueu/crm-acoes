#!/usr/bin/env bash
# Usuário de sistema crm, deploy key SÓ DE LEITURA e clone da main em /opt/crm-acoes/app.
source "$(dirname "$0")/lib.sh"
exigir_root

# A URL vem do remoto do checkout de onde você roda o script; nada fica fixo no repositório.
url=${REPO_URL:-$(git -c safe.directory='*' -C "$PASTA_DEPLOY/.." remote get-url origin)}
case "$url" in
  *@*:*) servidor_git=${url#*@}; servidor_git=${servidor_git%%:*} ;;
  *) falhar "use uma URL SSH (usuario@servidor:dono/repo.git) em REPO_URL" ;;
esac

avisar "Usuário crm"
id crm >/dev/null 2>&1 || useradd --system --user-group --home-dir "$CASA" --shell /usr/sbin/nologin crm
install -d -m 755 "$RAIZ"
install -d -m 700 -o crm -g crm "$CASA" "$CASA/.ssh"
install -d -m 755 -o crm -g crm "$APP"
install -d -m 750 -o crm -g crm "$DADOS" "$DADOS/arquivos" "$DADOS/caixa-saida"

chave=$CASA/.ssh/id_ed25519
[ -f "$chave" ] || como_crm ssh-keygen -q -t ed25519 -N '' -C "crm-deploy@$(hostname)" -f "$chave"

if [ ! -s "$CASA/.ssh/known_hosts" ]; then
  avisar "Chave do servidor Git"
  tmp=$(mktemp)
  ssh-keyscan -t ed25519 "$servidor_git" > "$tmp" 2>/dev/null
  [ -s "$tmp" ] || falhar "ssh-keyscan não respondeu"
  ssh-keygen -lf "$tmp"
  echo "Compare a impressão digital acima com a publicada na documentação oficial do servidor Git."
  confirmar "Confere?"
  install -m 600 -o crm -g crm "$tmp" "$CASA/.ssh/known_hosts"
  rm -f "$tmp"
fi

avisar "Cadastre esta chave como Deploy key do repositório, SEM marcar acesso de escrita:"
cat "$chave.pub"
confirmar "Chave cadastrada?"

if [ ! -d "$APP/.git" ]; then
  avisar "Clonando a main"
  como_crm git clone --branch main "$url" "$APP"
fi
avisar "Código em $APP: $(como_crm git -C "$APP" log -1 --oneline)"
