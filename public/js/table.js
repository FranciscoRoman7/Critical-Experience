// Punto de entrada de la mesa: entrada con contraseña, conexión en tiempo real y orquestación.
import { io } from '/socket.io/socket.io.esm.min.js';
import { $, h, toast, uid, contextMenu, promptBox, fill } from './util.js';
import { diceBackdrop, spinnerDie } from './ui/flair.js';
import { watchUpdates } from './ui/update.js';
import { sortInitiative } from './ui/initiative.js';
import { Board } from './board/board.js';
import { attachTools } from './board/tools.js';
import { AudioEngine } from './audio.js';
import { buildShell } from './ui/shell.js';
import { CallManager } from './call.js';

const cid = decodeURIComponent(location.pathname.split('/')[2] || '');
const TOKEN_KEY = `hoguera:${cid}`;

// ---------- Estado de la aplicación ----------
const listeners = new Map();
export const app = {
  cid,
  me: null,
  s: null,
  socket: null,
  viewSceneId: null,
  tool: 'select',
  toolOpts: {
    draw: { shape: 'path', color: '#f4b04a', width: 6, fill: false, erase: false },
    fog: { shape: 'rect', mode: 'reveal', erase: false, brush: 1, snap: true },
    ruler: { shape: 'line' },
    text: { hidden: false },
  },
  previewPlayer: false,
  presence: [],
  selectedId: null,
  timeOffset: 0,

  get isDM() { return this.me?.role === 'dm'; },
  on(evt, fn) { if (!listeners.has(evt)) listeners.set(evt, new Set()); listeners.get(evt).add(fn); return () => listeners.get(evt).delete(fn); },
  emit(evt, data) { for (const fn of listeners.get(evt) || []) { try { fn(data); } catch (err) { console.error(evt, err); } } },
  send(event, payload) { this.socket?.emit(event, payload); },
  request(event, payload, timeout = 15000) {
    return new Promise((resolve, reject) => {
      if (!this.socket?.connected) return reject(new Error('Sin conexión con el servidor'));
      this.socket.timeout(timeout).emit(event, payload, (err, res) => {
        if (err) return reject(new Error('El servidor no ha respondido'));
        if (res && res.ok === false) return reject(new Error(res.error || 'Error'));
        resolve(res);
      });
    });
  },
  serverNow() { return Date.now() + this.timeOffset; },

  sceneById(id) { return this.s?.scenes.find((s) => s.id === id) || null; },
  scene() { return this.sceneById(this.viewSceneId); },
  itemById(id) { return this.scene()?.items.find((i) => i.id === id) || null; },
  assetById(id) { return this.s?.assets?.find((a) => a.id === id) || null; },

  canMove(item) {
    if (!item || item.locked) return false;
    if (this.isDM) return true;
    if (item.hidden) return false;
    if (item.kind === 'drawing') return item.owner === this.me.name;
    if (item.kind !== 'image' || item.layer !== 'token') return false;
    const p = this.s.settings.permissions.moveTokens;
    return p === 'all' || (p === 'owned' && item.owner === this.me.name);
  },
  canSelect(item) { return this.isDM || this.canMove(item); },

  select(id) {
    const item = id ? this.itemById(id) : null;
    if (item && !this.canSelect(item)) id = null;
    this.selectedId = id;
    this.board.setSelection(id);
    this.emit('selection', id);
  },

  setTool(tool) {
    if (!this.isDM && (tool === 'fog' || tool === 'text')) return;
    this.tools?.cancel();
    this.tool = tool;
    if (tool !== 'select') this.select(null);
    this.board.refreshInteractivity();
    this.emit('tool', tool);
  },

  // ---------- Cambios locales que se envían al servidor ----------
  addItem(item) {
    const scene = this.scene();
    if (!scene) return;
    scene.items.push(item);
    this.board.addItem(item);
    this.send('item:add', { sceneId: scene.id, item });
    this.emit('items');
  },
  updateItem(id, patch) {
    const scene = this.scene();
    const item = scene?.items.find((i) => i.id === id);
    if (!item) return;
    Object.assign(item, patch);
    this.board.updateItem(item, patch, false);
    this.send('item:update', { sceneId: scene.id, id, patch });
    this.emit('items');
    if (id === this.selectedId) this.emit('selection', id);
  },
  moveItem(id, pos, live) {
    const scene = this.scene();
    const item = scene?.items.find((i) => i.id === id);
    if (!item) return;
    item.x = pos.x;
    item.y = pos.y;
    this.send('item:update', { sceneId: scene.id, id, patch: pos, live });
  },
  removeItems(ids) {
    const scene = this.scene();
    if (!scene || !ids.length) return;
    scene.items = scene.items.filter((i) => !ids.includes(i.id));
    this.board.removeItems(ids);
    this.send('item:remove', { sceneId: scene.id, ids });
    if (ids.includes(this.selectedId)) this.select(null);
    this.emit('items');
  },

  viewScene(id) {
    if (!this.isDM || !this.sceneById(id)) return;
    this.viewSceneId = id;
    localStorage.setItem(`${TOKEN_KEY}:view`, id);
    this.select(null);
    this.board.loadScene(this.scene());
    this.emit('scenes');
    this.emit('viewScene', id);
  },

  togglePreviewPlayer(on = !this.previewPlayer) {
    this.previewPlayer = on;
    this.select(null);
    this.board.rerenderAll();
    document.body.classList.toggle('preview-player', on);
    this.emit('preview', on);
  },

  logout() {
    localStorage.removeItem(TOKEN_KEY);
    location.href = '/';
  },
};

