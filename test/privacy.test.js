// Prueba de extremo a extremo: lo privado del DM no llega nunca al navegador de un jugador.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io } from 'socket.io-client';

const PORT = 3400 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'hoguera-test-'));
let server;

const post = async (url, body, token) => {
  const res = await fetch(BASE + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => ({})) };
};
const connect = (token) => new Promise((resolve, reject) => {
  const s = io(BASE, { auth: { token }, transports: ['websocket'], forceNew: true });
  const received = [];
  s.onAny((ev, data) => received.push({ ev, data }));
  s.once('init', (init) => resolve({ s, init, received }));
  s.once('connect_error', reject);
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test.before(async () => {
  server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, ADMIN_PASSWORD: 'admin-test', HOST: '127.0.0.1' }, stdio: 'pipe' });
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/'); return; } catch { await wait(100); } }
  throw new Error('El servidor no arrancó');
});
test.after(() => { server.kill(); fs.rmSync(DATA, { recursive: true, force: true }); });

test('flujo completo con filtrado por rol', async () => {
  assert.equal((await post('/api/campaigns', { adminPassword: 'mal', name: 'X', playerPassword: 'abc', dmPassword: 'def' })).status, 403);
  const { data: created } = await post('/api/campaigns', { adminPassword: 'admin-test', name: 'Reino de prueba', playerPassword: 'jugar', dmPassword: 'dirigir' });
  assert.ok(created.id);
  const cid = created.id;

  assert.equal((await post(`/api/c/${cid}/join`, { name: 'Ana', password: 'nope' })).status, 403);
  const dmJoin = await post(`/api/c/${cid}/join`, { name: 'Fran', password: 'dirigir' });
  const plJoin = await post(`/api/c/${cid}/join`, { name: 'Ana', password: 'jugar' });
  assert.equal(dmJoin.data.role, 'dm');
  assert.equal(plJoin.data.role, 'player');

  const dm = await connect(dmJoin.data.token);
  const pl = await connect(plJoin.data.token);

  // El jugador no recibe narrativa, biblioteca ni ajustes privados.
  assert.ok(dm.init.state.narrative);
  assert.equal(pl.init.state.narrative, undefined);
  assert.equal(pl.init.state.assets, undefined);
  assert.equal(pl.init.state.scenes.length, 1);
  const sceneId = dm.init.state.activeSceneId;

  // Objeto oculto: el DM lo tiene, el jugador nunca lo recibe.
  dm.s.emit('item:add', { sceneId, item: { id: 'secreto-0001', kind: 'text', layer: 'text', text: 'El mayordomo es el cambiaformas', hidden: true } });
  dm.s.emit('item:add', { sceneId, item: { id: 'visible-0001', kind: 'text', layer: 'text', text: 'Salón', hidden: false } });
  await wait(150);
  const plText = JSON.stringify(pl.received);
  assert.ok(!plText.includes('cambiaformas'), 'el jugador recibió un objeto oculto');
  assert.ok(plText.includes('Salón'));

  // Al revelarlo, le llega; al ocultarlo, se le borra.
  dm.s.emit('item:update', { sceneId, id: 'secreto-0001', patch: { hidden: false } });
  await wait(100);
  assert.ok(JSON.stringify(pl.received).includes('cambiaformas'));
  dm.s.emit('item:update', { sceneId, id: 'secreto-0001', patch: { hidden: true } });
  await wait(100);
  assert.ok(pl.received.some((r) => r.ev === 'item:remove' && r.data.ids.includes('secreto-0001')));

  // Narrativa: el jugador no recibe nada aunque el DM la edite.
  pl.received.length = 0;
  const narrative = dm.init.state.narrative;
  narrative.sessions[0].acts[0].blocks.push({ id: 'b1', title: 'Cena', when: 'Al entrar', text: 'Te sientas a la mesa larga' });
  dm.s.emit('narrative:set', { narrative });
  await wait(100);
  assert.ok(!JSON.stringify(pl.received).includes('mesa larga'));

  // Un jugador no puede hacer cosas de DM.
  pl.s.emit('scene:create', { name: 'Hack' }, () => {});
  pl.s.emit('fog:update', { sceneId, patch: { enabled: false } });
  pl.s.emit('item:update', { sceneId, id: 'visible-0001', patch: { text: 'cambiado' } });
  await wait(100);
  dm.s.emit('snapshot:list', {}, () => {});
  const dmState = await new Promise((r) => { const s2 = io(BASE, { auth: { token: dmJoin.data.token }, transports: ['websocket'], forceNew: true }); s2.once('init', (i) => { s2.close(); r(i.state); }); });
  assert.equal(dmState.scenes.length, 1);
  assert.equal(dmState.scenes[0].fog.enabled, true);
  assert.equal(dmState.scenes[0].items.find((i) => i.id === 'visible-0001').text, 'Salón');

  // Tirada oculta del DM: el jugador no la ve. La del jugador, el DM sí.
  pl.received.length = 0;
  dm.s.emit('dice:roll', { expr: '1d20+5 # tirada secreta', private: true });
  pl.s.emit('dice:roll', { expr: '2d6' });
  await wait(150);
  assert.ok(!JSON.stringify(pl.received).includes('tirada secreta'));
  assert.ok(dm.received.some((r) => r.ev === 'chat' && r.data.from === 'Ana'));

  // Documento sin compartir: invisible. Al enseñarlo: llega.
  const res = await new Promise((r) => dm.s.emit('handout:create', { title: 'Carta del barón', text: 'Nos vemos a medianoche' }, r));
  await wait(80);
  assert.ok(!JSON.stringify(pl.received).includes('medianoche'));
  dm.s.emit('handout:show', { id: res.id, to: 'all' });
  await wait(100);
  assert.ok(JSON.stringify(pl.received).includes('medianoche'));

  // Guardado: una instantánea con nombre aparece en la lista.
  const snap = await new Promise((r) => dm.s.emit('snapshot:create', { label: 'Fin partida 1' }, r));
  assert.ok(snap.ok);
  const list = await new Promise((r) => dm.s.emit('snapshot:list', {}, r));
  assert.ok(list.list.some((s) => s.label === 'Fin partida 1'));

  // Archivos: sin sesión no se puede descargar nada.
  const files = await fetch(`${BASE}/files/${cid}/loquesea.png`);
  assert.equal(files.status, 401);

  dm.s.close();
  pl.s.close();
});

