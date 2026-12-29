# HelloView 4.0 alpha — player WebView2 isolato

Questo ramo sperimentale (4.0 alpha — ripresa persistente e collaudo account) aggiunge al client Windows open source una seconda finestra video, creata nello stesso processo e nello stesso event loop di Stremio. Il client originale, MPV, l'addon 3.2 e il suo servizio Render non vengono modificati.

## Avvio

- Su Windows x64, con WebView2 Runtime e i prerequisiti del client, compilare `cargo build --target x86_64-pc-windows-msvc` dalla radice del fork.
- Per un primo collaudo senza avviare server, updater, single-instance IPC o WebUI Stremio, usare `stremio-shell-ng.exe --helloview-demo`. Il programma deve trovare `libmpv-2.dll` accanto all'eseguibile, anche se la modalità demo non avvia MPV. Il workflow Windows prepara un pacchetto sperimentale non firmato, non un installer ufficiale.
- Nel client completo, avviare il fork compilato rispettando i normali prerequisiti upstream. Fare clic destro sull'icona nella system tray e scegliere **HelloView 4.0 - video demo**. Chiudendo la finestra, la demo mette in pausa il video e salva un ultimo snapshot; rimane disponibile per la riapertura dallo stesso menu.

Non sostituire l'installazione di Stremio utilizzata quotidianamente. Per il primo test usare esclusivamente la modalità demo standalone, che non modifica associazioni di file, impostazioni Stremio o aggiornamenti. L'artefatto CI, se disponibile, non è firmato da Stremio. Non ignorare eventuali avvisi di sicurezza di Windows.

## Modalità nativa: collaudo con l'account Stremio

**Due modalità separate.** `Avvia-demo.cmd` riproduce nella WebView2 isolata e conserva le posizioni nel file locale. I nuovi avvii nativi delegano invece la riproduzione all'installazione ufficiale di Stremio già presente su Windows, tramite cinque destinazioni `stremio://` fisse. La modalità nativa non legge o scrive il file locale, non raccoglie credenziali, non registra protocolli, non avvia il server del fork e non altera l'installazione esistente.

1. Aprire Stremio ufficiale (Windows) e accedere normalmente con un **account di test**. Usare l'opzione di riproduzione interna, non un player esterno. Verificare che Windows associ `stremio://` a Stremio.
2. Eseguire `Installa-demo-nativa.cmd` e verificare il manifest `https://helloview-native-demo.onrender.com/manifest.json`; confermare l'installazione dell'addon dimostrativo. L'azione di installazione richiede la normale conferma dell'utente dentro Stremio. Su Render gratuito il primo avvio può richiedere l'attesa del risveglio del servizio.
3. `Apri-film-nativo.cmd`: selezionare la sorgente MP4 o HLS **HelloView Native Demo** nel player ufficiale; avviare, guardare circa 20-30 secondi e tornare alla schermata principale (senza completare il video). Verificare che il film sia in Continua a guardare.
4. Sul secondo dispositivo o in Stremio Web, accedere allo **stesso account di test**, attendere l'aggiornamento della libreria e riprendere il film dalla sezione Continua a guardare. Registrare la posizione rispetto a quella di uscita.
5. `Apri-serie-nativa.cmd`: scegliere il primo episodio. In alternativa `Apri-episodio-1.cmd` apre direttamente le sorgenti di S1 E1. Riprodurlo fino a 20-30 secondi, tornare alla home e verificare sull'altro dispositivo che l'episodio e la posizione siano coerenti. Ripetere con `Apri-episodio-2.cmd` e una nuova posizione. Provare anche il completamento di S1 E1 e l'avanzamento al successivo secondo le regole del client ufficiale.
6. Nel fork completo (compilato con i prerequisiti upstream) le tre nuove voci della tray aprono installazione, film e serie dentro la WebUI già esistente; nessun avvio di Chrome previsto. Per i collegamenti del pacchetto di test, se il protocollo non è registrato o Stremio non si apre, usare manualmente il manifest nell'area Addons del client ufficiale e i cataloghi HelloView Native.

L'account segue le regole di Stremio Core: `LibraryItemState` conserva `timeOffset` in millisecondi, `video_id` dell'ultimo episodio e un campo degli episodi visti. Non garantisce una posizione indipendente nel cloud per ogni episodio della stessa serie; la ripresa locale separata della WebView2 rimane immutata. L'avvio nativo non importa automaticamente il minutaggio locale precedente e non trasferisce dati di riproduzione nella WebView2. L'addon non deve ricevere sessioni o token dell'account.