// ---------- Entrada ----------
async function start() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    const res = await fetch(`/api/c/${encodeURIComponent(cid)}/me`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
    if (res?.ok) { const data = await res.json(); localStorage.setItem(TOKEN_KEY, data.token); return connect(data.token); }
    localStorage.removeItem(TOKEN_KEY);
  }
  // Con tu cuenta, si ya perteneces a esta campaña, entras directamente.
  const info = await fetch(`/api/c/${encodeURIComponent(cid)}/info`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (info?.member) {
    const res = await fetch(`/api/c/${encodeURIComponent(cid)}/enter`, { method: 'POST' }).catch(() => null);
    if (res?.ok) { const data = await res.json(); localStorage.setItem(TOKEN_KEY, data.token); return connect(data.token); }
  }
  showJoin(null, info);
}

async function showJoin(errorText, knownInfo) {
  const info = knownInfo || await fetch(`/api/c/${encodeURIComponent(cid)}/info`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const box = $('#join');
  box.hidden = false;
  $('#app').hidden = true;
  // Los dados de fondo viven dentro de la pantalla de entrada y se van con ella.
  const backdrop = box.querySelector('.dice-backdrop') || diceBackdrop(12);
  if (!info) {
    fill(box, backdrop, h('div.join-card', h('h1.brand-mark', 'CRITICAL EXPERIENCE'), h('p', 'Esta mesa no existe o el servidor no responde. Revisa el enlace que te han pasado.'), h('a.btn', { href: '/' }, 'Ir al inicio')));
    return;
  }
  const nameInput = h('input.input', { name: 'name', autocomplete: 'nickname', required: true, maxlength: 30, value: localStorage.getItem('hoguera:name') || '' });
  const passInput = h('input.input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true });
  const err = h('p.form-error', { role: 'alert' }, errorText || '');
  const submit = h('button.btn.primary.big', { type: 'submit' }, 'Sentarse a la mesa');
  const form = h('form.join-card', {
    onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true;
      fill(submit, spinnerDie(18), 'Entrando…');
      err.textContent = '';
      try {
        const res = await fetch(`/api/c/${encodeURIComponent(cid)}/join`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nameInput.value, password: passInput.value }) });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'No se pudo entrar');
        localStorage.setItem(TOKEN_KEY, data.token);
        localStorage.setItem('hoguera:name', data.name);
        box.hidden = true;
        connect(data.token);
      } catch (ex) {
        err.textContent = ex.message;
        submit.disabled = false;
        fill(submit, 'Sentarse a la mesa');
        form.classList.remove('shake');
        void form.offsetWidth;
        form.classList.add('shake');
      }
    },
  },
  h('a.join-kicker', { href: '/' }, 'CRITICAL EXPERIENCE'),
  h('p.join-tagline', '¡No la pifies!'),
  h('h1', info.name),
  info.user
    ? h('p.join-who', 'Entras como ', h('strong', info.user.name), '. Escribe la contraseña de la mesa solo esta vez: después la tendrás en tu lista de campañas.')
    : h('label.field', h('span', 'Tu nombre en la mesa'), nameInput),
  h('label.field', h('span', 'Contraseña de la mesa'), passInput, h('small', 'Te la da quien dirige la partida.')),
  err,
  submit,
  info.user
    ? h('a.small-link', { href: '/' }, 'Volver a tus campañas')
    : h('p.join-alt', '¿Tienes cuenta? ', h('a', { href: `/?next=${encodeURIComponent(location.pathname)}` }, 'Inicia sesión'), ' y la mesa quedará guardada en tu lista.'));
  if (info.user) nameInput.required = false;
  fill(box, backdrop, form);
  setTimeout(() => (info.user || nameInput.value ? passInput : nameInput).focus(), 50);
}

