// Windows integration test. Start the distributed runtime and inspect only
// public protocol metadata. No cookies, settings values or child logs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';

const cwd = resolve(process.argv[2]);
const profile = mkdtempSync(join(tmpdir(), 'HV server '));
writeFileSync(join(profile, 'server-settings.json'), '{}');
const origin = 'http://127.0.0.1:11479';
const child = spawn(join(cwd, 'stremio-runtime.exe'), ['-r', './helloview-local-ui.cjs', 'server.js'], {
  cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
  env: { ...process.env, APP_PATH: profile, SETTINGS_PATH: profile, HELLOVIEW_LOCAL_UI_PRELOAD: '1' },
});
const exited = once(child, 'close');
const timeout = setTimeout(() => child.kill(), 30000);
try {
  let base, ready;
  for await (const line of createInterface({ input: child.stdout })) {
    if (line === 'HelloView local UI ready') ready = true;
    const match = /^EngineFS server started at (http:\/\/127\.0\.0\.1:\d+)$/.exec(line);
    if (match) base = match[1];
    if (base && ready) break;
  }
  assert.ok(base && ready, 'Both local listeners must start');
  for (const [label, value, allowed] of [
    ['no Origin', null, false], ['upstream', 'https://web.stremio.com', true],
    ['different port', 'http://127.0.0.1:11478', false], ['opaque', 'null', false],
    ['desktop', origin, true],
  ]) {
    const headers = value ? { Origin: value } : {};
    const response = await fetch(base + '/settings', { headers, redirect: 'error' });
    const cors = response.headers.get('access-control-allow-origin');
    console.log(label, response.status, response.headers.get('content-type'), 'CORS', cors);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^application\/json/);
    const data = await response.json();
    assert.ok(data.values.serverVersion && data.baseUrl && Array.isArray(data.options));
    assert.equal(cors === '*' || (value !== null && cors === value), allowed, label);
  }
  const preflight = await fetch(base + '/settings', {
    method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type' },
  });
  assert.ok(preflight.ok);
  assert.match(preflight.headers.get('access-control-allow-methods'), /POST/);
  assert.match(preflight.headers.get('access-control-allow-headers'), /content-type/i);
} finally {
  clearTimeout(timeout);
  child.kill();
  await exited;
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
