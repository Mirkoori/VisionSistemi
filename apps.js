// Catalogo delle applicazioni. Tre livelli di accesso:
//   public   gratis, le vede chiunque (catalogo pubblico)
//   servizio a richiesta: le attiviamo noi evento per evento e compaiono solo nel link di quell'evento
//   staff    solo per noi
// Lo staff le vede tutte. Per aggiungere un'app basta una riga qui.
// url = dove la apre lo staff (sul server). eventUrl = dove la aprono le agenzie dal link dell'evento: finché non c'è l'accesso per singolo evento
// resta l'indirizzo vecchio (GitHub Pages) per le app a richiesta già pubblicate lì.
// Categorie (i tre "wallet" della pagina Applicazioni): tools = tutto ciò che non è audio/video né creazione musicale; synth = sintesi e creazione musicale; av = audio e video.
export const CATEGORIES = [
  { id: 'tools', name: 'Tools', note: 'Eventi, presentazioni, programmi del service' },
  { id: 'synth', name: 'Synthesizer', note: 'Creazione musicale e sintesi' },
  { id: 'av', name: 'Audio/Video', note: 'Montaggio, regia e prove video' },
];
export const ACCESS_LABEL = { public: 'Gratis · pubblica', servizio: 'A richiesta', staff: 'Solo staff' };

export const APPS = [
  { id: 'rider', category: 'tools', name: 'Rider Evento', note: 'Scheda tecnica e rider per l\'agenzia', url: '/rider/', access: 'public' },
  { id: 'timer', category: 'tools', name: 'Palco Timer', note: 'Timer per sala, relatore e moderatore', url: '/timer/', eventUrl: 'https://mirkoori.github.io/Timer/', access: 'servizio' },
  { id: 'player', category: 'av', name: 'Player Evento', note: 'Regia: materiali, tappi e output su schermi remoti', url: '/tools/player/regia1.html', eventUrl: 'https://mirkoori.github.io/playerevento/regia1.html', access: 'servizio' },
  { id: 'montaggio', category: 'av', name: 'Montaggio', note: 'Unisci, taglia e sostituisci l\'audio dei video senza esportare', url: '/tools/montaggio/', access: 'servizio' },
  { id: 'cavalieri', category: 'tools', name: 'PPT Cavalieri', note: 'Cavalieri elettronici: una slide per relatore dal programma', url: '/cavalieri/', access: 'staff' },
  { id: 'ppt-playlist', category: 'tools', name: 'PPT Playlist', note: 'Windows: apre le presentazioni in sequenza', access: 'staff',
    files: [{ name: 'AVVIA.bat', href: 'tools/ppt-playlist/AVVIA.bat' }, { name: 'PPT-Playlist.ps1', href: 'tools/ppt-playlist/PPT-Playlist.ps1' }],
    help: [
      'Serve Windows con PowerPoint installato.',
      'Scarica i due file qui sotto (AVVIA.bat e PPT-Playlist.ps1) e mettili nella stessa cartella dei file .pptx dell\'evento.',
      'Numera i file nell\'ordine di presentazione: 1 Apertura, 2 Relatore, 10 Chiusura.',
      'Doppio clic su AVVIA.bat: si apre la lista. Prossima (Ctrl+F9) apre la presentazione successiva a schermo intero.',
      'Chiudi corrente (Ctrl+F10). Ctrl+F11 riporta in primo piano la finestra del programma.',
      'Doppio clic su un file della lista: lo apre subito (se il relatore sbaglia ordine).',
      'Attenzione: ogni apertura chiude tutte le finestre di PowerPoint. Non tenere altri file aperti.',
    ] },
  { id: 'test-sync', category: 'av', name: 'Test Sync Video', note: 'Prova la sincronia di due video (es. BrightSign): velocità, deriva e loop', url: '/tools/test-sync-video/', access: 'staff' },
];
export const SERVICE_IDS = APPS.filter((a) => a.access === 'servizio').map((a) => a.id);
const pubApp = ({ id, name, note, url, access }) => ({ id, name, note, url, access });
/** elenco per chi guarda: il pubblico vede solo le gratuite, lo staff tutte (con istruzioni e file) */
// extra = app caricate dallo staff da Impostazioni (stesso formato, con custom: true)
export const appsFor = (staff, extra = []) => { const all = [...APPS, ...extra]; return staff ? all.map((a) => ({ ...a })) : all.filter((a) => a.access === 'public').map(pubApp); };
/** app a richiesta attivate per un evento */
export const eventApps = (ids = [], extra = []) => [...APPS, ...extra].filter((a) => a.access === 'servizio' && ids.includes(a.id)).map((a) => pubApp({ ...a, url: a.eventUrl || a.url }));

