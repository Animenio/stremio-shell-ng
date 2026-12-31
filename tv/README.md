# HelloView TV 6.0 · Anteprima 1

Client autonomo per Android TV e Google TV. L'APK include l'interfaccia di Stremio Web, il Core WebAssembly e l'adattatore per Eugenio VixSrc Addon. Per le pagine compatibili il televisore contatta direttamente Stremio, l'addon e il provider via Internet. Il PC può essere spento. Utilizza solo contenuti che sei autorizzato a riprodurre e incorporare.

## Compatibilità

- Android TV e Google TV da Android 9 (API 28). Occorre una versione aggiornata di Android System WebView capace di eseguire il Core e i messaggi con vincoli di origine. Un sistema vecchio può avere un browser incompatibile anche se accetta il pacchetto.
- Lo stesso APK è destinato alle Fire TV Stick con [Fire OS 7 o successivo basato su Android](https://developer.amazon.com/docs/fire-tv/fire-os-overview). Su [Vega OS](https://developer.amazon.com/apps-and-games/sdks) serve un porting diverso. La compatibilità di ogni modello va verificata sul dispositivo.
- La 6.0 TV può coesistere con Stremio ufficiale. Le altre applicazioni della TV conservano il loro lettore. Non sono inclusi il server torrent di Stremio Desktop, Node.js o libmpv. Le altre sorgenti dipendono dalle capacità del client web e dal formato. I collegamenti esterni e i popup sono bloccati.

## Installazione e primo accesso

1. Scarica l'APK firmato e verifica il suo SHA-256 confrontandolo con il file della stessa anteprima. Usa il normale programma di installazione Android, ad esempio dopo aver copiato il file su una chiavetta USB leggibile dalla TV. Se il televisore impedisce l'installazione, verifica le restrizioni del modello. Mantieni le protezioni di sistema.
2. Avvia **HelloView TV** dal televisore. Usa email e password nel modulo di accesso Stremio. Seleziona lo stesso profilo del PC. Questa anteprima supporta l'accesso via email. Il collegamento tramite QR e l'accesso social non sono disponibili.
3. Controlla che **Eugenio VixSrc Addon** sia associato all'account. Se manca, installalo una volta nella normale schermata Addon di Stremio tramite il [manifest](https://helloview.onrender.com/manifest.json), poi riapri HelloView TV.
4. In **Continua a guardare**, apri un titolo. Se compaiono le sorgenti, scegli **VixSrc (IT)**. Anche se l'addon menziona il browser, la sorgente riconosciuta si apre all'interno di HelloView. Premi OK. Se il triangolo resta visibile, ripeti il comando.
5. Confronta il contatore in alto con il punto salvato sull'altro dispositivo. Dopo una breve visione metti in pausa, usa Indietro per tornare alla scheda e attendi l'aggiornamento della barra. Sul secondo dispositivo aggiorna la Home e controlla la nuova posizione. Per le serie verifica anche stagione ed episodio.

## Telecomando

| Comando | Effetto nel lettore |
|---|---|
| OK o Play/Pausa | Attiva il comando centrale o invia la scorciatoia di riproduzione al player. |
| Freccia su | Porta ai pulsanti della barra superiore. Con sinistra e destra scegli un comando e con OK lo attivi. |
| Freccia giù dalla barra | Restituisce il controllo al video. |
| Menu o freccia giù nel video | Mostra un puntatore. Muovilo con le frecce e premi OK per usare i controlli reali, inclusa la barra temporale. |
| Indietro | Esce prima da puntatore, schermo intero o barra, poi torna alla scheda. |

## Cosa viene salvato

Il Core gestisce la libreria e la sincronizzazione dell'account. HelloView inoltra i tempi inviati dal player, controlla il contesto della sessione e applica il parametro [startAt](https://vixsrc.to/) solo quando l'identificativo del video corrisponde. Per ogni serie il Core conserva il video attivo e la relativa posizione. Aprire un episodio diverso non deve azzerare il precedente prima del primo progresso valido.

L'accesso alla rete è necessario. Un'interruzione improvvisa, un provider che non invia eventi o una chiusura forzata possono impedire il salvataggio. Il ritorno alla Home del televisore avvia l'uscita dal lettore. Il modo più affidabile di finire una sessione è mettere in pausa e tornare alla scheda prima di spegnere la TV.

## Sorgenti e test

- [Workflow di compilazione](../.github/workflows/helloview-tv.yml) con Java 17, Gradle 8.9, Android SDK 35 e Node 24. Costruisce l'interfaccia dalla [revisione fissata](https://github.com/Stremio/stremio-web/tree/6396c4ca9a843a27a15459abc8bcca665d8f59b8) e usa il codice condiviso da `integration/stremio-web-readonly` e `integration/authorized-embed`.
- I file `assets/LICENSE.md` e `assets/SOURCE.txt` nell'APK riportano licenza e revisioni. L'APK di distribuzione va firmato al di fuori della CI. Le chiavi di prova del runner sono temporanee.
- I test su emulatore usano un profilo ospite vuoto. Le verifiche di rete dipendono dai servizi remoti. La conferma della sincronizzazione con un account personale richiede un riscontro sul secondo dispositivo.
