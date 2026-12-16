# Installare Hub Evento su un VPS

Server: Ubuntu 24.04, accesso root. Serve un dominio (es. `hub.esempio.it`) con un record `A` che punta all'IP del VPS.

## 1. Installazione (una volta)
```
apt-get update && apt-get install -y git
git clone --depth 1 https://github.com/Mirkoori/VisionSistemi.git /root/hub-setup
cd /root/hub-setup/deploy
HUB_DOMAIN=hub.esempio.it bash install.sh
```
Alla fine stampa il **PIN staff**: annotalo. Si può cambiare dall'hub (Impostazioni) o in `/opt/hub-evento/.env`.

Indirizzi: `/` hub · `/timer/` Palco Timer · `/rider/` Rider Evento · `/cavalieri/` PPT Cavalieri.

## 2. Portare i dati dal vecchio backend (Supabase)
```
systemctl stop hub-evento
cd /opt/hub-evento/src
node scripts/migrate-from-supabase.mjs https://dbstgkxqnzbaxxxdgqum.supabase.co/functions/v1/hub-evento IL_PIN_STAFF_VECCHIO --dest /opt/hub-evento/data --dry   # prova
node scripts/migrate-from-supabase.mjs https://dbstgkxqnzbaxxxdgqum.supabase.co/functions/v1/hub-evento IL_PIN_STAFF_VECCHIO --dest /opt/hub-evento/data
chown -R hub:hub /opt/hub-evento/data
systemctl start hub-evento
```
Copia eventi (con link e PIN invariati), contatti, tecnici e file. Si può rilanciare: salta quello che c'è già.
Il calendario va ricollegato a mano (indirizzo iCal segreto) dal wallet Calendario.

## 3. Aggiornare
```
bash /opt/hub-evento/src/deploy/update.sh
```

## Backup
Ogni notte alle 3:30 in `/opt/hub-backup` (14 giorni). Per una copia fuori server aggiungi `OFFSITE=utente@altro-server:/percorso` in `/opt/hub-evento/.env`.

## Dopo il passaggio
Sulle pagine pubbliche (GitHub Pages) l'indirizzo del backend punta ancora a Supabase. Quando il VPS funziona, si cambia con `node scripts/build-pages.mjs https://hub.esempio.it/api` oppure si usa direttamente `https://hub.esempio.it/`, che serve già le pagine.
