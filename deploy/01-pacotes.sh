#!/usr/bin/env bash
# Pacotes do sistema, Node 24 (o mesmo da CI) e o pnpm do package.json.
source "$(dirname "$0")/lib.sh"
exigir_root

avisar "Pacotes do Ubuntu"
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y \
  git curl ca-certificates xz-utils openssl openssh-client bind9-dnsutils \
  postgresql-$PG_VERSAO postgresql-common redis-server

avisar "Node 24 em $NODE_DIR (checksum conferido)"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
base=https://nodejs.org/dist/latest-v24.x
cd "$tmp"
curl -fsSLO "$base/SHASUMS256.txt"
arquivo=$(awk '/-linux-x64\.tar\.xz$/ {print $2}' SHASUMS256.txt)
[ -n "$arquivo" ] || falhar "não achei o pacote linux-x64 em $base"
curl -fsSLO "$base/$arquivo"
grep " $arquivo\$" SHASUMS256.txt | sha256sum -c -
install -d -m 755 "$RAIZ"
rm -rf "$NODE_DIR"
install -d -m 755 "$NODE_DIR"
tar -xJf "$arquivo" -C "$NODE_DIR" --strip-components=1 --no-same-owner

versao_pnpm=$(sed -n 's/.*"packageManager": *"pnpm@\([0-9.]*\)".*/\1/p' "$PASTA_DEPLOY/../package.json")
[ -n "$versao_pnpm" ] || falhar "packageManager não encontrado no package.json"
HOME="$tmp" PATH="$NODE_DIR/bin:$PATH" npm install -g "pnpm@$versao_pnpm"

avisar "Pronto: node $("$NODE_DIR/bin/node" -v), pnpm $versao_pnpm"
