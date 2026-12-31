// SPDX-License-Identifier: GPL-2.0-only
// This build has no desktop streaming server. Its four automatic startup
// requests would hit the TV's own loopback address, even with a PC online.
const probes = new Set(['/settings','/casting','/network-info','/device-info']);
const desktop = new Set(['http://127.0.0.1:11470','http://localhost:11470']);

// Some catalogue items still have HTTP posters. Use the same host over
// TLS or the existing Image fallback, never an HTTP retry or a proxy.
export function artworkUrl(src) {
    if (typeof src !== 'string' || !/^\s*http:/i.test(src)) return src;
    let url;
    try { url = new URL(src); } catch { return undefined; }
    const host = url.hostname.replace(/\.$/,'');
    if (url.protocol !== 'http:' || url.username || url.password || url.port ||
        !/\.[a-z][a-z0-9-]+$/.test(host) ||
        /\.(?:localhost|local|lan|internal|home|arpa)$/.test(host) ||
        host === 'appassets.androidplatform.net') return undefined;
    url.protocol = 'https:';
    return url.href;
}

export function workerFetch(fetch) {
    return function(input, ...options) {
        let url;
        try { url = new URL(input?.url ?? input); }
        catch { return fetch(input, ...options); }
        if (desktop.has(url.origin) && probes.has(url.pathname)) {
            return Promise.reject(new TypeError('Desktop server unavailable on TV'));
        }
        return fetch(input, ...options);
    };
}

// webpack also lists worker.js on the HTML page. Only the dedicated
// worker running Core needs this adapter. Leave WebView fetch untouched.
if (typeof DedicatedWorkerGlobalScope !== 'undefined' && self instanceof DedicatedWorkerGlobalScope) {
    self.fetch = workerFetch(self.fetch.bind(self));
}
