// Cuentas: preparar el servidor, registrarse, entrar en tus campañas sin contraseña de campaña.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3950 + Math.floor(Math.random() * 40);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'hoguera-cuentas-'));
let server;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Pequeño cliente con su propia "caja de cookies", como un navegador.
function browser() {
  const jar = new Map();
  const call = async (method, url, body) => {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const sc of res.headers.getSetCookie?.() || []) {
      const [pair] = sc.split(';');
      const [k, ...v] = pair.split('=');
      if (/Max-Age=0/.test(sc)) jar.delete(k); else jar.set(k, v.join('='));
    }
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };
  return { get: (u) => call('GET', u), post: (u, b) => call('POST', u, b), raw: (u) => fetch(BASE + u, { headers: { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } }) };
}

test.before(async () => {
  server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, ADMIN_PASSWORD: 'admin-test', HOST: '127.0.0.1' }, stdio: 'pipe' });
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/'); return; } catch { await wait(100); } }
  throw new Error('El servidor no arrancó');
});
test.after(() => { server.kill(); fs.rmSync(DATA, { recursive: true, force: true }); });

test('flujo de cuentas completo', async () => {
  const fran = browser();
  // Una campaña antigua, creada con la contraseña de administrador.
  const old = await fran.post('/api/campaigns', { adminPassword: 'admin-test', name: 'Reveria', playerPassword: 'jugar', dmPassword: 'dirigir' });
  assert.ok(old.data.id);

  let me = await fran.get('/api/me');
  assert.equal(me.data.setup, true);
  assert.equal(me.data.user, null);
  assert.equal((await fran.post('/api/register', { username: 'pepe', password: '123456' })).status, 409);

  assert.equal((await fran.post('/api/setup', { adminPassword: 'mal', username: 'fran', password: 'secreto1' })).status, 403);
  assert.equal((await fran.post('/api/setup', { adminPassword: 'admin-test', username: 'f', password: 'secreto1' })).status, 400);
  const setup = await fran.post('/api/setup', { adminPassword: 'admin-test', username: 'Fran', name: 'Fran', password: 'secreto1' });
  assert.equal(setup.status, 200);
  assert.equal(setup.data.user.admin, true);
  assert.equal((await browser().post('/api/setup', { adminPassword: 'admin-test', username: 'otro', password: 'secreto1' })).status, 409);

  // La campaña antigua ahora es suya y entra sin contraseña de campaña.
  let mine = await fran.get('/api/my/campaigns');
  assert.deepEqual(mine.data.campaigns.map((c) => [c.name, c.role]), [['Reveria', 'dm']]);
  const enter = await fran.post(`/api/c/${old.data.id}/enter`);
  assert.equal(enter.data.role, 'dm');
  assert.equal(enter.data.name, 'Fran');

  // Crear una campaña nueva desde la cuenta.
  const created = await fran.post('/api/my/campaigns', { name: 'La ciénaga', playerPassword: 'ranas' });
  assert.ok(created.data.id);
  mine = await fran.get('/api/my/campaigns');
  assert.equal(mine.data.campaigns.length, 2);

  // Ana se registra: no puede crear campañas ni entrar en la de Fran sin la contraseña.
  const ana = browser();
  const reg = await ana.post('/api/register', { username: 'ana', name: 'Ana', password: 'clave123' });
  assert.equal(reg.status, 200);
  assert.equal(reg.data.user.canCreate, false);
  assert.equal((await ana.post('/api/my/campaigns', { name: 'X', playerPassword: 'abc' })).status, 403);
  assert.equal((await ana.post(`/api/c/${created.data.id}/enter`)).status, 403);
  assert.equal((await ana.raw(`/files/${created.data.id}/algo.png`)).status, 401);

  // Entra una vez con la contraseña de jugadores y la campaña queda en su lista.
  const join = await ana.post(`/api/c/${created.data.id}/join`, { password: 'ranas' });
  assert.equal(join.data.role, 'player');
  assert.equal(join.data.name, 'Ana');
  const anaList = await ana.get('/api/my/campaigns');
  assert.deepEqual(anaList.data.campaigns.map((c) => [c.name, c.role]), [['La ciénaga', 'player']]);
  const info = await ana.get(`/api/c/${created.data.id}/info`);
  assert.equal(info.data.member, 'player');
  assert.equal((await ana.post(`/api/c/${created.data.id}/enter`)).data.role, 'player');

  // Login y logout.
  assert.equal((await browser().post('/api/login', { username: 'ana', password: 'mal' })).status, 403);
  const again = browser();
  assert.equal((await again.post('/api/login', { username: 'ANA', password: 'clave123' })).status, 200);
  assert.equal((await again.get('/api/me')).data.user.name, 'Ana');
  await again.post('/api/logout');
  assert.equal((await again.get('/api/me')).data.user, null);

  // El administrador cierra el registro y permite crear campañas a cualquiera.
  assert.equal((await ana.post('/api/admin/settings', { openRegistration: false })).status, 403);
  await fran.post('/api/admin/settings', { openRegistration: false, anyoneCanCreate: true });
  assert.equal((await browser().post('/api/register', { username: 'leo', password: 'clave123' })).status, 403);
  assert.equal((await ana.post('/api/my/campaigns', { name: 'De Ana', playerPassword: 'abc' })).status, 200);

  // Las cuentas no se cuelan en lo que ve un jugador.
  const fileUsers = JSON.parse(fs.readFileSync(path.join(DATA, 'users.json'), 'utf8'));
  assert.ok(fileUsers.users.every((u) => !String(u.hash).includes('clave123')));
});