test('llamada: solo se reenvían señales entre quienes están dentro', async () => {
  const { data: created } = await post('/api/campaigns', { adminPassword: 'admin-test', name: 'Llamadas', playerPassword: 'jugar', dmPassword: 'dirigir' });
  const cid = created.id;
  const tok = async (name, pw) => (await post(`/api/c/${cid}/join`, { name, password: pw })).data.token;
  const dm = await connect(await tok('Fran', 'dirigir'));
  const ana = await connect(await tok('Ana', 'jugar'));
  const leo = await connect(await tok('Leo', 'jugar'));
  const ask = (c, ev, data) => new Promise((r) => c.s.emit(ev, data, r));

  const cfg = await ask(dm, 'call:config', {});
  assert.ok(Array.isArray(cfg.iceServers) && cfg.iceServers.length >= 1);

  const j1 = await ask(dm, 'call:join', { mic: true });
  assert.deepEqual(j1.peers, []);
  const j2 = await ask(ana, 'call:join', { mic: true });
  assert.equal(j2.peers.length, 1);
  assert.equal(j2.peers[0].name, 'Fran');
  await wait(80);
  // Leo no está en la llamada, pero ve quién está dentro.
  const roster = leo.received.filter((r) => r.ev === 'call:roster').at(-1).data;
  assert.deepEqual(roster.map((r) => r.name).sort(), ['Ana', 'Fran']);

  ana.s.emit('call:signal', { to: dm.s.id, data: { sdp: { type: 'offer', sdp: 'v=0' } } });
  leo.s.emit('call:signal', { to: dm.s.id, data: { sdp: { type: 'offer', sdp: 'intruso' } } });
  await wait(100);
  const signals = dm.received.filter((r) => r.ev === 'call:signal');
  assert.equal(signals.length, 1);
  assert.equal(signals[0].data.from, ana.s.id);

  // Solo el DM puede silenciar a otro.
  ana.s.emit('call:mute', { id: dm.s.id });
  dm.s.emit('call:mute', { id: ana.s.id });
  await wait(80);
  assert.ok(!dm.received.some((r) => r.ev === 'call:force-mute'));
  assert.ok(ana.received.some((r) => r.ev === 'call:force-mute'));

  // Al desconectarse, sale de la llamada.
  ana.s.close();
  await wait(120);
  const after = leo.received.filter((r) => r.ev === 'call:roster').at(-1).data;
  assert.deepEqual(after.map((r) => r.name), ['Fran']);
  dm.s.close();
  leo.s.close();
});

