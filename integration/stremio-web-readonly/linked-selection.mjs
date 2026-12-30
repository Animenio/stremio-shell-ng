// External page handoff. No media retrieval, stream extraction, proxy, or
// provider-side injection. The URL must come from the user's installed addon.
export const LINK_ADDON_ID = 'com.eugenio.vixsrc';
export const LINK_MANIFEST = 'https://helloview.onrender.com/manifest.json';
export const LINK_ORIGIN = 'https://vixsrc.to';
const idPattern = /^(?:tt[0-9]{7,16}|tmdb:[1-9][0-9]{0,15})$/;
const providerIdPattern = /^(?:tt[0-9]{7,16}|[1-9][0-9]{0,15})$/;
const episodeNumber = /^(?:0|[1-9][0-9]{0,5})$/;

function httpsAddress(text) {
  if (typeof text !== 'string' || text.length > 4096 || /[\s\\]/.test(text)) return null;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash ? url : null;
  } catch { return null; }
}
function installedAddon(addons, url) {
  return url === LINK_MANIFEST && Array.isArray(addons) && addons.some(addon =>
    addon?.manifest?.id === LINK_ADDON_ID && addon?.transportUrl === url);
}
function pureExternal(stream) {
  return stream && typeof stream.externalUrl === 'string' &&
    !stream.url && !stream.infoHash && !stream.ytId && !stream.playerFrameUrl &&
    !stream.androidTvUrl && !stream.tizenUrl && !stream.webosUrl;
}
function validQuery(url) {
  const validators = {
    lang: /^[a-z]{2}(?:-[A-Z]{2})?$/,
    autoplay: /^(?:true|false)$/,
    startAt: /^(?:0|[1-9][0-9]{0,5})(?:\.[0-9]{1,3})?$/,
    primaryColor: /^[\da-fA-F]{6}$/,
    secondaryColor: /^[\da-fA-F]{6}$/,
  };
  const seen = new Set();
  for (const [k,v] of url.searchParams) {
    if (seen.has(k) || !Object.hasOwn(validators,k) || !validators[k].test(v)) return false;
    seen.add(k);
  }
  return true;
}
export function identifyLinked(params, stream, addons) {
  if (params == null || !installedAddon(addons,params.streamTransportUrl) ||
      !httpsAddress(params.metaTransportUrl) || !pureExternal(stream) ||
      typeof params.id !== 'string' || !idPattern.test(params.id) || typeof params.videoId !== 'string') return null;
  const url = httpsAddress(stream.externalUrl);
  if (!url || url.origin !== LINK_ORIGIN || url.href !== stream.externalUrl ||
      stream.externalUrl.includes('#') || !validQuery(url)) return null;
  const parts = url.pathname.replace(/\/$/,'').split('/').slice(1);
  if (!providerIdPattern.test(parts[1] || '')) return null;
  if (params.id.startsWith('tmdb:') && params.id.slice(5) !== parts[1]) return null;
  if (parts[1].startsWith('tt') && parts[1] !== params.id) return null;
  if (params.type === 'movie') {
    if (parts[0] !== 'movie' || parts.length !== 2 || params.videoId !== params.id) return null;
  } else if (params.type === 'series') {
    if (parts[0] !== 'tv' || parts.length !== 4 || !episodeNumber.test(parts[2]) ||
        !episodeNumber.test(parts[3]) || parts[3] === '0' ||
        params.videoId !== params.id + ':' + parts[2] + ':' + parts[3]) return null;
  } else return null;
  return Object.freeze({
    kind:'linked', origin: url.origin, externalUrl: stream.externalUrl,
    streamTransportUrl:params.streamTransportUrl, metaTransportUrl:params.metaTransportUrl,
    type:params.type, id:params.id, videoId:params.videoId,
    // Provider docs describe video_id as numeric but do not define its mapping
    // to TMDB episode IDs. Pin the real reported ID to this frame/session.
    providerVideoId:null, pinReportedVideoId:true,
    key:JSON.stringify([params.streamTransportUrl,params.metaTransportUrl,params.type,params.id,params.videoId,stream.externalUrl])
  });
}

