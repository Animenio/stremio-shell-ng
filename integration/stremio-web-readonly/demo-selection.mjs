// Fixed first-party original silent fixtures. Accept either their previous
// native MP4 selection or their actual addon-returned external player link.
// No arbitrary URL, provider discovery, HLS extraction or stream modification.
export const ORIGIN = 'https://helloview-native-demo.onrender.com';
export const MANIFEST = ORIGIN + '/manifest.json';
const MOVIE = 'helloview-demo:movie';
const SERIES = 'helloview-demo:series';
const FIXTURES = Object.freeze([
  { type: 'movie', id: MOVIE, videoId: MOVIE, clip: 'movie', providerVideoId: 1001 },
  { type: 'series', id: SERIES, videoId: SERIES + ':1:1', clip: 'episode-1', providerVideoId: 1002 },
  { type: 'series', id: SERIES, videoId: SERIES + ':1:2', clip: 'episode-2', providerVideoId: 1003 },
].flatMap(f => ['mp4','external'].map(kind => Object.freeze({
  ...f, kind, key: f.type + '|' + f.id + '|' + f.videoId + '|' + kind,
  mediaUrl: ORIGIN + '/demo-media/' + f.clip + '.mp4',
  embedUrl: ORIGIN + '/adapter-demo/player?clip=' + f.clip + '&startAt=0',
}))));

function allowedStream(stream, fixture) {
  if (!stream || stream.infoHash || stream.ytId || stream.playerFrameUrl ||
      stream.androidTvUrl || stream.tizenUrl || stream.webosUrl) return false;
  return fixture.kind === 'external' ?
    stream.externalUrl === fixture.embedUrl && !stream.url :
    stream.url === fixture.mediaUrl && !stream.externalUrl;
}
export function identifyDemo(params, stream) {
  if (params.streamTransportUrl !== MANIFEST || params.metaTransportUrl !== MANIFEST) return null;
  return FIXTURES.find(f => f.type === params.type && f.id === params.id &&
    f.videoId === params.videoId && allowedStream(stream, f)) || null;
}

// Route the existing Core-generated deep link, not the web target, only when
// both addon transports and the content/video IDs match the first-party link.
export function externalEmbedRoute(stream, videoId) {
  const href = stream?.deepLinks?.player;
  if (!stream?.externalUrl || typeof href !== 'string' || href.length > 20000 ||
      !href.startsWith('#/player/') || /[?#]/.test(href.slice(1))) return null;
  let parts;
  try { parts = href.slice(2).split('/').map(decodeURIComponent); }
  catch { return null; }
  if (parts.length !== 7 || parts[0] !== 'player' || !parts[1]) return null;
  const [,encoded,streamTransportUrl,metaTransportUrl,type,id,pathVideoId] = parts;
  const fixture = identifyDemo({stream:encoded,streamTransportUrl,metaTransportUrl,type,id,videoId:pathVideoId},stream);
  if (!fixture || fixture.kind !== 'external' ||
      (videoId != null && videoId !== fixture.videoId)) return null;
  if (stream.deepLinks.externalPlayer?.web != null &&
      stream.deepLinks.externalPlayer.web !== stream.externalUrl) return null;
  return href;
}

function requestMatches(req, resource, type, id) {
  return req?.base === MANIFEST && req?.path?.resource === resource &&
    req.path.type === type && req.path.id === id;
}
export function activeDemo(player, fixture, routeActive) {
  const selected = player?.selected;
  if (!routeActive || !selected || !allowedStream(selected.stream, fixture) ||
      !requestMatches(selected.streamRequest, 'stream', fixture.type, fixture.videoId) ||
      !requestMatches(selected.metaRequest, 'meta', fixture.type, fixture.id) ||
      player.stream?.type !== 'Ready' || player.libraryItem?._id !== fixture.id ||
      player.metaItem?.type !== 'Ready' || player.metaItem.content?.id !== fixture.id) return null;
  return fixture.key;
}
export function demoFrameUrl(fixture, libraryItem, selectedStream) {
  if (!FIXTURES.includes(fixture)) throw new TypeError('Unknown fixture');
  const state = libraryItem?.state;
  const offset = libraryItem?._id === fixture.id && state?.video_id === fixture.videoId &&
    Number.isFinite(state.timeOffset) && state.timeOffset >= 0 ? state.timeOffset : 0;
  // Stremio uses milliseconds; demo expects a maximum of 3 decimals in seconds.
  const start = Math.min(74900, Math.round(offset)) / 1000;
  if (fixture.kind === 'external') {
    // Use the exact actual addon link from the selected Core stream. Do not
    // derive its link from the ID/MP4 or modify underlying media. Only the
    // documented first-party startAt resume parameter may change.
    if (!allowedStream(selectedStream, fixture)) throw new TypeError('Unexpected external player');
    if (start === 0) return selectedStream.externalUrl;
    const url = new URL(selectedStream.externalUrl);
    url.searchParams.set('startAt', start.toFixed(3));
    return url.href;
  }
  const url = new URL(fixture.embedUrl);
  url.searchParams.set('startAt', start.toFixed(3));
  return url.href;
}