La decisione architetturale usa il percorso ufficiale `open-media` già presente nella shell e i deep link `stremio:///detail/...` di [Stremio Core](https://github.com/Stremio/stremio-core/blob/development/src/deep_links/mod.rs). La gestione del minuto è propria del [modello player ufficiale](https://github.com/Stremio/stremio-core/blob/development/src/models/player.rs) e della [libreria](https://github.com/Stremio/stremio-core/blob/development/src/types/library/library_item.rs). La pipeline verifica i link e la loro codifica, l'allowlist del launcher, il messaggio IPC e la build. **I controlli automatici non dimostrano la persistenza cloud.** Il riscontro manuale Windows → Stremio Web del 29 dicembre è documentato sotto; rimane da misurare la ripresa esatta e bidirezionale per ogni episodio. Usare esclusivamente i tre media dimostrativi originali; nessun collegamento VixSrc, token o sessione di terze parti è integrato.

### Collaudo osservato il 29 dicembre 2026

- Render: manifest 3.2.0, due metadati e tre risposte stream verificati; tutti contengono esclusivamente gli identificatori e gli URL dei media sintetici previsti. Il server non è stato modificato.
- Stremio Web in sessione Guest, con addon demo già installato: film HLS riprodotto e ripreso da 00:29 dopo uscita e riapertura (poi contatore in avanzamento); S1 E1 MP4 da 00:15; S1 E2 MP4 da 00:10. Il comando Next Video ha aperto S1 E2 da zero e la voce della serie nella home ha poi selezionato S1 E2.
- Durante l'avvio di alcuni stream si è osservato temporaneamente `Unable to play media.`; nei tre test di ripresa descritti il messaggio è scomparso quando la riproduzione è iniziata. La prima prova del film MP4 è stata interrotta prima della conclusione, quindi quel percorso non è dichiarato verificato.
- La sezione completa Continua a guardare richiedeva l'accesso a un account; nessun test di sincronizzazione tra dispositivi o di esecuzione interattiva del launcher Windows è stato completato. Il test Guest dimostra la ripresa locale nel vero player Stremio Web, non la persistenza cloud.


### Riscontro Windows / account — 29 dicembre 2026

- Nel client ufficiale Windows, il collaudatore ha mostrato la riproduzione del film nel player nativo, con tempo e durata, e le opzioni demo HLS/MP4. Film e serie risultano entrambi in Continua a guardare, con due barre di avanzamento.
- Dopo il ricaricamento di Stremio Web autenticato con lo stesso account, le due sole voci demo risultano presenti in Continua a guardare: film 48,0% e serie 21,7% (episodio S1 E2 selezionato). L'ordine e le barre sono coerenti con la schermata Windows. È un riscontro di sincronizzazione della libreria/progresso, non una misurazione controllata del tempo di ripresa sui due dispositivi. Il collaudo del ripristino esatto e della sincronizzazione bidirezionale rimane aperto.
- Nessun dato di account, token o altra cronologia è stato registrato. Nuova esecuzione dei test locali: 35/35 addon e 9/9 logica della demo isolata. Manifest Render ricaricato: versione 3.2.0. Nessun aggiornamento al runtime o deploy Render necessario per questo riscontro.

### Prerequisito per la fase 4.1

Il percorso nativo già collaudato usa URL video MP4/HLS diretti. La documentazione pubblica del provider VixSrc descrive embed HTML, catalogo ed eventi del player, ma non documenta un contratto di accesso diretto e autorizzato alle playlist per il player nativo. Il provider non è integrato in questo ramo. Il passaggio alla fase 4.1 richiede un endpoint ufficiale autorizzato o media di prova del titolare utilizzabili dal player nativo; non si prevedono scraping, estrazione di token, proxy di contenuti protetti o aggiramento di restrizioni. Non pubblicare credenziali o URL riservati in GitHub o nelle risposte dell'addon.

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

La cronologia di questa modalità WebView2 isolata è locale al fork; per verificare Continua a guardare dell'account Stremio usare la modalità nativa descritta sopra. Non si carica VixSrc: per quella fase è necessario un player o endpoint autorizzato. La riproduzione reale dipende dalla rete e dalla disponibilità della demo Render. Gli unit test non sostituiscono il collaudo interattivo di Windows.

## Verifiche automatiche

```powershell
node --test tests/helloview_demo.test.cjs
cargo test --target x86_64-pc-windows-msvc
cargo build --target x86_64-pc-windows-msvc
```

La pipeline di collaudo produce un eseguibile x64 sperimentale (senza pubblicazione o aggiornamento automatico) solo al termine di build e test riusciti.