// Scheda vetrina di partenza per le app già presenti (bozze: si correggono da Impostazioni → App → Modifica).
// show = compare nella pagina pubblica; le app solo-staff compaiono come vetrina dei servizi, senza indirizzo.
export const SHOWCASE_DEFAULTS = {
  rider: { show: true, featured: true, emoji: '📋', tagline: 'Scheda tecnica e rider del tuo evento, pronti da condividere', description: 'Compili in pochi minuti la scheda tecnica dell\'evento e ottieni un rider chiaro da mandare al service e ai fornitori. Così tutti partono dalle stesse informazioni e in sala non ci sono sorprese.', highlights: ['Gratis, senza registrazione', 'Pensato per le agenzie eventi', 'Un solo documento per tutti i fornitori'] },
  timer: { show: true, featured: true, emoji: '⏱️', tagline: 'Timer per sala, relatore e moderatore', description: 'Un timer di palco che il relatore vede sullo schermo e il moderatore controlla dal suo dispositivo. Tempi chiari, nessuno sfora, il programma resta in ordine. Si attiva su richiesta dentro il link del tuo evento.', highlights: ['Si controlla da telefono o computer', 'Un timer per ogni sala', 'Attivato da noi per il tuo evento'] },
  player: { show: true, featured: false, emoji: '🎬', tagline: 'Regia: materiali, tappi e output su più schermi', description: 'Gestisce i materiali dell\'evento (video, immagini, slide) e li manda sugli schermi giusti, anche a distanza. Una regia semplice per far girare il programma senza intoppi. Si attiva su richiesta.', highlights: ['Materiali sempre in ordine', 'Output su schermi remoti', 'Attivato da noi per il tuo evento'] },
  montaggio: { show: true, featured: false, emoji: '✂️', tagline: 'Unisci, taglia e cambia l\'audio dei video senza esportare', description: 'Un montaggio veloce direttamente dal browser: unisci più clip, taglia e sostituisci l\'audio senza ricodificare e senza lunghe esportazioni. Utile quando serve un video pronto in pochi minuti.', highlights: ['Nessuna ricodifica, nessuna attesa', 'Unisci, taglia, sostituisci l\'audio', 'Si usa dal browser'] },
  cavalieri: { show: true, featured: false, emoji: '🪪', tagline: 'Cavalieri elettronici: una slide per ogni relatore', description: 'Crea in automatico una slide per ogni relatore partendo dal programma dell\'evento. Il nome e il ruolo compaiono sul palco in modo ordinato e coerente. Fa parte del servizio che offriamo ai nostri eventi.', highlights: ['Una slide per relatore dal programma', 'Grafica coerente per tutto l\'evento', 'Compreso nel nostro servizio'] },
  'ppt-playlist': { show: false, featured: false, emoji: '▶️', tagline: 'Apre le presentazioni in sequenza', description: 'Strumento interno del service: apre le presentazioni PowerPoint nell\'ordine giusto, una dopo l\'altra.', highlights: [] },
  'test-sync': { show: false, featured: false, emoji: '🧪', tagline: 'Prova la sincronia di due video', description: 'Strumento interno del service per verificare velocità, deriva e loop di due video sincronizzati.', highlights: [] },
};
