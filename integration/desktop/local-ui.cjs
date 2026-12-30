'use strict';
// Static, loopback-only origin for the existing bundled frontend.
// No streaming endpoints, remote fetches, proxying, or credential handling.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const HOST = '127.0.0.1';
const PORT = 11479;
const READY = 'HelloView local UI ready';
const TYPES = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm', '.json': 'application/json',
  '.map': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.gif': 'image/gif', '.ttf': 'font/ttf',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
}));
function within(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative !== '' && relative !== '..' &&
    !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}
function decodePath(url) {
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) return null;
  const raw = url.split('?')[0];
  if (raw === '/') return ['index.html'];
  const segments = raw.slice(1).split('/').map(decodeURIComponent);
  // Do not normalize request paths before checking traversal or Windows aliases.
  if (segments.some(s => !s || s === '.' || s === '..' || /[\\/:\x00-\x1f%<>|"?*]/.test(s) ||
      /[. ]$/.test(s) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))) return null;
  return segments;
}
function createLocalUiServer(directory) {
  const root = fs.realpathSync(directory);
  const index = fs.realpathSync(path.join(root, 'index.html'));
  if (!within(root, index) || !fs.statSync(index).isFile()) throw new Error('Invalid bundled index.html');
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cache-Control', 'no-store');
    const deny = status => { res.writeHead(status); res.end(); };
    try {
      const host = HOST + ':' + server.address().port;
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host) ||
          (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) ||
          ['iframe', 'frame'].includes(req.headers['sec-fetch-dest'])) return deny(403);
      if (!['GET', 'HEAD'].includes(req.method)) {
        res.setHeader('Allow', 'GET, HEAD');
        return deny(405);
      }
      let segments;
      try { segments = decodePath(req.url); } catch { return deny(400); }
      if (!segments) return deny(400);
      const candidate = path.join(root, ...segments);
      if (!within(root, candidate)) return deny(403);
      const mime = TYPES.get(path.extname(candidate).toLowerCase());
      if (!mime) return deny(404);
      const actual = await fs.promises.realpath(candidate);
      if (!within(root, actual)) return deny(403);
      const stat = await fs.promises.stat(actual);
      if (!stat.isFile()) return deny(404);
      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Length', stat.size);
      if (req.method === 'HEAD') return res.end();
      const stream = fs.createReadStream(actual);
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    } catch (error) {
      if (!res.headersSent) deny(['ENOENT', 'ENOTDIR'].includes(error.code) ? 404 : 500);
      else res.destroy();
    }
  });
  return server;
}
// EngineFS merges this file into its own defaults before serializing /settings.
// Preserve the original bytes if the file cannot satisfy the Core schema.
function recoverSettings(directory) {
  const file = path.join(directory, 'server-settings.json');
  if (!fs.existsSync(file)) return null;
  const bytes = fs.readFileSync(file);
  let obj;
  try { obj = JSON.parse(bytes.toString('utf8')); } catch { obj = null; }
  const valid = obj && typeof obj === 'object' && !Array.isArray(obj) &&
    ['appPath','cacheRoot','remoteHttps'].every(k => !(k in obj) || typeof obj[k] === 'string') &&
    ['btMaxConnections','btHandshakeTimeout','btRequestTimeout','btMinPeersForStable']
      .every(k => !(k in obj) || (Number.isSafeInteger(obj[k]) && obj[k] >= 0)) &&
    ['btDownloadSpeedSoftLimit','btDownloadSpeedHardLimit'].every(k => !(k in obj) || Number.isFinite(obj[k])) &&
    (obj.cacheSize == null || Number.isFinite(obj.cacheSize)) &&
    (!('proxyStreamsEnabled' in obj) || typeof obj.proxyStreamsEnabled === 'boolean');
  if (valid) return null;
  const backup = file + '.' + require('node:crypto').randomUUID() + '.bak';
  fs.renameSync(file, backup);
  fs.writeFileSync(file, '{}\n', {flag:'wx'});
  return backup;
}
module.exports = { createLocalUiServer, recoverSettings, HOST, PORT, READY };
if (process.env.HELLOVIEW_LOCAL_UI_PRELOAD === '1') {
  // Clear the activation flag so subprocesses cannot inadvertently start another server.
  delete process.env.HELLOVIEW_LOCAL_UI_PRELOAD;
  try {
    const server = createLocalUiServer(path.join(__dirname, 'web'));
    if (process.env.SETTINGS_PATH) recoverSettings(process.env.SETTINGS_PATH);
    // On Windows a wildcard bind can succeed even when a different
    // process already owns the IPv4 loopback endpoint. Check the address
    // advertised to Core first, retaining EngineFS's normal LAN listener.
    process.helloViewListen = (engine, port) => {
      const probe = require('node:net').createServer(socket => socket.destroy());
      probe.once('error', error => engine.emit('error', error));
      probe.listen(port, HOST, () => {
        const available = probe.address().port;
        probe.close(() => engine.listen(available));
      });
    };
    server.once('error', error => {
      console.error('HelloView local UI failed:', error.message);
      process.exit(1);
    });
    server.listen(PORT, HOST, () => {
      // Only a successful bind in this runtime grants the fork origin CORS.
      process.helloViewUi = server;
      console.log(READY);
    });
  } catch (error) {
    console.error('HelloView local UI failed:', error.message);
    process.exit(1);
  }
}
