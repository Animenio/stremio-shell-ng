# HelloView TV 6.0 · Anteprima 4

Client autonomo per Android TV e Google TV. L'APK include l'interfaccia di Stremio Web, il Core WebAssembly e l'adattatore per Eugenio VixSrc Addon. Per le pagine compatibili il televisore contatta direttamente Stremio, l'addon e il provider via Internet. Il PC può essere spento. Utilizza solo contenuti che sei autorizzato a riprodurre e incorporare.

## Compatibilità

- Android TV e Google TV da Android 9 (API 28). Occorre una versione aggiornata di Android System WebView capace di eseguire il Core e i messaggi con vincoli di origine. Un sistema vecchio può avere un browser incompatibile anche se accetta il pacchetto.
- Lo stesso APK è destinato alle Fire TV Stick con [Fire OS 7 o successivo basato su Android](https://developer.amazon.com/docs/fire-tv/fire-os-overview). Su [Vega OS](https://developer.amazon.com/apps-and-games/sdks) serve un porting diverso. La compatibilità di ogni modello va verificata sul dispositivo.
- La 6.0 TV può coesistere con Stremio ufficiale. Le altre applicazioni della TV conservano il loro lettore. Non sono inclusi il server torrent di Stremio Desktop, Node.js o libmpv. Le altre sorgenti dipendono dalle capacità del client web e dal formato. I collegamenti esterni e i popup sono bloccati.

## Installazione e primo accesso

1. Scarica l'APK firmato e verifica il suo SHA-256 confrontandolo con il file della stessa anteprima. Usa il normale programma di installazione Android, ad esempio dopo aver copiato il file su una chiavetta USB leggibile dalla TV. Se il televisore impedisce l'installazione, verifica le restrizioni del modello. Mantieni le protezioni di sistema.
2. Avvia **HelloView TV**. Se hai già effettuato l'accesso, l'aggiornamento mantiene il profilo. Al primo accesso premi **Mostra QR e codice**. Inquadra il QR con il telefono o apri [link.stremio.com](https://link.stremio.com/) e inserisci il codice della TV. Conferma con lo stesso account del PC. Indietro annulla l'attesa. Se il codice scade, chiedine uno nuovo. Con la freccia sinistra raggiungi il modulo email e password. Puoi usare anche una tastiera Bluetooth associata alla TV o il [telecomando Google TV via Wi-Fi](https://support.google.com/androidtv/answer/6122465?hl=it).
3. Controlla che **Eugenio VixSrc Addon** sia associato all'account. Se manca, installalo una volta nella normale schermata Addon di Stremio tramite il [manifest](https://helloview.onrender.com/manifest.json), poi riapri HelloView TV.
4. In **Continua a guardare**, apri un titolo. Se compaiono le sorgenti, scegli **VixSrc (IT)**. La sorgente riconosciuta si apre in HelloView. Nel lettore premi OK una sola volta e attendi qualche secondo.
5. Confronta il contatore in alto con il punto salvato sull'altro dispositivo. Dopo una breve visione metti in pausa, usa Indietro per tornare alla scheda e attendi l'aggiornamento della barra. Sul secondo dispositivo aggiorna la Home e controlla la nuova posizione. Per le serie verifica anche stagione ed episodio.

## Telecomando

Nelle schermate Stremio usa le frecce per spostare la selezione e OK per confermare. Nella scheda del film o della serie, sinistra passa dalle sorgenti ai comandi e destra torna alla voce selezionata. Su e giù scorrono la lista. Non serve un puntatore.

La barra video scompare dopo 10 secondi. Premi su per riaprirla. Ogni movimento nella barra fa ripartire i 10 secondi.

| Comando | Effetto nel lettore |
|---|---|
| OK o Play/Pausa | Avvia o mette in pausa il video. Nella barra OK attiva il comando selezionato. |
| Destra o sinistra sul video | Avanza o torna indietro di 10 secondi per pressione, anche in pausa. Il lettore si ferma ai limiti del video. |
| Freccia su o Menu | Mostra la barra e seleziona Play/Pausa. Con sinistra e destra scegli un comando. |
| Freccia giù dalla barra | Torna subito al video a schermo intero. |
| Freccia giù dal video | Passa ai controlli accessibili da tastiera del lettore originale. Sinistra e destra si spostano tra quelli disponibili. |
| Indietro | Esce dai comandi, poi torna alla scheda. |

## Cosa viene salvato

I salti usano i tasti del lettore originale. HelloView salva solo il tempo effettivo comunicato per il video attivo. Se il lettore invia solo un aggiornamento di posizione, la TV lo associa al salto appena richiesto entro una finestra di quattro secondi. Il funzionamento dipende dalle scorciatoie e dagli eventi disponibili sul sito.

Se il lettore segnala **410 Gone** nella pagina principale o nell'avviso riconosciuto, HelloView prova fino a due volte a riaprire lo stesso video dall'ultimo tempo valido. Una pausa resta in pausa. Se il problema persiste, usa **Ricarica** nella barra superiore oppure torna alla scheda. Il recupero richiede che il provider renda di nuovo disponibile il video.

Il Core gestisce la libreria e la sincronizzazione dell'account. HelloView inoltra i tempi inviati dal player, controlla il contesto della sessione e applica il parametro [startAt](https://vixsrc.to/) solo quando l'identificativo del video corrisponde. Per ogni serie il Core conserva il video attivo e la relativa posizione. Aprire un episodio diverso non deve azzerare il precedente prima del primo progresso valido.

L'accesso alla rete è necessario. Un'interruzione improvvisa, un provider che non invia eventi o una chiusura forzata possono impedire il salvataggio. Il ritorno alla Home del televisore avvia l'uscita dal lettore. Il modo più affidabile di finire una sessione è mettere in pausa e tornare alla scheda prima di spegnere la TV.

## Sorgenti e test

Il Core su TV evita le quattro richieste automatiche al server desktop locale assente. Le copertine HTTP compatibili vengono richieste via HTTPS allo stesso sito, altrimenti resta il segnaposto disponibile. Le regole di sicurezza della WebView restano attive.

- [Workflow di compilazione](../.github/workflows/helloview-tv.yml) con Java 17, Gradle 8.9, Android SDK 35 e Node 24. Costruisce l'interfaccia dalla [revisione fissata](https://github.com/Stremio/stremio-web/tree/6396c4ca9a843a27a15459abc8bcca665d8f59b8) e usa il codice condiviso da `integration/stremio-web-readonly` e `integration/authorized-embed`.
- I file `assets/LICENSE.md` e `assets/SOURCE.txt` nell'APK riportano licenza e revisioni. L'APK di distribuzione va firmato al di fuori della CI. Le chiavi di prova del runner sono temporanee.
- I test su emulatore usano un profilo ospite vuoto. Le verifiche di rete dipendono dai servizi remoti. La conferma della sincronizzazione con un account personale richiede un riscontro sul secondo dispositivo.
- Per il collaudo su dispositivo, la variante separata `field` usa dati isolati. Solo con il parametro di prova `verify410` e sul film previsto, restituisce una volta una risposta HTTP 410 locale al lettore dopo che il tempo è avanzato. Il pacchetto di distribuzione esclude il codice di collaudo.
