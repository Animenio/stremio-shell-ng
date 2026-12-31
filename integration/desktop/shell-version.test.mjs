import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('HelloView release tags do not mask the upstream shell version check', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'hv-shell-version-'));
    const git = (...args) => execFileSync('git', ['-c', 'user.name=Test',
        '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], {cwd});
    const script = fileURLToPath(new URL('../../stremiover.js', import.meta.url));
    const check = () => spawnSync(process.execPath, [script,'check'], {cwd,encoding:'utf8'});
    try {
        git('init','--quiet');
        git('commit','--allow-empty','-m','Upstream');
        git('tag','v5.0.31');
        git('commit','--allow-empty','-m','Fork');
        git('tag','helloview-5.0-preview.1');
        writeFileSync(join(cwd,'Cargo.toml'),'[package]\nname = "shell"\nversion = "5.0.31"\n');
        const valid = check();
        assert.equal(valid.status, 0, valid.stderr);
        git('tag','v5.0.32');
        assert.equal(check().status, 1);
    } finally {
        rmSync(cwd, {recursive:true,force:true,maxRetries:3});
    }
});
