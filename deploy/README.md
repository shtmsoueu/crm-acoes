# Deploy de TESTE no mesmo servidor do desenvolvimento

Ambiente de teste em Ubuntu 26.04, ao lado do desenvolvimento e separado dele.
**Só para dados fictícios** (veja "Antes de usar dados reais").

| | Desenvolvimento | Teste |
|---|---|---|
| Código | `~/crm-acoes` | `/opt/crm-acoes/app` (usuário `crm`) |
| PostgreSQL | cluster `18/main`, porta 5432, banco `crm_acoes` | cluster `18/crmteste`, porta 5433, banco `crm_acoes_teste` |
| Papéis | `postgres`, `crm_app` | `crm_teste_migracao`, `crm_teste_app` |
| Web / API | 3000 / 3001 | `127.0.0.1:4000` / `127.0.0.1:4001` |
| Fila | memória | Redis em localhost, com senha |
| Público | túnel SSH | `https://app.<domínio>` (só o web, com usuário e senha) |

**Por que um cluster separado:** no PostgreSQL, papéis valem para o cluster inteiro, e as migrations dão
permissões aos papéis `crm_app` e `crm_auth`. No cluster do desenvolvimento, o papel do teste alcançaria o
banco `crm_acoes`. Além disso, o `pnpm test` do desenvolvimento **apaga e recria** um banco chamado
`crm_acoes_teste` no cluster 5432; no 5433 os testes não chegam.

No cluster de teste, `crm_app` e `crm_auth` existem como papéis sem login. `crm_teste_app` herda de `crm_app`
(sem superusuário e sem `BYPASSRLS`); `crm_teste_migracao` é o dono do banco e herda de `crm_auth`.

## Antes de começar

- Esta pasta precisa estar **na `main`**: o servidor faz pull da `main`, e a API só respeita `HOST` a partir daqui.
- Um usuário com `sudo` e acesso por chave SSH; o console do provedor da VPS à mão.
- Registro DNS `app.<domínio>` (A, e AAAA se houver IPv6) apontando para o servidor.
- Acesso ao GitHub para cadastrar a deploy key (somente leitura).
- Se o provedor tiver firewall próprio, liberar nele as portas 22, 80 e 443.

## Instalação

Rode do checkout de desenvolvimento, nesta ordem. Cada script para no primeiro erro e pode ser repetido.

```bash
cd ~/crm-acoes && git switch main && git pull
sudo bash deploy/01-pacotes.sh     # pacotes, Node 24 e pnpm em /opt/crm-acoes
sudo bash deploy/02-usuario.sh     # usuário crm, deploy key e clone (pede confirmação)
sudo bash deploy/03-banco.sh       # cluster 5433, banco e papéis
sudo bash deploy/04-redis.sh       # Redis em localhost com senha
sudo bash deploy/05-ambiente.sh    # /etc/crm-acoes/*.env (gera os segredos)
sudo bash deploy/06-servicos.sh    # systemd, crm-deploy e primeiro deploy
sudo bash deploy/07-https.sh       # pergunta o domínio, confere o DNS, Caddy + certificado
sudo bash deploy/08-backup.sh      # backup diário, retenção de 7 dias
sudo bash deploy/09-firewall.sh    # ufw 22/80/443, fail2ban, atualizações automáticas
sudo bash deploy/10-ssh.sh         # SSH só por chave e sem root (por último)
```

O `10-ssh.sh` exige um login por chave já registrado, pede que você tenha testado o `sudo` e desfaz a
mudança se você não confirmar em 5 minutos que uma nova sessão funciona.

Depois do `09-firewall.sh`, as portas do desenvolvimento deixam de ser alcançáveis de fora. O túnel SSH
continua funcionando.

## Dia a dia

```bash
sudo crm-deploy                                       # atualiza para a main
systemctl status crm-web crm-api crm-worker
sudo journalctl -u crm-api -f
sudo ls -t /var/lib/crm-acoes/caixa-saida | head      # e-mails (confirmação de cadastro, senha)
sudo ls -lh /var/backups/crm-acoes
```