// ---------- Conexión ----------
let shellBuilt = false;

function connect(token) {
  const socket = io({ auth: { token }, transports: ['websocket', 'polling'] });
  app.socket = socket;

  socket.on('connect_error', (err) => {
    if (err.message === 'auth' || err.message === 'notfound') {
      socket.disconnect();
      localStorage.removeItem(TOKEN_KEY);
      showJoin('Tu sesión ha caducado. Vuelve a entrar.');
    }
  });
  socket.on('disconnect', () => document.body.classList.add('offline'));
  socket.on('connect', () => { document.body.classList.remove('offline'); syncClock(); });

  socket.on('init', ({ me, state, build }) => {
    // Si el servidor se ha reiniciado con una versión nueva, la página se recarga sola para ir a juego.
    if (app.build && build && build !== app.build) { location.reload(); return; }
    app.build = build;
    app.me = me;
    app.s = state;
    if (!app.s.audioDm) app.s.audioDm = { playlists: { music: [], ambience: [] }, sfx: [] };
    document.body.classList.toggle('is-dm', me.role === 'dm');
    if (me.role === 'dm' && !app.updates) {
      app.updates = watchUpdates({ canManage: () => fetch('/api/me').then((r) => r.json()).then((d) => !!d.user?.admin).catch(() => false) });
    }
    $('#join').hidden = true;
    $('#app').hidden = false;
    if (!shellBuilt) {
      app.call = new CallManager(app);
      buildShell(app);
      app.board = new Board($('#board'), app);
      app.tools = attachTools(app, app.board);
      app.audio = new AudioEngine(app);
      wireBoardEvents();
      shellBuilt = true;
    }
    const saved = localStorage.getItem(`${TOKEN_KEY}:view`);
    const previous = app.viewSceneId;
    app.viewSceneId = me.role === 'dm' && saved && app.sceneById(saved) ? saved : state.activeSceneId;
    app.board.loadScene(app.scene(), { keepView: previous === app.viewSceneId });
    app.board.refreshInteractivity();
    app.audio.apply(state.audio.channels);
    updateTurnMarker();
    app.emit('init');
    if (state.showing) app.emit('showing', state.showing);
    document.title = `${state.name} – CRITICAL EXPERIENCE`;
  });

  socket.on('patch', (patch) => {
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'audioDm') app.s.audioDm = value;
      else app.s[key] = value;
    }
    if ('audio' in patch) app.audio.apply(patch.audio.channels);
    if ('settings' in patch) { app.board.applyFogOpacity(); app.board.refreshInteractivity(); }
    if ('initiative' in patch) updateTurnMarker();
    if ('name' in patch) document.title = `${patch.name} – CRITICAL EXPERIENCE`;
    for (const key of Object.keys(patch)) app.emit(key, patch[key]);
  });

  socket.on('presence', (list) => { app.presence = list; app.emit('presence', list); });

  const viewing = (sceneId) => sceneId === app.viewSceneId;

  socket.on('item:add', ({ sceneId, item }) => {
    const scene = app.sceneById(sceneId);
    if (!scene || scene.items.some((i) => i.id === item.id)) return;
    scene.items.push(item);
    if (viewing(sceneId)) {
      app.board.addItem(item);
      // Primer mapa de la escena: encuadrarlo para que nadie se quede mirando al vacío.
      if (item.layer === 'map' && scene.items.filter((i) => i.layer === 'map').length === 1) setTimeout(() => app.board.fitContent(), 250);
    }
    app.emit('items');
  });
  socket.on('item:update', ({ sceneId, id, patch, live }) => {
    const item = app.sceneById(sceneId)?.items.find((i) => i.id === id);
    if (!item) return;
    Object.assign(item, patch);
    if (viewing(sceneId)) app.board.updateItem(item, patch, live);
    if (id === app.selectedId) app.emit('selection', id);
    if (!live) app.emit('items');
  });
  socket.on('item:remove', ({ sceneId, ids }) => {
    const scene = app.sceneById(sceneId);
    if (!scene) return;
    scene.items = scene.items.filter((i) => !ids.includes(i.id));
    if (viewing(sceneId)) app.board.removeItems(ids);
    if (ids.includes(app.selectedId)) app.select(null);
    app.emit('items');
  });
  socket.on('item:order', ({ sceneId, order }) => {
    const scene = app.sceneById(sceneId);
    if (!scene) return;
    const pos = new Map(order.map((id, i) => [id, i]));
    scene.items.sort((a, b) => (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0));
    if (viewing(sceneId)) app.board.applyOrder(order);
  });

  socket.on('fog:add', ({ sceneId, shape }) => {
    const scene = app.sceneById(sceneId);
    if (!scene) return;
    scene.fog.shapes.push(shape);
    if (viewing(sceneId)) app.board.addFog(shape);
  });
  socket.on('fog:remove', ({ sceneId, ids }) => {
    const scene = app.sceneById(sceneId);
    if (!scene) return;
    scene.fog.shapes = scene.fog.shapes.filter((s) => !ids.includes(s.id));
    if (viewing(sceneId)) app.board.renderFog();
  });
  socket.on('fog:set', ({ sceneId, fog }) => {
    const scene = app.sceneById(sceneId);
    if (!scene) return;
    scene.fog = fog;
    if (viewing(sceneId)) app.board.renderFog();
    app.emit('fog');
  });

  socket.on('scene:add', ({ scene }) => { if (!app.sceneById(scene.id)) app.s.scenes.push(scene); app.emit('scenes'); });
  socket.on('scene:update', ({ sceneId, patch }) => {
    const scene = app.sceneById(sceneId);
    if (!scene) return;
    Object.assign(scene, patch);
    if (viewing(sceneId)) { app.board.refreshSceneLook(); app.board.stage.batchDraw(); }
    app.emit('scenes');
  });
  socket.on('scene:remove', ({ id }) => {
    app.s.scenes = app.s.scenes.filter((s) => s.id !== id);
    if (app.viewSceneId === id) app.viewScene(app.s.activeSceneId === id ? app.s.scenes[0].id : app.s.activeSceneId);
    app.emit('scenes');
  });
  socket.on('scene:order', ({ ids }) => {
    const pos = new Map(ids.map((id, i) => [id, i]));
    app.s.scenes.sort((a, b) => (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0));
    app.emit('scenes');
  });
  socket.on('scene:active', ({ id }) => { app.s.activeSceneId = id; app.emit('scenes'); });
  socket.on('scene:load', ({ scene }) => {
    app.s.scenes = [scene];
    app.s.activeSceneId = scene.id;
    app.viewSceneId = scene.id;
    app.select(null);
    app.board.loadScene(scene);
    updateTurnMarker();
    app.emit('scenes');
    toast(`Nueva escena: ${scene.name}`, 'info');
  });

  socket.on('view:sync', (view) => app.board.centerOn(view));
  socket.on('ping', ({ sceneId, x, y, color, name }) => { if (viewing(sceneId)) app.board.ping(x, y, color, name); });
  socket.on('ruler', ({ sceneId, from, color, ruler }) => {
    if (!ruler) return app.board.setRuler(from, null);
    if (viewing(sceneId)) app.board.setRuler(from, ruler, color);
  });

  socket.on('audio:sfx', (sfx) => app.audio.playSfx(sfx));
  socket.on('chat', (msg) => { app.s.chat.push(msg); if (app.s.chat.length > 300) app.s.chat.shift(); app.emit('chat', msg); });
  socket.on('chat:cleared', ({ scope = 'all' } = {}) => {
    app.s.chat = scope === 'all' ? [] : app.s.chat.filter((m) => (scope === 'rolls' ? m.kind !== 'roll' : m.kind === 'roll'));
    app.emit('chat:cleared', scope);
  });
  socket.on('toast', ({ type, text }) => toast(text, type));
  socket.on('reload', () => { toast('El DM ha restaurado una sesión guardada. Recargando…', 'info'); setTimeout(() => location.reload(), 900); });
}

