# Funções e caminhos comuns aos scripts de deploy. Não execute: é carregado com `source`.
# Nada aqui é segredo: senhas e chaves são geradas no servidor e ficam em /etc/crm-acoes/.
set -euo pipefail
umask 022

PASTA_DEPLOY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

RAIZ=/opt/crm-acoes          # root:root
APP=$RAIZ/app                # código (usuário crm)
CASA=$RAIZ/home              # home do usuário crm (deploy key, cache do pnpm)
NODE_DIR=$RAIZ/node          # Node e pnpm do deploy (root)
ETC=/etc/crm-acoes           # EnvironmentFile (root, 600)
DADOS=/var/lib/crm-acoes     # arquivos enviados e caixa de saída
BACKUPS=/var/backups/crm-acoes

# Cluster PostgreSQL SÓ do ambiente de teste. O do desenvolvimento (main, 5432) não é tocado.
PG_VERSAO=18
PG_CLUSTER=crmteste
PG_PORTA=5433
PG_BANCO=crm_acoes_teste

avisar() { printf '\n==> %s\n' "$*"; }
falhar() { printf 'ERRO: %s\n' "$*" >&2; exit 1; }
exigir_root() { [ "$(id -u)" -eq 0 ] || falhar "rode com sudo"; }

confirmar() {
  local resposta
  read -r -p "$1 [digite sim] " resposta
  [ "$resposta" = sim ] || falhar "cancelado"
}

# Executa como crm, com ambiente limpo, a partir de / (o crm não entra no diretório de quem chamou).
como_crm() {
  (cd / && setpriv --reuid=crm --regid=crm --init-groups \
    env -i HOME="$CASA" PATH="$NODE_DIR/bin:/usr/bin:/bin" LANG=C.UTF-8 "$@")
}

psql_teste() { (cd /tmp && runuser -u postgres -- psql -X -q -v ON_ERROR_STOP=1 -p "$PG_PORTA" "$@"); }
