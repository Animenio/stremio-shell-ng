// Fixed first-party fixtures only. Uses the public Core transport already
// exposed by this pinned GPL Stremio Web frontend. No profile/token access.
const manifestUrl = 'https://helloview-native-demo.onrender.com/manifest.json';
const origin = new URL(manifestUrl).origin;
const fixtures = Object.freeze({
    movie: ['movie', 'helloview-demo:movie', 'helloview-demo:movie', 'movie'],
    episode1: ['series', 'helloview-demo:series', 'helloview-demo:series:1:1', 'episode-1'],
    episode2: ['series', 'helloview-demo:series', 'helloview-demo:series:1:2', 'episode-2']
});
if (location.origin === 'https://helloview-app.test') {
    window.helloViewOpenFixture = async key => {
        if (!Object.hasOwn(fixtures, key) || !window.core) throw new Error('Invalid or unready fixture');
        const [type, id, videoId, clip] = fixtures[key];
        const response = await fetch(manifestUrl, { credentials: 'omit', redirect: 'error' });
        if (!response.ok) throw new Error('Demo non disponibile');
        const manifest = await response.json();
        if (manifest.id !== 'com.eugenio.helloview.native.demo') throw new Error('Manifest inatteso');
        const streamResponse = await fetch(origin + '/stream/' + type + '/' + encodeURIComponent(videoId) + '.json', { credentials: 'omit', redirect: 'error' });
        if (!streamResponse.ok) throw new Error('Sorgente demo non disponibile');
        const result = await streamResponse.json();
        const expected = origin + '/adapter-demo/player?clip=' + clip + '&startAt=0';
        const stream = result.streams?.find(s => s.externalUrl === expected && !s.url && !s.infoHash && !s.ytId && !s.playerFrameUrl && !s.androidTvUrl && !s.tizenUrl && !s.webosUrl);
        if (!stream) throw new Error('Link incorporato non restituito dall’addon');
        // Use the actual externalUrl stream object returned by the addon,
        // not an independently constructed playback link.
        // Same addon action as the normal Stremio addon UI. In a separate
        // guest profile only; no account or credential operations here.
        await window.core.dispatch({
            action: 'Ctx',
            args: { action: 'InstallAddon', args: { manifest, transportUrl: manifestUrl, flags: {} } }
        });
        const encoded = await window.core.encodeStream(stream);
        if (typeof encoded !== 'string' || !encoded) throw new Error('Stream non codificato');
        location.hash = '#/player/' + [encoded, manifestUrl, manifestUrl, type, id, videoId].map(encodeURIComponent).join('/');
    };
}
