(() => {
  'use strict';
  // Only HelloView's own synthetic clips. No URL can be supplied by a caller.
  const base = 'https://helloview-native-demo.onrender.com/demo-media/';
  const sources = Object.freeze({
    movie: base + 'movie.mp4',
    'episode-1': base + 'episode-1.mp4',
    'episode-2': base + 'episode-2.mp4',
  });
  const video = document.getElementById('video');
  const select = document.getElementById('clip');
  const position = document.getElementById('position');
  const status = document.getElementById('status');
  const progress = new Map();
  let selected = 'movie';
  let ready = false;

  function clock(seconds) {
    if (!Number.isFinite(seconds)) return '--:--';
    const value = Math.max(0, Math.floor(seconds));
    return String(Math.floor(value / 60)).padStart(2, '0') + ':' +
      String(value % 60).padStart(2, '0');
  }

  function draw() {
    position.textContent = clock(video.currentTime) + ' / ' + clock(video.duration);
  }

  function remember() {
    if (ready && Number.isFinite(video.currentTime)) {
      progress.set(selected, video.ended ? 0 : video.currentTime);
    }
  }

  function load(key) {
    if (!Object.prototype.hasOwnProperty.call(sources, key)) return;
    remember();
    ready = false;
    video.pause();
    selected = key;
    video.src = sources[key];
    status.textContent = 'Caricamento…';
    position.textContent = '00:00 / --:--';
    video.load();
  }

  video.addEventListener('loadedmetadata', () => {
    if (video.currentSrc !== sources[selected]) return;
    const saved = progress.get(selected) || 0;
    if (Number.isFinite(video.duration) && saved > 0) {
      video.currentTime = Math.min(saved, Math.max(0, video.duration - 0.1));
    }
    ready = true;
    draw();
    status.textContent = 'Premi Riproduci · video dimostrativo';
  });
  video.addEventListener('timeupdate', () => {
    if (ready) {
      remember();
      draw();
    }
  });
  video.addEventListener('play', () => { status.textContent = 'Riproduzione'; });
  video.addEventListener('pause', () => {
    remember();
    if (ready && !video.ended) status.textContent = 'In pausa';
  });
  video.addEventListener('waiting', () => { status.textContent = 'Buffering…'; });
  video.addEventListener('playing', () => { status.textContent = 'Riproduzione'; });
  video.addEventListener('ended', () => {
    progress.set(selected, 0);
    status.textContent = 'Completato';
  });
  video.addEventListener('error', () => {
    ready = false;
    status.textContent = 'Video non disponibile. Riprova selezionando un altro contenuto.';
  });
  select.addEventListener('change', () => load(select.value));

  load(selected);
})();
