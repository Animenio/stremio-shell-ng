// Connect the existing installed stream addon without changing any stream URL.
// The service name below is the original repository's Render configuration.
// Only manifest metadata is requested; no media is fetched by this helper.
const manifestUrl = 'https://eugenio-vixsrc-addon.onrender.com/manifest.json';
const addonId = 'com.eugenio.vixsrc';

if (location.origin === 'https://helloview-app.test') {
    window.helloViewConnectAddon = async () => {
        if (!window.core) throw new Error('Stremio Core non pronto');
        const ctx = await window.core.getState('ctx');
        if (ctx?.profile?.addons?.some(a => a.manifest?.id === addonId)) return 'already';
        const response = await fetch(manifestUrl, { credentials: 'omit', redirect: 'error' });
        if (!response.ok) throw new Error('Manifest originale non raggiungibile');
        const manifest = await response.json();
        if (manifest.id !== addonId ||
            !manifest.types?.includes('movie') || !manifest.types?.includes('series') ||
            !manifest.resources?.some(r => r === 'stream' || r?.name === 'stream'))
            throw new Error('Manifest originale inatteso');
        await window.core.dispatch({
            action: 'Ctx',
            args: { action: 'InstallAddon', args: { manifest, transportUrl: manifestUrl, flags: {} } }
        });
        return 'connected';
    };
}
