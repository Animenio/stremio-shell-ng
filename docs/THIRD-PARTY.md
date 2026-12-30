# Sorgenti e licenze

HelloView è un fork indipendente. Il software originale e i marchi appartengono
ai rispettivi titolari.

* [Stremio Desktop](https://github.com/Stremio/stremio-shell-ng/tree/350cdae74970df904709547fda0206296eb48f56),
  shell 5.0.31, GPLv3, LICENSE.md. Modifiche e istruzioni di compilazione
  nel commit indicato da SHELL-SOURCE.txt, inclusi server.js e i file in bin.
* [Stremio Web 6.3.2](https://github.com/Stremio/stremio-web/tree/6396c4ca9a843a27a15459abc8bcca665d8f59b8),
  GPLv2, web/LICENSE.md. Le modifiche al frontend sono in integration/stremio-web-readonly,
  integration/authorized-embed e integration/desktop.
* [Stremio Core Web 0.72.0](https://github.com/Stremio/stremio-core/tree/e0b1862fd4b5a1f5714dba4d824ead0f580e9372),
  distribuito con il frontend. Vedi la licenza nei sorgenti.
* [Node.js 18.12.1](https://github.com/nodejs/node/tree/v18.12.1), NODE-LICENSE.txt.
  Il runtime fornito dalla shell è dedicato al server. Questa versione è datata.
* [libmpv](https://github.com/mpv-player/mpv), archivio libmpv-2_x64.zip della shell.
  [Jellyfin FFmpeg](https://github.com/jellyfin/jellyfin-ffmpeg), versione 4.4.1,
  configurazione e licenza in FFMPEG-LICENSE.txt. Vedi anche LICENSE.md e web/LICENSE.md.
* Microsoft WebView2 Evergreen è un componente di sistema separato.

Per ricostruire il pacchetto seguire .github/workflows/helloview-desktop.yml
con le revisioni indicate. Cargo.lock e pnpm-lock.yaml nei rispettivi repository
fissano le dipendenze. L'addon e il player web remoto non sono inclusi.
