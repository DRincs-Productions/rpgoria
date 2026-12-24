# Handoff 002 — Implementazione del movimento

Prima implementazione delle API 1–198 di [001](001-initial-implementation.md). Qui ci sono le decisioni prese dove il
primo documento lasciava dei buchi: sono di Claude, su delega dell'utente, e si possono cambiare.

## Verifiche sulle librerie

- **Nessuna modifica a Pixi'VN o NQTR è stata necessaria.**
- Errori (API 38–40): `GameUnifier.runOnError(error, {})`, quindi arrivano a `Game.addOnError`.
- `canvas.layers.add` (API 91) non dà errore se l'ID esiste già: lo fa Rpgoria.
- `canvas.export()` salva solo il game layer (API 95): i layer di Rpgoria si salvano con gli hook di `Game`.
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
- **API 211 — Tastiera.** `movement.bindKeyboard`: frecce, WASD, Shift per correre. Si ferma se la pagina perde il
  focus e ignora i tasti mentre si scrive in un campo.
- **API 212 — Dialoghi.** `movement.lock` / `unlock`, `movement.face`. Un `moveTo` interrotto riprende dopo lo sblocco.
- **API 213 — Pareggio diagonale (API 31).** Vince l'asse precedente se compatibile, altrimenti quello orizzontale.
- **API 214 — Incontri.** Un gestore di `characterEncounter` può restituire `{ block }`; vince l'ultima decisione.
- **API 215 — Layer nei salvataggi.** I layer assenti dal salvataggio vengono rimossi, quelli esistenti riutilizzati.
  `Game.clear` li svuota.
- **API 216 — Tiled.** Entry separata `@drincs/rpgoria/tiled`. Muri con la proprietà booleana `collides`.
- **API 217 — Scrolloria.** Include Rpgoria nel bundle e ha una propria API con la sola `x`. **Nessun salto**, per
  decisione dell'utente. I personaggi si attraversano se non sono `solid`. La telecamera è solo in Scrolloria.

## Limiti noti

- Una modifica alla priorità o a `disabled` di un commitment, senza cambio di ora, richiede `routine.refresh()`.
- Modificare la modalità grid/free richiede un nuovo `rpgoria.init`, che ferma tutti.
- Rpgoria non è ancora su npm: Scrolloria la usa con `file:../rpgoria`, quindi la sua CI funzionerà solo dopo la
  pubblicazione e la sostituzione con un numero di versione.
