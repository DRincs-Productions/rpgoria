# Handoff 002 — Implementazione del movimento

Prima implementazione delle API 1–198 di [001](001-initial-implementation.md). Qui ci sono le decisioni prese dove il
primo documento lasciava dei buchi: sono di Claude, su delega dell'utente, e si possono cambiare.

## Verifiche sulle librerie

- **Nessuna modifica a Pixi'VN o NQTR è stata necessaria.**
- Errori (API 38–40): `GameUnifier.runOnError(error, {})`, quindi arrivano a `Game.addOnError`.
- `canvas.layers.add` (API 91) non dà errore se l'ID esiste già: lo fa Rpgoria.
- `canvas.export()` salva solo il game layer (API 95): lo stato di Rpgoria si salva con gli hook di `Game`.
- NQTR non ha eventi: ora e Room si confrontano a ogni aggiornamento.
- I commitment NQTR hanno la Room, mai le coordinate.

## Decisioni

- **API 199 — Chi è il protagonista.** `rpgoria.init({ player })`. La sua Room è sempre quella corrente di NQTR.
- **API 200 — Coordinate delle routine.** Proprietà `rpg` del commitment (`position`, `spawn`, `path`, `loop`,
  `facing`, `movement`), con la classe pronta `RpgCommitment`. La `position` del personaggio registrato vale solo per il
  protagonista, e solo la prima volta.
- **API 201 — Ingressi.** `entrances` nella mappa della Room: per ID della Room di provenienza, o `default`.
- **API 202 — Modello e view separati.** Nel registro c'è la descrizione del personaggio; la grafica sta nei layer
  `characters`. Dopo un caricamento non restano view vecchie nel registro.
- **API 203 — `isPresent`.** Le view si nascondono da sole se il personaggio non è nella Room corrente.
- **API 204 — Teletrasporto di un NPC in un'altra Room.** Commitment temporaneo NQTR, valido un `defaultTimeSpent`;
  si cambia con `options.schedule` (`{}` = senza scadenza). Ogni teletrasporto sospende il percorso della routine.