export function linkedEmbedRoute(stream, videoId, addons) {
  const href = stream?.deepLinks?.player;
  if (typeof href !== 'string' || href.length > 20000 ||
      !href.startsWith('#/player/') || /[?#]/.test(href.slice(1))) return null;
  let parts;
  try { parts = href.slice(2).split('/').map(decodeURIComponent); } catch { return null; }
  if (parts.length !== 7 || parts[0] !== 'player' || !parts[1]) return null;
  const [,encoded,streamTransportUrl,metaTransportUrl,type,id,pathVideoId] = parts;
  if (!identifyLinked({stream:encoded,streamTransportUrl,metaTransportUrl,type,id,videoId:pathVideoId},stream,addons) ||
      (videoId != null && videoId !== pathVideoId)) return null;
  if (stream.deepLinks.externalPlayer?.web != null && stream.deepLinks.externalPlayer.web !== stream.externalUrl) return null;
  return href;
}

function requestMatches(req, base, resource, type, id) {
  return req?.base === base && req?.path?.resource === resource &&
    req.path.type === type && req.path.id === id;
}
// Core 0.72 resets the previous episode's offset on Load with a new
// streamRequest, even when playback never begins. Load the real URL and
// metadata first. Queue the original action on the same WASM worker before
// the first positive player position. No synthetic TimeChanged or restore.
export function stageEpisode(load, transport) {
  const args = load?.args?.args;
  if (load?.action !== 'Load' || args?.streamRequest?.path?.type !== 'series') {
    return [load, callbacks => callbacks];
  }
  const initial = {...load, args:{...load.args, args:{...args, streamRequest:null}}};
  let started = false, initialPause = null;
  function guard(callbacks) {
    const position = fn => (time, ...rest) => {
      if (!started) {
        if (!Number.isFinite(time) || time <= 0) return;
        transport.dispatch(load, 'player');
        started = true;
        if (initialPause !== null) callbacks.pausedChanged(initialPause);
      }
      fn(time, ...rest);
    };
    return {
      timeChanged: position(callbacks.timeChanged),
      seek: position(callbacks.seek),
      pausedChanged: paused => {
        if (started) callbacks.pausedChanged(paused);
        else initialPause = paused;
      },
      ended: () => { if (started) callbacks.ended(); },
    };
  }
  return [initial, guard];
}
export function activeLinked(player, fixture, routeActive, addons, allowStaged = false) {
  if (!routeActive || !fixture || fixture.kind !== 'linked' || !installedAddon(addons,fixture.streamTransportUrl)) return null;
  const selected = player?.selected;
  const staged = allowStaged && fixture.type === 'series' && selected?.streamRequest === null &&
    selected.subtitlesPath?.resource === 'subtitles' && selected.subtitlesPath.type === fixture.type &&
    selected.subtitlesPath.id === fixture.videoId;
  if (!selected || !pureExternal(selected.stream) || selected.stream.externalUrl !== fixture.externalUrl ||
      (!staged && !requestMatches(selected.streamRequest,fixture.streamTransportUrl,'stream',fixture.type,fixture.videoId)) ||
      !requestMatches(selected.metaRequest,fixture.metaTransportUrl,'meta',fixture.type,fixture.id) ||
      player.stream?.type !== 'Ready' || player.metaItem?.type !== 'Ready' ||
      player.metaItem.content?.id !== fixture.id || player.libraryItem?._id !== fixture.id) return null;
  return fixture.key;
}
// Use Core's detail links. Never synthesize a provider URL for another episode.
export function episodeLinks(fixture, videos) {
  const result = {prev:null,next:null};
  if (fixture.type !== 'series' || !Array.isArray(videos)) return result;
  const episodes = videos.filter(v => !v.upcoming && Number.isSafeInteger(v.season) &&
    Number.isSafeInteger(v.episode) && v.id === [fixture.id,v.season,v.episode].join(':'))
    .sort((a,b) => a.season-b.season || a.episode-b.episode);
  const i = episodes.findIndex(v => v.id === fixture.videoId);
  if (i < 0) return result;
  for (const [direction,video] of [['prev',episodes[i-1]],['next',episodes[i+1]]]) {
    const link = video?.deepLinks?.metaDetailsStreams;
    if (typeof link !== 'string') continue;
    try {
      if (decodeURIComponent(link) === '#/detail/series/' + fixture.id + '/' + video.id) result[direction] = link;
    } catch { /* skip malformed metadata */ }
  }
  return result;
}

export function linkedFrameUrl(fixture, libraryItem, selectedStream) {
  if (!fixture || fixture.kind !== 'linked' || !pureExternal(selectedStream) ||
      selectedStream.externalUrl !== fixture.externalUrl) throw new TypeError('Unexpected external selection');
  const url = httpsAddress(selectedStream.externalUrl);
  if (!url || url.origin !== LINK_ORIGIN || !validQuery(url)) throw new TypeError('Unexpected external URL');
  const state = libraryItem?.state;
  if (libraryItem?._id !== fixture.id || state?.video_id !== fixture.videoId ||
      !Number.isFinite(state.timeOffset) || state.timeOffset <= 0 ||
      state.timeOffset > 48*60*60*1000) return selectedStream.externalUrl;
  const offset = Number.isFinite(state.duration) && state.duration > 0
    ? Math.min(state.timeOffset, Math.max(0,state.duration-1000)) : state.timeOffset;
  if (offset <= 0) return selectedStream.externalUrl;
  // Preserve the actual addon link; add only its documented resume parameter.
  url.searchParams.set('startAt',(offset/1000).toFixed(3));
  return url.href;
}
