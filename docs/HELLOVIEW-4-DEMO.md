# HelloView 4.0 alpha — player WebView2 isolato

Questo ramo sperimentale (4.0 alpha — ripresa persistente) aggiunge al client Windows open source una seconda finestra video, creata nello stesso processo e nello stesso event loop di Stremio. Il client originale, MPV, l'addon 3.2 e il suo servizio Render non vengono modificati.

## Avvio

- Su Windows x64, con WebView2 Runtime e i prerequisiti del client, compilare `cargo build --target x86_64-pc-windows-msvc` dalla radice del fork.
- Per un primo collaudo senza avviare server, updater, single-instance IPC o WebUI Stremio, usare `stremio-shell-ng.exe --helloview-demo`. Il programma deve trovare `libmpv-2.dll` accanto all'eseguibile, anche se la modalità demo non avvia MPV. Il workflow Windows prepara un pacchetto sperimentale non firmato, non un installer ufficiale.
- Nel client completo, avviare il fork compilato rispettando i normali prerequisiti upstream. Fare clic destro sull'icona nella system tray e scegliere **HelloView 4.0 - video demo**. Chiudendo la finestra, la demo mette in pausa il video e salva un ultimo snapshot; rimane disponibile per la riapertura dallo stesso menu.

Non sostituire l'installazione di Stremio utilizzata quotidianamente. Per il primo test usare esclusivamente la modalità demo standalone, che non modifica associazioni di file, impostazioni Stremio o aggiornamenti. L'artefatto CI, se disponibile, non è firmato da Stremio. Non ignorare eventuali avvisi di sicurezza di Windows.

## Contenuti

Tre filmati sintetici originali del progetto HelloView 3.2: un film dimostrativo, due episodi. Sono serviti dall'endpoint HTTPS già esistente nella demo su Render. Non si carica alcun player o contenuto di terze parti. Non è previsto un input URL generico e non vi è integrazione con VixSrc: per quella fase servirebbe una sorgente di riproduzione documentata e autorizzata.

## Separazione del contesto

- Una WebView2 dedicata con cartella dati `%LOCALAPPDATA%\HelloView4\WebView2Demo`, senza flag del browser che disabilitano protezioni.
- La pagina HTML/JS è inclusa nel binario; le uniche risorse remote previste sono i tre clip dimostrativi.
- Politica CSP restrittiva, hash del solo script locale e blocco delle navigazioni diverse da `about:blank`, delle navigazioni iframe e delle finestre aggiuntive.
- Nessun bridge WebUI/IPC Stremio, oggetto host, accesso al server locale o messaggio web-to-host; richieste di autorizzazione negate. Il client legge attivamente lo snapshot della propria pagina (tre numeri interi con identificatori fissi), non esegue comandi ricevuti dalla pagina.
- Non aggirare DRM, protezioni, controlli delle sorgenti o policy del browser.

## Collaudo manuale Windows

| Test | Esito atteso |
| --- | --- |
| Avviare il client con `--helloview-demo` | Finestra HelloView senza apertura di Chrome |
| Selezionare Film dimostrativo e premere Play | Il clip parte e il contatore avanza |
| Pausa, spostamento della barra, ripresa | Pausa e seek coerenti con il tempo mostrato |
| Cambiare a S1 E1, poi S1 E2 | Clip distinti e contatori indipendenti |
| Tornare al film e ai due episodi | La posizione di ciascun clip è ripristinata separatamente |
| Video a schermo intero, poi Esc | Ripristino della finestra normale |
| Ridimensionare la finestra | Il video si adatta alla dimensione disponibile |
| Nel client completo chiudere la demo e riaprirla dalla tray | Interrompe il video, conserva la posizione |
| Simulare rete indisponibile | Messaggio di errore nella pagina, nessuna apertura browser |
| Riprodurre un video nativo MPV nel client standard | Nessuna regressione nel comportamento MPV |

## Ripresa persistente

Il client salva a intervalli di circa 3 secondi (quando la finestra è visibile e lo snapshot cambia) e richiede un ultimo snapshot alla chiusura normale della demo. Il file locale è `%LOCALAPPDATA%\HelloView4\playback-progress.json`, con schema versionato e tre chiavi indipendenti:

- `movie:helloview-demo`
- `series:helloview-demo:1:1`
- `series:helloview-demo:1:2`

Le posizioni sono espresse in millisecondi, validate rispetto alla durata dei tre clip sintetici e scritte tramite file temporaneo e sostituzione. La ripresa avviene al caricamento dei metadati, senza avviare automaticamente il video. Un contenuto completato torna a 0. Un file non valido viene ignorato. Una chiusura anomala o lo spegnimento del client principale può perdere gli ultimissimi secondi; non è previsto un lock tra processi contemporanei.

**Test aggiuntivo:** avviare il film, avanzare a 00:25 e attendere almeno 4 secondi; passare a S1 E1 e avanzare a 00:12; passare a S1 E2 e avanzare a 00:40. Chiudere la demo, riaprire con `Avvia-demo.cmd` e verificare la ripresa distinta di ciascuno dei tre contenuti.

La cronologia è locale al fork, non è ancora sincronizzata con la libreria o la funzione Continua a guardare dell'account Stremio. Non si carica VixSrc: per quella fase è necessario un player o endpoint autorizzato. La riproduzione reale dipende dalla rete e dalla disponibilità della demo Render. Gli unit test non sostituiscono il collaudo interattivo di Windows.

## Verifiche automatiche

```powershell
node --test tests/helloview_demo.test.cjs
cargo test --target x86_64-pc-windows-msvc
cargo build --target x86_64-pc-windows-msvc
```

La pipeline di collaudo produce un eseguibile x64 sperimentale (senza pubblicazione o aggiornamento automatico) solo al termine di build e test riusciti.
