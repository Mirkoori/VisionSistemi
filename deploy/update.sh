#!/usr/bin/env bash
# Aggiorna hub, app e timer all'ultima versione di GitHub. Non tocca data/.
set -euo pipefail
BASE=/opt/hub-vision
hub-vision-backup || true
for d in src apps/rider apps/cavalieri timer; do
  [ -d "$BASE/$d/.git" ] && git -C "$BASE/$d" pull --ff-only
done
(cd "$BASE/src" && npm ci --omit=dev)
[ -d "$BASE/timer/.git" ] && (cd "$BASE/timer" && npm ci --omit=dev)
systemctl restart hub-vision
systemctl is-enabled palco-timer >/dev/null 2>&1 && systemctl restart palco-timer || true
echo "Aggiornato."