test('invitación: solo el DM ve y cambia la dirección pública', async () => {
  const { data: created } = await post('/api/campaigns', { adminPassword: 'admin-test', name: 'Invitar', playerPassword: 'jugar', dmPassword: 'dirigir' });
  const cid = created.id;
  const dmTok = (await post(`/api/c/${cid}/join`, { name: 'Fran', password: 'dirigir' })).data.token;
  const plTok = (await post(`/api/c/${cid}/join`, { name: 'Ana', password: 'jugar' })).data.token;
  const get = (tok) => fetch(`${BASE}/api/c/${cid}/invite`, { headers: { Authorization: `Bearer ${tok}` } });
  assert.equal((await get(plTok)).status, 403);
  const first = await (await get(dmTok)).json();
  assert.equal(first.code, cid);
  assert.equal((await post(`/api/c/${cid}/invite`, { publicUrl: 'ftp://x' }, dmTok)).status, 400);
  const saved = await post(`/api/c/${cid}/invite`, { publicUrl: 'https://mi-servidor.tail1.ts.net:8443/' }, dmTok);
  assert.equal(saved.data.link, `https://mi-servidor.tail1.ts.net:8443/c/${cid}`);
  assert.equal((await post(`/api/c/${cid}/invite`, { publicUrl: 'https://x.ts.net' }, plTok)).status, 403);
});

