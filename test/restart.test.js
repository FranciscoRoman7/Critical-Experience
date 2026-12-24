import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ce-restart-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let server;

async function up(timeout = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { const r = await fetch(`${BASE}/api/version`); if (r.ok) return r.json(); } catch { /* arrancando */ }
    await wait(150);
  }
  throw new Error('El servidor no arranca');
}

test.before(async () => {
  server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, ADMIN_PASSWORD: 'admin-test', HOST: '127.0.0.1' }, stdio: 'pipe' });
  await up();
});
test.after(async () => {
  server.kill();
  await new Promise((r) => server.once('exit', r));
  fs.rmSync(DATA, { recursive: true, force: true });
});

test('versión y reinicio desde la web', async () => {
  const v = await up();
  assert.equal(v.running, v.disk);
  assert.equal(v.canRestart, true);

  // Sin cuenta de administrador no se puede reiniciar.
  assert.equal((await fetch(`${BASE}/api/admin/restart`, { method: 'POST' })).status, 403);

  const setup = await fetch(`${BASE}/api/setup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ adminPassword: 'admin-test', username: 'fran', password: 'secreto1' }) });
  assert.equal(setup.status, 200);
  const cookie = setup.headers.get('set-cookie').split(';')[0];
  const res = await fetch(`${BASE}/api/admin/restart`, { method: 'POST', headers: { cookie } });
  assert.equal(res.status, 200);

  // Se cae un momento y vuelve; la cuenta sigue ahí.
  await wait(400);
  const back = await up();
  assert.equal(back.running, v.running);
  const me = await (await fetch(`${BASE}/api/me`, { headers: { cookie } })).json();
  assert.equal(me.user?.username, 'fran');
  assert.equal(server.exitCode, null, 'el lanzador sigue vivo');
});
