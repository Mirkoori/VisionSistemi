#!/usr/bin/env bash
# Copia dei dati (eventi, contatti, tecnici, materiali). Tiene 14 giorni in /opt/hub-vision-backup.
# Copia fuori server (consigliata): imposta OFFSITE in /opt/hub-vision/.env, es.
#   OFFSITE=utente@altro-server:/percorso/backup     (rsync via SSH con chiave)
set -euo pipefail
umask 077   # le copie contengono gli account (password cifrate e chiavi della verifica): solo il proprietario le legge
BASE=/opt/hub-vision; OUT=/opt/hub-vision-backup; DAY=$(date +%F)
mkdir -p "$OUT/$DAY"
cp -a "$BASE/data/"*.json "$OUT/$DAY/" 2>/dev/null || true
[ -f "$BASE/timer/data/rooms.json" ] && cp -a "$BASE/timer/data/rooms.json" "$OUT/$DAY/timer-rooms.json" || true
# materiali caricati: copia incrementale con hard link (poco spazio)
PREV=$(ls -1d "$OUT"/uploads-* 2>/dev/null | tail -1 || true)
rsync -a ${PREV:+--link-dest="$PREV"} "$BASE/data/uploads/" "$OUT/uploads-$DAY/" 2>/dev/null || true
# app caricate dallo staff (Impostazioni → App)
rsync -a --delete "$BASE/data/apps/" "$OUT/$DAY/apps/" 2>/dev/null || true
rsync -a --delete "$BASE/data/showcase/" "$OUT/$DAY/showcase/" 2>/dev/null || true
[ -f "$BASE/data/showcase.json" ] && cp -p "$BASE/data/showcase.json" "$OUT/$DAY/" || true
find "$OUT" -maxdepth 1 -mtime +14 -exec rm -rf {} + 2>/dev/null || true
OFFSITE=$(grep -E '^OFFSITE=' "$BASE/.env" 2>/dev/null | cut -d= -f2- || true)
[ -n "$OFFSITE" ] && rsync -a --delete -e "ssh -o BatchMode=yes" "$OUT/" "$OFFSITE/" || true
echo "Backup $DAY ok"
