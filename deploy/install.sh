#!/usr/bin/env bash
# Installazione di Hub Evento su un VPS Ubuntu 24.04 appena creato.
# Uso (come root):  HUB_DOMAIN=hub.esempio.it TIMER_DOMAIN=timer.esempio.it bash install.sh
# Si può rilanciare senza danni: non cancella mai la cartella data/.
set -euo pipefail

: "${HUB_DOMAIN:?Imposta HUB_DOMAIN (es. hub.esempio.it)}"
TIMER_DOMAIN="${TIMER_DOMAIN:-}"
REPO_HUB="${REPO_HUB:-https://github.com/Mirkoori/VisionSistemi.git}"
REPO_TIMER="${REPO_TIMER:-https://github.com/Mirkoori/Timer.git}"
REPO_RIDER="${REPO_RIDER:-https://github.com/Mirkoori/Rider_evento.git}"
REPO_CAVALIERI="${REPO_CAVALIERI:-https://github.com/Mirkoori/pptcavalieri.git}"
BASE=/opt/hub-evento
[ "$(id -u)" = 0 ] || { echo "Esegui come root (sudo)."; exit 1; }

echo "== Pacchetti di base"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git rsync ufw unattended-upgrades ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https

echo "== Node.js 22 LTS"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "== Caddy (HTTPS automatico)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi

echo "== Utente e cartelle"
id hub >/dev/null 2>&1 || useradd --system --home "$BASE" --shell /usr/sbin/nologin hub
mkdir -p "$BASE" "$BASE/data/uploads" "$BASE/apps" "$BASE/downloads" /opt/hub-backup

clone() { # nome url
  if [ -d "$BASE/$1/.git" ]; then git -C "$BASE/$1" pull --ff-only; else git clone --depth 1 "$2" "$BASE/$1"; fi
}
echo "== Codice"
clone src "$REPO_HUB"
clone apps/rider "$REPO_RIDER"
clone apps/cavalieri "$REPO_CAVALIERI"
[ -n "$TIMER_DOMAIN" ] && clone timer "$REPO_TIMER"

echo "== Dipendenze"
(cd "$BASE/src" && npm ci --omit=dev)
[ -n "$TIMER_DOMAIN" ] && (cd "$BASE/timer" && npm ci --omit=dev)

echo "== Configurazione (.env)"
if [ ! -f "$BASE/.env" ]; then
  PIN="${ADMIN_PIN:-$(head -c 9 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 10)}"
  cat > "$BASE/.env" <<ENV
PORT=3000
ADMIN_PIN=$PIN
TRUST_PROXY=1
MAX_FILE_MB=3072
EVENT_QUOTA_MB=8192
RETENTION_DAYS=30
ENV
  echo ">> PIN staff generato: $PIN   (è in $BASE/.env, cambialo lì se vuoi)"
fi
chmod 600 "$BASE/.env"

# i dati stanno fuori dal codice: src/data -> ../data
ln -sfn "$BASE/data" "$BASE/src/data"
chown -R hub:hub "$BASE/data"

echo "== Servizi systemd"
cp "$BASE/src/deploy/hub-evento.service" /etc/systemd/system/hub-evento.service
systemctl daemon-reload
systemctl enable --now hub-evento
if [ -n "$TIMER_DOMAIN" ]; then
  cp "$BASE/src/deploy/palco-timer.service" /etc/systemd/system/palco-timer.service
  mkdir -p "$BASE/timer/data" && chown -R hub:hub "$BASE/timer/data"
  systemctl enable --now palco-timer
fi

echo "== Caddy"
sed -e "s/__HUB_DOMAIN__/$HUB_DOMAIN/g" "$BASE/src/deploy/Caddyfile" > /etc/caddy/Caddyfile
if [ -n "$TIMER_DOMAIN" ]; then
  sed -e "s/__TIMER_DOMAIN__/$TIMER_DOMAIN/g" "$BASE/src/deploy/Caddyfile.timer" >> /etc/caddy/Caddyfile
fi
systemctl reload caddy || systemctl restart caddy

echo "== Firewall (solo SSH, HTTP, HTTPS) e aggiornamenti di sicurezza automatici"
ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
ufw --force enable
dpkg-reconfigure -f noninteractive unattended-upgrades

echo "== Backup notturno"
install -m 755 "$BASE/src/deploy/backup.sh" /usr/local/bin/hub-backup
echo "30 3 * * * root /usr/local/bin/hub-backup" > /etc/cron.d/hub-backup

echo; echo "Fatto. Controlla: https://$HUB_DOMAIN/  (il certificato può metterci un minuto)"
