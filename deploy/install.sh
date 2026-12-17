#!/usr/bin/env bash
# Installazione di Hub Vision su un VPS Ubuntu (24.04 o più recente; provato su carta per la 26.04).
# Uso (come root):  HUB_DOMAIN=hub.esempio.it bash install.sh
# Si può rilanciare senza danni: non cancella mai la cartella data/.
set -euo pipefail

: "${HUB_DOMAIN:?Imposta HUB_DOMAIN (es. hub.esempio.it)}"
REPO_HUB="${REPO_HUB:-https://github.com/Mirkoori/VisionSistemi.git}"
REPO_TIMER="${REPO_TIMER:-https://github.com/Mirkoori/Timer.git}"
REPO_RIDER="${REPO_RIDER:-https://github.com/Mirkoori/Rider_evento.git}"
REPO_CAVALIERI="${REPO_CAVALIERI:-https://github.com/Mirkoori/pptcavalieri.git}"
BASE=/opt/hub-vision
[ "$(id -u)" = 0 ] || { echo "Esegui come root (sudo)."; exit 1; }

echo "== Pacchetti di base"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git rsync ufw unattended-upgrades ca-certificates

echo "== Node.js e npm (dai pacchetti di Ubuntu: niente script scaricati da internet)"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then apt-get install -y --no-install-recommends nodejs; fi
command -v npm >/dev/null || apt-get install -y --no-install-recommends npm   # senza i pacchetti "consigliati": 360 librerie invece di 570 (niente compilatori)
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
[ "$NODE_MAJOR" -ge 20 ] || { echo "Node.js $NODE_MAJOR è troppo vecchio: serve la 20 o più recente. Mi fermo."; exit 1; }
echo "Node $(node -v), npm $(npm -v)"

USE_NGINX=0; command -v nginx >/dev/null && USE_NGINX=1   # sul nostro VPS c'è già nginx: Caddy andrebbe in conflitto sulle porte 80 e 443
if [ "$USE_NGINX" = 1 ]; then echo "== nginx già presente: non installo Caddy"; else
echo "== Caddy (HTTPS automatico)"
if ! command -v caddy >/dev/null; then
  apt-get install -y gnupg debian-keyring debian-archive-keyring apt-transport-https
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi
fi

echo "== Utente e cartelle"
id hub-vision >/dev/null 2>&1 || useradd --system --home "$BASE" --shell /usr/sbin/nologin hub-vision
mkdir -p "$BASE" "$BASE/data/uploads" "$BASE/apps" "$BASE/downloads" /opt/hub-vision-backup

clone() { # nome url
  if [ -d "$BASE/$1/.git" ]; then git -C "$BASE/$1" pull --ff-only; else git clone --depth 1 "$2" "$BASE/$1"; fi
}
echo "== Codice"
clone src "$REPO_HUB"
clone apps/rider "$REPO_RIDER"
clone apps/cavalieri "$REPO_CAVALIERI"
clone timer "$REPO_TIMER"

echo "== Dipendenze"
(cd "$BASE/src" && npm ci --omit=dev)
(cd "$BASE/timer" && npm ci --omit=dev)

echo "== Configurazione (.env)"
if [ ! -f "$BASE/.env" ]; then
  PIN="${ADMIN_PIN:-$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 16)}"
  cat > "$BASE/.env" <<ENV
PORT=3000
HOST=127.0.0.1
ADMIN_PIN=$PIN
TRUST_PROXY=1
MAX_FILE_MB=3072
EVENT_QUOTA_MB=8192
RETENTION_DAYS=15
ENV
  echo ">> PIN staff generato: $PIN   (è in $BASE/.env, cambialo lì se vuoi)"
fi
chmod 600 "$BASE/.env"

# i dati stanno fuori dal codice: src/data -> ../data
ln -sfn "$BASE/data" "$BASE/src/data"
chown -R hub-vision:hub-vision "$BASE/data"

echo "== Servizi systemd"
cp "$BASE/src/deploy/hub-vision.service" /etc/systemd/system/hub-vision.service
systemctl daemon-reload
systemctl enable --now hub-vision
cp "$BASE/src/deploy/palco-timer.service" /etc/systemd/system/palco-timer.service
mkdir -p "$BASE/timer/data" && chown -R hub-vision:hub-vision "$BASE/timer/data"
systemctl enable --now palco-timer

if [ "$USE_NGINX" = 1 ]; then
  echo "== nginx"
  BASE_DOMAIN="${HUB_DOMAIN#hub.}"
  sed -e "s/__HUB_DOMAIN__/$HUB_DOMAIN/g" -e "s/__BASE_DOMAIN__/$BASE_DOMAIN/g" "$BASE/src/deploy/nginx-hub.conf" > /etc/nginx/sites-available/hub-vision
  if grep -rlE "server_name[^;]*\b$HUB_DOMAIN\b" /etc/nginx/sites-enabled/ 2>/dev/null | grep -v hub-vision >/dev/null; then
    echo "ATTENZIONE: in /etc/nginx/sites-enabled c'è già un sito per $HUB_DOMAIN (la pagina in costruzione)."
    echo "Non lo tocco. Quando sei pronto: rimuovilo da sites-enabled, poi  ln -s /etc/nginx/sites-available/hub-vision /etc/nginx/sites-enabled/  &&  nginx -t && systemctl reload nginx"
  else
    ln -sf /etc/nginx/sites-available/hub-vision /etc/nginx/sites-enabled/hub-vision
    nginx -t && systemctl reload nginx
  fi
  echo "HTTPS: certbot --nginx -d $HUB_DOMAIN -d app.$BASE_DOMAIN -d eventi.$BASE_DOMAIN   (prima crea i record DNS app. ed eventi.; poi imposta TRUST_PROXY=1 in $BASE/.env)"
else
  echo "== Caddy"
  sed -e "s/__HUB_DOMAIN__/$HUB_DOMAIN/g" "$BASE/src/deploy/Caddyfile" > /etc/caddy/Caddyfile
  systemctl reload caddy || systemctl restart caddy
fi

echo "== Firewall e aggiornamenti di sicurezza (se sono già attivi, non li tocco)"
UFW_STATUS="$(ufw status)"
if [[ "$UFW_STATUS" == *"Status: active"* ]]; then
  echo "ufw è già attivo, lascio le regole com'erano:"; echo "$UFW_STATUS"
else
  ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
  ufw --force enable
fi
grep -qs 'Unattended-Upgrade "1"' /etc/apt/apt.conf.d/20auto-upgrades || dpkg-reconfigure -f noninteractive unattended-upgrades

echo "== Backup notturno"
install -m 755 "$BASE/src/deploy/backup.sh" /usr/local/bin/hub-vision-backup
echo "30 3 * * * root /usr/local/bin/hub-vision-backup" > /etc/cron.d/hub-vision-backup

echo; echo "Fatto. Controlla: https://$HUB_DOMAIN/  (il certificato può metterci un minuto)"
