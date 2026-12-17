# Installare Hub Vision su un VPS

Server: Ubuntu 24.04 o più recente (provato su carta per la 26.04), accesso root. Serve un dominio (es. `hub.esempio.it`) con un record `A` che punta all'IP del VPS.

## 1. Installazione (una volta)
```
apt-get update && apt-get install -y git
git clone --depth 1 https://github.com/Mirkoori/VisionSistemi.git /root/hub-setup
cd /root/hub-setup/deploy
HUB_DOMAIN=hub.esempio.it bash install.sh
```
Alla fine stampa il **PIN staff**: annotalo. Si può cambiare dall'hub (Impostazioni) o in `/opt/hub-vision/.env`.

Indirizzi: `/` hub · `/timer/` Palco Timer · `/rider/` Rider Evento · `/cavalieri/` PPT Cavalieri.

## 2. Portare i dati dal vecchio backend (Supabase)
```
systemctl stop hub-vision
cd /opt/hub-vision/src
node scripts/migrate-from-supabase.mjs https://dbstgkxqnzbaxxxdgqum.supabase.co/functions/v1/hub-evento IL_PIN_STAFF_VECCHIO --dest /opt/hub-vision/data --dry   # prova
node scripts/migrate-from-supabase.mjs https://dbstgkxqnzbaxxxdgqum.supabase.co/functions/v1/hub-evento IL_PIN_STAFF_VECCHIO --dest /opt/hub-vision/data
chown -R hub-vision:hub-vision /opt/hub-vision/data
systemctl start hub-vision
```
Copia eventi (con link e PIN invariati), contatti, tecnici e file. Si può rilanciare: salta quello che c'è già.
Il calendario va ricollegato a mano (indirizzo iCal segreto) dal wallet Calendario.

## 3. Aggiornare
```
bash /opt/hub-vision/src/deploy/update.sh
```

## Backup
Ogni notte alle 3:30 in `/opt/hub-vision-backup` (14 giorni). Per una copia fuori server aggiungi `OFFSITE=utente@altro-server:/percorso` in `/opt/hub-vision/.env`.

## Dopo il passaggio
Sulle pagine pubbliche (GitHub Pages) l'indirizzo del backend punta ancora a Supabase. Quando il VPS funziona, si cambia con `node scripts/build-pages.mjs https://hub.esempio.it/api` oppure si usa direttamente `https://hub.esempio.it/`, che serve già le pagine.

## Cartella SFTP per evento (file grandi, scarico dalla regia)

Per ogni evento il server crea `data/sftp/CODICE/` con le sottocartelle Presentazioni, Video, Musiche, Tappo, Altro:

- i file caricati dalle agenzie compaiono qui con il loro nome vero (collegamento fisico, nessuno spazio doppio);
- un file che metti tu in una sottocartella viene importato nell'evento in circa 30-60 secondi, quando è arrivato per intero (oppure subito con "Controlla la cartella ora" in Materiali, dal link del service);
- se elimini un file dal portale sparisce anche da qui; eliminarlo da qui non lo toglie dal portale.

Come creare l'accesso SFTP riservato (da fare quando si installa, non prima): un utente `hubsftp` nel gruppo `hub-vision`, bloccato nella cartella `data/sftp` (ChrootDirectory + ForceCommand internal-sftp in sshd_config), solo con chiave pubblica, senza shell.
La cartella `data/sftp` non va nel backup: i file veri stanno già in `data/uploads`.

## Accessi dello staff (account, password e verifica in due passaggi)

- All'inizio si entra con `ADMIN_PIN`. In Impostazioni > Account staff si crea il primo account: **da quel momento il PIN non apre più nulla** e si entra solo con nome utente, password (almeno 12 caratteri) e codice dell'app.
- Al primo accesso di ogni account si attiva la verifica (QR da leggere con Google Authenticator o simili) e vengono mostrati 10 codici di recupero, una volta sola.
- Se uno perde il telefono e i codici, l'altro account usa "Azzera verifica" (e "Nuova password" se serve). Se si perdono tutti e due gli account, si ricomincia dal server: cancella `data/accounts.json` e `data/sessions.json` e riavvia, così torna valido il PIN.
- Blocco: dopo 6 errori su un nome utente, 15 minuti di pausa; sessione chiusa dopo 12 ore senza usarla (7 giorni al massimo). Il cookie è `HttpOnly`, `SameSite=Strict` e `Secure` quando il sito è su HTTPS (serve `TRUST_PROXY=1` dietro nginx o Caddy).
- `data/access.log` registra accessi, errori e modifiche agli account (mai password o codici). `data/accounts.json` e `data/sessions.json` hanno permessi 0600 e vanno trattati come segreti.
- Le agenzie e i service con il link dell'evento non usano gli account: restano link segreto + PIN dell'evento.

## nginx (il nostro VPS)

Sul VPS c'è già nginx, quindi `install.sh` non installa Caddy e usa `deploy/nginx-hub.conf` (proxy verso le porte 3000 e 3001, file grandi senza copie temporanee, indirizzo vero del visitatore passato al programma).
- Il sito di prova "Pagina in costruzione" (`/var/www/hub`) usa lo stesso nome `hub.visionsistemi.it`: lo script non lo tocca e avvisa. Si toglie da `sites-enabled` solo al momento del passaggio, d'accordo con chi gestisce il server.
- Il certificato HTTPS si aggiunge con `certbot --nginx -d hub.visionsistemi.it`; poi `TRUST_PROXY=1` nel file `.env`.

## Tre indirizzi, un solo programma

- `hub.…` home dello staff (login con account). `app.…` catalogo pubblico delle app gratuite; `app.…/admin` lo staff vede tutte le app. `eventi.…` area eventi dello staff; i link per le agenzie sono `eventi.…/e/CODICE`.
- Le app sono elencate in `apps.js` con tre livelli: `public` (gratis, nel catalogo), `servizio` (a richiesta: si attivano evento per evento da Eventi > evento > "Servizi attivi" e compaiono solo nel link di quell'evento), `staff` (solo noi). Per aggiungerne una basta una riga.
- Ogni indirizzo ha il suo accesso. Per entrare una volta sola su tutti e tre, imposta `COOKIE_DOMAIN=visionsistemi.it` nel file `.env`: il cookie di accesso vale allora per tutti i sottodomini (comodo, ma ogni sottodominio diventa un punto che deve restare nostro).
- Limite da sapere: Timer, Player Evento e Rider stanno ancora su GitHub Pages, quindi chi conosce l'indirizzo diretto può aprirli anche senza passare dall'evento. Il controllo vale davvero solo quando le app saranno ospitate sul VPS (`/opt/hub-vision/apps`).

## Impostazioni (pagine)

Account e sicurezza (account, password, sessioni aperte, ultimi accessi, "esci da tutti"), Eventi e materiali (giorni di conservazione e limiti), Server e backup (spazio, stato dell'ultima copia letto da `BACKUP_DIR`, di norma `/opt/hub-vision-backup`, e da quanto gira il programma). Una copia più vecchia di 36 ore viene segnata in rosso.

## Porta chiusa dall'esterno

Nel file `.env`, `HOST=127.0.0.1` fa ascoltare il programma solo dall'interno del server: ci arriva soltanto nginx. Senza `HOST` ascolta su tutte le interfacce e dipende dal firewall.