O `crm-deploy` faz pull (só fast-forward), `pnpm install`, build pelo turbo, backup, migrations, restart e
health check (web → API → banco, portas só em `127.0.0.1`, serviços ativos). O build acontece no lugar: o
site pode falhar por cerca de um minuto durante o deploy.

**Se o health check falhar,** o script mostra o log e os commits atual e anterior; **não há rollback
automático**. Para voltar, reverta na `main` (`git revert`) e rode `sudo crm-deploy`. Migrations não são
desfeitas.

Se um commit mudar `deploy/systemd/`, `deploy/bin/` ou `deploy/config/`, atualize o checkout e rode de novo o
script correspondente: o `crm-deploy` não se reinstala.

Migration que cria função `SECURITY DEFINER` com dono `crm_auth` concede e revoga sozinha o `CREATE` no
schema para esse papel (a `0006` faz isso). Funciona aqui porque `crm_teste_migracao` é o dono do banco.

A partir da Fase 1c, o worker executa snapshot, qualidade do lote, exportação de mailing e retorno. Por isso
ele lê o `api.env` (banco, chaves e pasta de arquivos) além do `worker.env`, e a API passa a exigir
`REDIS_URL`. Quem já rodou o `05-ambiente.sh` antes deve rodá-lo de novo (só acrescenta o que falta) e
reinstalar as units com o `06-servicos.sh`.

## Atualizações

As atualizações automáticas cobrem os pacotes de segurança do Ubuntu. **Não cobrem** o Node (rode de novo o
`01-pacotes.sh` e reinicie os serviços) nem o Caddy (`sudo apt-get update && sudo apt-get install --only-upgrade caddy`).
Reinício automático do servidor não é ligado: confira `/var/run/reboot-required`.

## Backup e restauração

Diário, por volta de 03:15 no horário do servidor, em `/var/backups/crm-acoes`, com retenção de 7 dias.
Limitações: fica **no mesmo disco**; não inclui os arquivos enviados (`/var/lib/crm-acoes`) nem as chaves
(`/etc/crm-acoes`). Guarde uma cópia das chaves fora do servidor.

Restaurar **sobre o banco de teste** (apaga o conteúdo atual):

```bash
sudo systemctl stop crm-web crm-api crm-worker
sudo -u postgres pg_restore -p 5433 -d crm_acoes_teste --clean --if-exists --exit-on-error /var/backups/crm-acoes/<arquivo>.dump
sudo systemctl start crm-api crm-worker crm-web
```

## Antes de usar dados reais

Este ambiente **não** está pronto para dados reais de leads. Pré-requisitos:

1. **Rate limit em Redis.** Hoje o limitador de login, cadastro e recuperação é em memória
   (`LimitadorMemoria`): zera a cada restart e não vale entre instâncias.
2. **Fila só com Redis.** Nenhum caminho de produção pode depender da fila em memória; jobs precisam
   sobreviver a restart. A partir da Fase 1c, o estado dos jobs fica no banco e a API e o worker exigem
   `REDIS_URL` em produção; falta medir a recuperação com o Redis fora do ar.
3. **Arquivos em armazenamento cifrado.** Hoje os uploads são cifrados pela aplicação, mas ficam no disco
   local, sem cópia; a caixa de saída de e-mail fica em **texto puro**, com links de acesso.

Também pendentes para produção: provedor real de e-mail, backup fora do servidor (com as chaves guardadas à
parte) e servidor separado do desenvolvimento (quem tem `sudo` aqui lê os segredos do teste).

O site inteiro fica atrás de **basic auth** no Caddy (usuário e senha gerados no servidor pelo
`07-https.sh`, em `/etc/crm-acoes/basic-auth.env`; veja com `sudo cat`). Para trocar a senha, apague esse
arquivo e rode o `07-https.sh` de novo. O basic auth é só uma cerca para o teste: não substitui o login da
aplicação nem os pré-requisitos acima.

## Segredos

Nenhum IP, domínio, senha ou chave do ambiente é versionado. Senhas e chaves são geradas no servidor em
`/etc/crm-acoes/` (root, 600) e em `/etc/redis/crm-acoes.conf`. O Caddyfile guarda só o hash bcrypt da senha do basic auth. O domínio é perguntado pelo `07-https.sh`.