async function syncClock() {
  let best = null;
  for (let i = 0; i < 5; i++) {
    const t0 = Date.now();
    const serverTime = await new Promise((resolve) => app.socket.timeout(3000).emit('time', null, (err, t) => resolve(err ? null : t)));
    const t1 = Date.now();
    if (serverTime == null) continue;
    const rtt = t1 - t0;
    if (!best || rtt < best.rtt) best = { rtt, offset: serverTime - (t0 + rtt / 2) };
  }
  if (best) app.timeOffset = best.offset;
}
setInterval(() => app.socket?.connected && syncClock(), 60000);

app.on('initiative', () => updateTurnMarker());

function updateTurnMarker() {
  const ini = app.s?.initiative;
  const entry = ini && ini.turn >= 0 ? ini.entries[ini.turn] : null;
  app.board?.setTurnItem(entry?.itemId || null);
}

// ---------- Teclado y menú contextual ----------
function wireBoardEvents() {
  app.on('item:contextmenu', ({ item, x, y }) => {
    if (!app.isDM) return;
    contextMenu(x, y, [
      { label: item.hidden ? 'Mostrar a los jugadores' : 'Ocultar a los jugadores', icon: item.hidden ? 'eye' : 'eye-off', hint: 'H', onClick: () => app.updateItem(item.id, { hidden: !item.hidden }) },
      { label: item.locked ? 'Desbloquear' : 'Bloquear', icon: item.locked ? 'lock-open' : 'lock', hint: 'L', onClick: () => { app.updateItem(item.id, { locked: !item.locked }); app.board.refreshInteractivity(); } },
      item.kind === 'image' ? { label: 'Añadir a la iniciativa', icon: 'swords', onClick: () => addToInitiative(item) } : null,
      { label: 'Duplicar', icon: 'copy', hint: 'Ctrl+D', onClick: () => duplicate(item) },
      '-',
      { label: 'Traer al frente', icon: 'chevrons-up', onClick: () => order(item, 'front') },
      { label: 'Enviar al fondo', icon: 'chevrons-down', onClick: () => order(item, 'back') },
      '-',
      { label: 'Eliminar', icon: 'trash-2', danger: true, hint: 'Supr', onClick: () => app.removeItems([item.id]) },
    ]);
  });

  app.on('item:dblclick', async (item) => {
    if (!app.isDM || item.kind !== 'text') return;
    const text = await promptBox('Editar texto', { value: item.text, multiline: true, okLabel: 'Guardar', label: 'Ctrl+Intro para guardar' });
    if (text != null && text.trim()) app.updateItem(item.id, { text: text.trim() });
  });

  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t.closest?.('input, textarea, select, [contenteditable="true"], [data-own-keys]') || document.querySelector('.overlay')) return;
    if (e.key === ' ') { app.board.spaceDown = true; app.board.container.classList.add('panning'); e.preventDefault(); return; }
    const sel = app.selectedId ? app.itemById(app.selectedId) : null;
    const k = e.key.toLowerCase();
    if (e.key === 'Escape') { app.tools.cancel(); app.select(null); return; }
    if (e.key === 'Enter') { app.tools.closePoly(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel && (app.isDM || (sel.kind === 'drawing' && sel.owner === app.me.name))) { e.preventDefault(); app.removeItems([sel.id]); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'd' && sel && app.isDM) { e.preventDefault(); duplicate(sel); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (sel && app.isDM && k === 'h') return app.updateItem(sel.id, { hidden: !sel.hidden });
    if (sel && app.isDM && k === 'l') { app.updateItem(sel.id, { locked: !sel.locked }); app.board.refreshInteractivity(); return; }
    if (sel && app.canMove(sel) && e.key.startsWith('Arrow')) {
      e.preventDefault();
      const step = app.scene().grid.size || 70;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      const pos = { x: sel.x + dx, y: sel.y + dy };
      app.moveItem(sel.id, pos, false);
      app.board.updateItem(sel, pos, false);
      return;
    }
    const tools = { v: 'select', r: 'ruler', d: 'draw', p: 'ping', f: 'fog', t: 'text' };
    if (tools[k]) app.setTool(tools[k]);
  });
  document.addEventListener('keyup', (e) => {
    if (e.key === ' ') { app.board.spaceDown = false; app.board.container.classList.remove('panning'); }
  });
  $('#board').addEventListener('contextmenu', (e) => e.preventDefault());
}

