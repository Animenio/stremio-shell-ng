# HelloView 5.0 per Windows x64

Anteprima non firmata del fork di Stremio Desktop. Per Windows 11 x64.
Usa solo contenuti che sei autorizzato a vedere e incorporare.

## Installazione

1. Chiudi Stremio e le altre versioni di HelloView anche dall'area di notifica.
2. Estrai tutto lo ZIP in una cartella nuova e apri **HelloView.exe**. In alternativa,
   usa il Setup e avvia HelloView dal menu Start. Tieni separata l'installazione ufficiale.
3. Se manca [Microsoft Edge WebView2 Evergreen](https://developer.microsoft.com/microsoft-edge/webview2/),
   installalo dal sito Microsoft. Lascia attive le protezioni di Windows.
4. Accedi nell'interfaccia originale di Stremio. In Addon verifica la presenza di
   **Eugenio VixSrc Addon**. Se manca, installalo una volta tramite il manifest
   `https://helloview.onrender.com/manifest.json` nella normale schermata Addon.
5. Apri un titolo o un episodio e scegli **VixSrc (IT)**. Anche se l'addon
   indica «Riproduci nel browser», il player si apre dentro HelloView.
   Premi Play e controlla che il contatore in alto avanzi. Se il triangolo
   resta visibile dopo il primo clic, premi di nuovo Play. Usa i comandi del player
   e **Indietro** per tornare alla scheda. Precedente e Successivo aprono le sorgenti
   dell'episodio adiacente quando i metadati lo consentono.

Se la X nasconde la finestra, per chiudere il processo scegli **Quit** nell'area
di notifica. Il profilo del fork risiede in `%LOCALAPPDATA%\HelloViewDesktop`.
Il server dell'interfaccia richiede la porta locale 11479 libera. In caso di errore
controlla che non sia già aperta un'altra copia. Conserva lo ZIP originale e
verifica SHA256SUMS.txt prima di avviare i file.

## Minutaggio e sincronizzazione

1. Con lo stesso account su due dispositivi, scegli un film non ancora visto e
   riproducilo per alcuni minuti. Controlla che il tempo in alto avanzi. Se non
   arrivano eventi, il client non può registrare il progresso.
2. Metti in pausa, annota il tempo e usa Indietro. Verifica Continua a guardare.
   Esci tramite Quit, riapri HelloView e controlla la ripresa della stessa sorgente.
3. Ripeti su un episodio, ad esempio S02E03. Controlla stagione ed episodio
   prima e dopo la riapertura. Evita la fine del titolo durante la prova.
4. Sul secondo dispositivo aggiorna la libreria e confronta titolo, episodio e posizione
   prima di riprodurre. Il ritorno sullo stesso PC verifica soltanto la persistenza locale.
   Il secondo dispositivo deve avere un client compatibile per incorporare il player.

Nella prova Windows con un film e l'addon reale, la posizione è stata recuperata
sia dopo **Indietro** sia dopo **Alt+F4** dal player in pausa con l'opzione di
uscita alla chiusura attiva. In questo caso la shell attende lo scaricamento
del modello Player prima di terminare. Il tempo mostrato dal provider può
differire di un secondo da quello ricevuto. La prova non copre le serie,
un arresto forzato o la sincronizzazione tra dispositivi.

## Ambito e limiti

La shell usa libmpv per le sorgenti native. L'adattatore accetta solo il manifest
indicato con ID `com.eugenio.vixsrc` e una pagina HTTPS riconosciuta su vixsrc.to.
Non estrae video. Il player incorporato può rifiutare l'accesso o non inviare
eventi. Ricarica riprova la pagina. La ripresa dipende da `startAt` e dagli
eventi documentati su [VixSrc](https://vixsrc.to/). Il provider gestisce audio,
sottotitoli, velocità, pausa e seek, quando disponibili. F funziona con il focus
sulla cornice dell'app. Nel player valgono le sue scorciatoie. Esc esce dal
fullscreen di WebView2. Il fork non impone salti di 10 o 30 secondi.

Il Core conserva l'ultimo video e l'offset del titolo. Non esiste un archivio
separato per ogni episodio. In caso di arresto improvviso si possono perdere
gli ultimi aggiornamenti. La sincronizzazione su più dispositivi richiede
una verifica separata. L'aggiornamento automatico ufficiale
è disattivato. Non vengono registrati protocolli o associazioni di file.

## Note tecniche per la versione 5.0

Il server 4.3 restituiva HTTP 200 senza permesso CORS per l'origine su 11479.
Il codice 1 del Core era `Failed to fetch: Failed to fetch`. La regola aggiunta
richiede il listener UI attivo nello stesso processo, l'origine esatta e una
connessione loopback. Il test di avvio richiede sia la lettura del documento
WebView2 sia lo stato Ready del worker WASM sul server indicato dalla shell.
Non modifica l'endpoint, il parse JSON o le impostazioni del Core.

Nel client desktop la pagina originale dell'addon si apre in un controllo
WebView2 dedicato con profilo `IsolatedPlayer`, separato dalla sessione
Stremio. Il provider rifiutava il riquadro HTML con sandbox. Le protezioni
del browser restano attive. La pagina non riceve le API della shell.
Un ascoltatore in sola lettura accetta gli eventi `PLAYER_EVENT` della pagina
o del suo riquadro diretto della stessa origine. Alcune risposte usano cifre
in formato testo per `video_id`. Il client convalida l'identificativo, i tempi
e la sessione prima di inoltrare i dati al modello Player.

Il bridge inoltra millisecondi a TimeChanged e Seek. PausedChanged, Ended e
Unload lasciano a Stremio il salvataggio, lo stato visto e la sincronizzazione.
Per le serie il Core può azzerare il tempo precedente già alla selezione di
un nuovo episodio. HelloView carica prima la pagina e i metadati. Invia la
richiesta dell'episodio al modello Player al primo tempo positivo convalidato.
Il player nativo conserva il comportamento originale.
Il Core 0.72.0 aggiorna la libreria durante la visione con una cadenza
di 180 secondi, oltre alle azioni di pausa e uscita. Il completamento dipende
dal Core. I file SHELL-SOURCE.txt e web/UPSTREAM-SOURCE.txt identificano
i sorgenti, insieme a THIRD-PARTY.md.