- **API 205 — Calcolo del movimento (cambia l'API 120).** Passo proprio sul ticker, non `canvas.animate`, che
  interpola verso un punto fisso e non gestisce collisioni, nuovi percorsi né l'aggiornamento manuale.
- **API 206 — `MovementModel`.** `{ id, speed, ease?, acceleration? }`. `ease` solo in grid e limitato a 0–1;
  `acceleration` solo in free. In free la fermata è immediata.
- **API 207 — Tempo fuori scena.** `routine.secondsPerTimeUnit` (60) converte il tempo NQTR in secondi di cammino. La
  posizione si calcola quando la Room torna visibile.
- **API 208 — Tempo indietro (API 148).** Le attività restano ferme fino all'ultimo istante elaborato;
  `rpgoria.routine.refresh()` le sblocca.
- **API 209 — `moveTo` bloccato da un personaggio.** Attende al massimo 3 secondi, riprovando ogni 0,25, poi va al
  punto più vicino. `unreachable` se nessun punto è più vicino o se il personaggio è assente.
- **API 210 — `setDirection`.** Accetta anche un vettore. `"stop"` non annulla un `moveTo`.
- **API 211 — Tastiera.** Sostituita dall'API 221.
- **API 212 — Dialoghi.** `movement.lock` / `unlock`, `movement.face`. Un `moveTo` interrotto riprende dopo lo sblocco.
- **API 213 — Pareggio diagonale (API 31).** Vince l'asse precedente se compatibile, altrimenti quello orizzontale.
- **API 214 — Incontri.** Un gestore di `characterEncounter` può restituire `{ block }`; vince l'ultima decisione.
- **API 215 — Layer nei salvataggi.** Superata da API 231: i layer non si salvano, e `Game.clear` non li tocca.
- **API 216 — Tiled.** Entry separata `@drincs/rpgoria/tiled`. Muri con la proprietà booleana `collides`.
- **API 217 — Scrolloria.** Include Rpgoria nel bundle e ha una propria API con la sola `x`. **Nessun salto**, per
  decisione dell'utente. I personaggi si attraversano se non sono `solid`. La telecamera è quella di Rpgoria (API 218).

## Seconda parte: telecamera, interazione, comportamenti

Le richieste sono dell'utente; i dettagli sono scelte di Claude e si possono cambiare.

- **API 218 — Telecamera.** `camera` segue la posizione visiva, sta nei limiti della mappa e centra quelle più piccole
  dello schermo. Muove solo i layer creati da Rpgoria (`parallax`, `zoom`). Scrolloria la usa con `camera.axis: "x"`.
- **API 219 — Interazione (utente).** Rpgoria ferma l'NPC e lo gira verso chi interagisce; tutto il resto è del dev.
  L'interazione è salvata, perché di solito si salva durante un dialogo: va chiusa con `interaction.end`.
- **API 220 — Zone e porte.** NQTR ha i commitment `automatic`, che partono con la Room, ma nulla legato a un punto.
  `RpgActivity` è quindi un'attività NQTR con un'area: NQTR decide quando è disponibile, Rpgoria emette
  `activityEntered`, il dev chiama `run`. Nessuna modifica a NQTR.
- **API 221 — Tasti (utente).** La libreria non ascolta nessun tasto. `movement.createControls` riceve `press` e
  `release` da qualsiasi dispositivo e ricorda le direzioni tenute premute.
- **API 222 — Clic (utente).** Lo abilita il dev con `camera.toMap`, `characters.getAt`, `movement.approach` e
  l'opzione `marker` di `moveTo`. Il segnalino sta in un layer del gioco.
- **API 223 — Seguire e inseguire.** Un solo comportamento, `behavior.follow`, con l'evento `targetReached`. Chi segue
  non blocca mai chi è seguito, altrimenti potrebbe chiuderlo in un angolo; poi si sposta di lato.
- **API 224 — Compagno tra le Room.** `betweenRooms` usa il commitment temporaneo dei teletrasporti, senza scadenza.
  Non compare mai sopra una porta, se c'è un'altra cella libera.
- **API 225 — Passeggiata casuale.** `behavior.wander`, o `wander` in un `RpgCommitment` a fine percorso.
- **API 226 — Precedenze.** Un comando del gioco viene prima del comportamento, che poi riprende. Una nuova attività
  NQTR lo termina, tranne che con `betweenRooms`.
- **API 227 — Cambio Room con effetti (utente).** `rpgoria.changeRoom` aspetta `onLeave` e `onEnter`, scritte dal dev.
  `onEnter` parte anche se qualcosa va storto, così lo schermo non resta coperto.
- **API 228 — Zoom (utente).** `camera.zoomTo` e `zoomBy` sono graduali; la rotella la collega il dev. Lo zoom tiene
  fermo il centro dello schermo, anche per gli sfondi in parallasse; in Scrolloria tiene fermo il bordo inferiore,
  dove c'è il terreno. Limiti in `init` (`minZoom`, `maxZoom`): nessuno in Rpgoria, da 1 a 4 in Scrolloria.
- **API 229 — Guardare in su e in giù in Scrolloria (utente).** `"up"` e `"down"` girano il personaggio senza muoverlo;
  mentre cammina hanno la precedenza destra e sinistra. I punti di un percorso, anche in Rpgoria, hanno `facing`.
- **API 230 — Edifici in Scrolloria (utente).** Un edificio è una Room. Porta con `trigger: "up"`, uscita con
  `trigger: "down"`: partono girandosi lì davanti o con il pulsante di interazione. `changeRoom` ha `leaveFacing`.
  Il triangolo dell'uscita è un'immagine del gioco, non della libreria.
- **API 231 — Niente mappa nei salvataggi (utente).** Si salva dove sono i personaggi e cosa stanno facendo, più la
  telecamera. Mappe, layer e immagini sono del gioco, che li crea a ogni avvio: caricare un salvataggio non li tocca.

## Limiti noti

- Una modifica alla priorità o a `disabled` di un commitment, senza cambio di ora, richiede `routine.refresh()`.
- Modificare la modalità grid/free richiede un nuovo `rpgoria.init`, che ferma tutti.
- Rpgoria non è ancora su npm: Scrolloria la usa con `file:../rpgoria`, quindi la sua CI funzionerà solo dopo la
  pubblicazione e la sostituzione con un numero di versione.