export function duplicate(item) {
  const grid = app.scene().grid;
  const copy = { ...JSON.parse(JSON.stringify(item)), id: uid(), x: item.x + (grid.size || 70), y: item.y };
  app.addItem(copy);
  app.select(copy.id);
}

export function order(item, to) {
  const scene = app.scene();
  const idx = scene.items.indexOf(item);
  scene.items.splice(idx, 1);
  if (to === 'front') scene.items.push(item); else scene.items.unshift(item);
  app.board.applyOrder(scene.items.map((i) => i.id));
  app.send('item:order', { sceneId: scene.id, id: item.id, to });
}

export function addToInitiative(item) {
  const ini = app.s.initiative;
  if (item && ini.entries.some((e) => e.itemId === item.id)) return toast('Ya está en la iniciativa', 'info');
  ini.entries.push({ id: uid(), name: item?.label || 'Criatura', value: 0, itemId: item?.id || null, hidden: !!item?.hidden });
  sortInitiative(ini);
  app.send('initiative:set', { initiative: ini });
  app.emit('initiative', ini);
  toast(`${item?.label || 'Criatura'} añadida a la iniciativa`, 'info', 1800);
}

app.duplicate = duplicate;
app.order = order;
app.addToInitiative = addToInitiative;

window.hoguera = app; // útil para depurar desde la consola del navegador
window.addEventListener('beforeunload', () => app.socket?.disconnect());
start();