test('YouTube: el DM añade enlaces y suenan para todos', async () => {
  const { data: created } = await post('/api/campaigns', { adminPassword: 'admin-test', name: 'Música', playerPassword: 'jugar', dmPassword: 'dirigir' });
  const cid = created.id;
  const dm = await connect((await post(`/api/c/${cid}/join`, { name: 'Fran', password: 'dirigir' })).data.token);
  const pl = await connect((await post(`/api/c/${cid}/join`, { name: 'Ana', password: 'jugar' })).data.token);
  const ask = (sock, ev, payload) => new Promise((r) => sock.s.emit(ev, payload, r));

  assert.equal((await ask(dm, 'asset:youtube', { url: 'https://vimeo.com/1' })).ok, false);
  assert.equal((await ask(pl, 'asset:youtube', { url: 'https://youtu.be/dQw4w9WgXcQ', name: 'Colado' })).ok, false);
  const added = await ask(dm, 'asset:youtube', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5s', name: 'Taberna' });
  assert.equal(added.ok, true);
  assert.equal(added.asset.videoId, 'dQw4w9WgXcQ');
  assert.equal(added.asset.name, 'Taberna');
  const dup = await ask(dm, 'asset:youtube', { url: 'https://youtu.be/dQw4w9WgXcQ', name: 'Otra' });
  assert.equal(dup.existed, true);
  assert.equal(dup.asset.id, added.asset.id);

  // Puede ir a Música o Ambiente, pero no a Efectos (que son archivos).
  dm.s.emit('audio:playlist', { channel: 'music', ids: [added.asset.id] });
  dm.s.emit('audio:sfxlist', { ids: [added.asset.id] });
  dm.s.emit('audio:set', { channel: 'music', patch: { trackId: added.asset.id } });
  await wait(200);
  const dmState = dm.received.filter((r) => r.ev === 'patch').map((r) => r.data);
  assert.deepEqual(dmState.findLast((d) => d.audioDm)?.audioDm.playlists.music, [added.asset.id]);
  assert.deepEqual(dmState.findLast((d) => d.audioDm)?.audioDm.sfx, []);
  const plAudio = pl.received.filter((r) => r.ev === 'patch' && r.data.audio).at(-1).data.audio;
  assert.equal(plAudio.channels.music.videoId, 'dQw4w9WgXcQ');
  assert.equal(plAudio.channels.music.file, null);
  assert.equal(plAudio.channels.music.playing, true);
  // El jugador sigue sin recibir la biblioteca.
  assert.ok(pl.received.every((r) => r.ev !== 'patch' || r.data.assets === undefined));

  // Borrarlo de la biblioteca lo saca de las listas.
  dm.s.emit('asset:delete', { id: added.asset.id });
  await wait(150);
  assert.deepEqual(dm.received.filter((r) => r.ev === 'patch' && r.data.audioDm).at(-1).data.audioDm.playlists.music, []);
  dm.s.close();
  pl.s.close();
});

test('biblioteca: mover en bloque y borrar limpia lo que usaba el archivo', async () => {
  const { data: created } = await post('/api/campaigns', { adminPassword: 'admin-test', name: 'Gestión', playerPassword: 'jugar', dmPassword: 'dirigir' });
  const cid = created.id;
  const dmTok = (await post(`/api/c/${cid}/join`, { name: 'Fran', password: 'dirigir' })).data.token;
  const dm = await connect(dmTok);
  const pl = await connect((await post(`/api/c/${cid}/join`, { name: 'Ana', password: 'jugar' })).data.token);
  const ask = (sock, ev, payload) => new Promise((r) => sock.s.emit(ev, payload, r));

  // Dos imágenes subidas de verdad.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
  const form = new FormData();
  form.append('files', new Blob([png], { type: 'image/png' }), 'mapa.png');
  form.append('files', new Blob([png], { type: 'image/png' }), 'ficha.png');
  const up = await (await fetch(`${BASE}/api/c/${cid}/assets`, { method: 'POST', headers: { Authorization: `Bearer ${dmTok}` }, body: form })).json();
  const [mapa, ficha] = up.assets;
  const files = () => fs.readdirSync(path.join(DATA, 'campaigns', cid, 'assets'));
  assert.equal(files().length, 2);

  assert.equal((await ask(pl, 'asset:move', { ids: [mapa.id], folder: 'X' })).ok, false);
  const moved = await ask(dm, 'asset:move', { ids: [mapa.id, ficha.id], folder: 'Mazmorra' });
  assert.equal(moved.moved, 2);

  const sceneId = dm.init.state.activeSceneId;
  dm.s.emit('item:add', { sceneId, item: { id: 'mapa-0001', kind: 'image', layer: 'map', src: mapa.file, assetId: mapa.id, x: 0, y: 0, w: 100, h: 100 } });
  dm.s.emit('item:add', { sceneId, item: { id: 'ficha-0001', kind: 'image', layer: 'token', src: ficha.file, assetId: ficha.id, x: 0, y: 0, w: 70, h: 70 } });
  const hd = await ask(dm, 'handout:create', { assetId: mapa.id });
  dm.s.emit('handout:show', { id: hd.id, to: 'all' });
  await wait(150);

  const del = await ask(dm, 'asset:delete', { ids: [mapa.id] });
  assert.deepEqual([del.removed, del.items, del.handouts], [1, 1, 1]);
  await wait(200);
  // El jugador ve desaparecer el mapa del tablero y deja de ver el documento.
  assert.ok(pl.received.some((r) => r.ev === 'item:remove' && r.data.ids.includes('mapa-0001')));
  assert.ok(pl.received.some((r) => r.ev === 'patch' && 'showing' in r.data && r.data.showing === null));
  const last = dm.received.filter((r) => r.ev === 'patch' && r.data.assets).at(-1).data.assets;
  assert.deepEqual(last.map((a) => [a.name, a.folder]), [['ficha', 'Mazmorra']]);
  assert.equal(files().length, 1);
  dm.s.close();
  pl.s.close();
});

test('archivos, música y documentos: solo el DM los gestiona', async () => {
  const { data: created } = await post('/api/campaigns', { adminPassword: 'admin-test', name: 'Permisos', playerPassword: 'jugar', dmPassword: 'dirigir' });
  const cid = created.id;
  const dmTok = (await post(`/api/c/${cid}/join`, { name: 'Fran', password: 'dirigir' })).data.token;
  const plTok = (await post(`/api/c/${cid}/join`, { name: 'Ana', password: 'jugar' })).data.token;
  const dm = await connect(dmTok);
  const pl = await connect(plTok);
  const ask = (sock, ev, payload) => new Promise((r) => sock.s.emit(ev, payload, r));
  const yt = (await ask(dm, 'asset:youtube', { url: 'https://youtu.be/AAAAAAAAAAA', name: 'Tormenta' })).asset;

  // Subir archivos: la jugadora recibe 403.
  const form = new FormData();
  form.append('files', new Blob([Buffer.from('ID3')], { type: 'audio/mpeg' }), 'colada.mp3');
  const up = await fetch(`${BASE}/api/c/${cid}/assets`, { method: 'POST', headers: { Authorization: `Bearer ${plTok}` }, body: form });
  assert.equal(up.status, 403);

  const attempts = [
    ['asset:youtube', { url: 'https://youtu.be/BBBBBBBBBBB', name: 'Colada' }],
    ['asset:update', { id: yt.id, patch: { name: 'Cambiado' } }],
    ['asset:move', { ids: [yt.id], folder: 'Mía' }],
    ['asset:delete', { ids: [yt.id] }],
    ['audio:playlist', { channel: 'music', ids: [yt.id] }],
    ['audio:sfxlist', { ids: [] }],
    ['audio:set', { channel: 'music', patch: { trackId: yt.id } }],
    ['audio:next', { channel: 'music' }],
    ['audio:sfx', { assetId: yt.id }],
    ['handout:create', { kind: 'text', title: 'Nota', text: 'x' }],
  ];
  for (const [ev, payload] of attempts) {
    const res = await ask(pl, ev, payload);
    assert.equal(res?.ok, false, ev);
    assert.match(res.error, /Solo el DM/, ev);
  }
  await wait(100);
  // Nada cambió: el DM no recibió ningún cambio después de añadir su pista.
  const patches = dm.received.filter((r) => r.ev === 'patch').map((r) => r.data);
  const assets = patches.filter((d) => d.assets).at(-1).assets;
  assert.deepEqual(assets.map((x) => [x.name, x.folder || '']), [['Tormenta', '']]);
  assert.ok(patches.every((d) => !d.audio && !d.handouts && !d.audioDm));
  assert.equal(patches.length, 1);
  dm.s.close();
  pl.s.close();
});

test('música: sin repetir, repetir lista y repetir pista', async () => {
  const { data: created } = await post('/api/campaigns', { adminPassword: 'admin-test', name: 'Bucles', playerPassword: 'jugar', dmPassword: 'dirigir' });
  const cid = created.id;
  const dm = await connect((await post(`/api/c/${cid}/join`, { name: 'Fran', password: 'dirigir' })).data.token);
  const ask = (ev, payload) => new Promise((r) => dm.s.emit(ev, payload, r));
  const A = (await ask('asset:youtube', { url: 'https://youtu.be/AAAAAAAAAAA', name: 'A' })).asset;
  const B = (await ask('asset:youtube', { url: 'https://youtu.be/BBBBBBBBBBB', name: 'B' })).asset;
  const music = () => dm.received.filter((r) => r.ev === 'patch' && r.data.audio).at(-1).data.audio.channels.music;

  // Valores por defecto: la música repite la lista, el ambiente repite la pista.
  assert.equal(dm.init.state.audio.channels.music.repeat, 'all');
  assert.equal(dm.init.state.audio.channels.ambience.repeat, 'one');
  assert.equal(dm.init.state.audio.channels.ambience.loop, true);

  dm.s.emit('audio:playlist', { channel: 'music', ids: [A.id, B.id] });
  dm.s.emit('audio:set', { channel: 'music', patch: { trackId: B.id } });
  await wait(100);
  // Repetir lista: al acabar la última vuelve a la primera.
  dm.s.emit('audio:next', { channel: 'music', fromTrackId: B.id, auto: true });
  await wait(100);
  assert.deepEqual([music().trackId, music().playing], [A.id, true]);

  // Sin repetir: al acabar la última se para.
  dm.s.emit('audio:set', { channel: 'music', patch: { repeat: 'off', trackId: B.id } });
  await wait(100);
  assert.deepEqual([music().repeat, music().loop], ['off', false]);
  dm.s.emit('audio:next', { channel: 'music', fromTrackId: B.id, auto: true });
  await wait(100);
  assert.deepEqual([music().trackId, music().playing], [B.id, false]);

  // Repetir pista, y el formato antiguo (loop) sigue funcionando.
  dm.s.emit('audio:set', { channel: 'music', patch: { repeat: 'one' } });
  await wait(80);
  assert.deepEqual([music().repeat, music().loop], ['one', true]);
  dm.s.emit('audio:set', { channel: 'music', patch: { loop: false } });
  await wait(80);
  assert.equal(music().repeat, 'off');
  dm.s.emit('audio:set', { channel: 'music', patch: { repeat: 'nada' } });
  await wait(80);
  assert.equal(music().repeat, 'off');

  // Una pista que no está en ninguna lista: con «Repetir lista» vuelve a empezar; si no, se para.
  dm.s.emit('audio:playlist', { channel: 'music', ids: [] });
  dm.s.emit('audio:set', { channel: 'music', patch: { trackId: A.id, repeat: 'all' } });
  await wait(100);
  dm.s.emit('audio:next', { channel: 'music', fromTrackId: A.id, auto: true });
  await wait(100);
  assert.deepEqual([music().trackId, music().playing, music().position], [A.id, true, 0]);
  dm.s.emit('audio:set', { channel: 'music', patch: { repeat: 'off' } });
  await wait(80);
  dm.s.emit('audio:next', { channel: 'music', fromTrackId: A.id, auto: true });
  await wait(100);
  assert.deepEqual([music().trackId, music().playing], [A.id, false]);
  dm.s.close();
});

test('iniciativa: pasar turno, rondas y turno propio del jugador', async () => {
  const { data: created } = await post('/api/campaigns', { adminPassword: 'admin-test', name: 'Combate', playerPassword: 'jugar', dmPassword: 'dirigir' });
  const cid = created.id;
  const dm = await connect((await post(`/api/c/${cid}/join`, { name: 'Fran', password: 'dirigir' })).data.token);
  const pl = await connect((await post(`/api/c/${cid}/join`, { name: 'Ana', password: 'jugar' })).data.token);
  const ask = (sock, ev, payload) => new Promise((r) => sock.s.emit(ev, payload, r));
  const sceneId = dm.init.state.activeSceneId;
  dm.s.emit('item:add', { sceneId, item: { id: 'ficha-ana-01', kind: 'image', layer: 'token', src: 'x.png', x: 0, y: 0, w: 70, h: 70, owner: 'Ana', label: 'Arwen' } });
  dm.s.emit('initiative:set', { initiative: { round: 1, turn: 0, entries: [
    { id: 'gob', name: 'Goblin', value: 15 },
    { id: 'arw', name: 'Arwen', value: 12, itemId: 'ficha-ana-01' },
  ] } });
  await wait(150);

  // Ana no puede pasar el turno del goblin.
  assert.equal((await ask(pl, 'initiative:next', { expectId: 'gob' })).ok, false);
  // El DM pasa: le toca a Arwen.
  assert.deepEqual(await ask(dm, 'initiative:next', { expectId: 'gob' }), { ok: true, turn: 1, round: 1 });
  // Dos pulsaciones a la vez: la segunda llega tarde y no pasa otro turno.
  assert.equal((await ask(dm, 'initiative:next', { expectId: 'gob' })).stale, true);
  // Ana termina su turno: se da la vuelta y empieza la ronda 2.
  assert.deepEqual(await ask(pl, 'initiative:next', { expectId: 'arw' }), { ok: true, turn: 0, round: 2 });
  // Volver atrás solo el DM.
  assert.equal((await ask(pl, 'initiative:next', { dir: -1 })).ok, false);
  assert.deepEqual(await ask(dm, 'initiative:next', { dir: -1 }), { ok: true, turn: 1, round: 1 });
  await wait(100);
  const last = pl.received.filter((r) => r.ev === 'patch' && r.data.initiative).at(-1).data.initiative;
  assert.deepEqual([last.round, last.turn, last.entries.length], [1, 1, 2]);
  dm.s.close();
  pl.s.close();
});
