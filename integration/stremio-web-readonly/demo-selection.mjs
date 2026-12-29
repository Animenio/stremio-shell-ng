// Fixed allowlist of the user's original silent synthetic fixture. No arbitrary
// URL or external provider selection; the other streams use the native player.
export const ORIGIN = 'https://helloview-native-demo.onrender.com';
export const MANIFEST = ORIGIN + '/manifest.json';
const MOVIE = 'helloview-demo:movie';
const SERIES = 'helloview-demo:series';
const FIXTURES = Object.freeze([
  Object.freeze({ type: 'movie', id: MOVIE, videoId: MOVIE, clip: 'movie', providerVideoId: 1001 }),
  Object.freeze({ type: 'series', id: SERIES, videoId: SERIES + ':1:1', clip: 'episode-1', providerVideoId: 1002 }),
  Object.freeze({ type: 'series', id: SERIES, videoId: SERIES + ':1:2', clip: 'episode-2', providerVideoId: 1003 }),
].map(f => Object.freeze({ ...f, key: f.type + '|' + f.id + '|' + f.videoId,
    mediaUrl: ORIGIN + '/demo-media/' + f.clip + '.mp4' })));

function allowedStream(stream, fixture) {
  return !!stream && stream.url === fixture.mediaUrl &&
    !stream.externalUrl && !stream.infoHash && !stream.ytId && !stream.playerFrameUrl;
}
export function identifyDemo(params, stream) {
  if (params.streamTransportUrl !== MANIFEST || params.metaTransportUrl !== MANIFEST) return null;
  return FIXTURES.find(f => f.type === params.type && f.id === params.id &&
    f.videoId === params.videoId && allowedStream(stream, f)) || null;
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
export function demoFrameUrl(fixture, libraryItem) {
  if (!FIXTURES.includes(fixture)) throw new TypeError('Unknown fixture');
  const state = libraryItem?.state;
  const offset = libraryItem?._id === fixture.id && state?.video_id === fixture.videoId &&
    Number.isFinite(state.timeOffset) && state.timeOffset >= 0 ? state.timeOffset : 0;
  // Stremio uses milliseconds; demo expects a maximum of 3 decimals in seconds.
  const start = Math.min(74900, Math.round(offset)) / 1000;
  const url = new URL('/adapter-demo/player', ORIGIN);
  url.searchParams.set('clip', fixture.clip);
  url.searchParams.set('startAt', start.toFixed(3));
  return url.href;
}
