// Tiempo real con Socket.IO: cada acción se valida según el rol y se reparte
// solo a quien debe verla (DM / jugadores / un jugador concreto).
import fs from 'node:fs';
import path from 'node:path';
import { verifyToken } from './auth.js';
import { rollDice } from './dice.js';
import {
  uid, num, str, color, bool, AUDIO_CHANNELS,
  defaultScene, parseYouTubeId, REPEAT_MODES, sanitizeGrid, sanitizeNewItem, sanitizeItemPatch, sanitizeFogShape,
  sanitizeNarrative, sanitizeInitiative, sanitizeHandout,
} from './model.js';
import {
  viewFor, sceneForPlayers, itemVisibleToPlayers, handoutsFor, showingFor,
  initiativeFor, publicAudio, publicSettings, chatVisibleTo,
} from './views.js';

const PLAYER_COLORS = ['#f4b04a', '#7fbf8a', '#6fb3e0', '#e07a9a', '#c9a86a', '#8fd1c4', '#e6895b', '#b7c46a', '#9fa8f0', '#e3c25a'];

export function colorFor(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return PLAYER_COLORS[h % PLAYER_COLORS.length];
}

export function attachRealtime(io, store, { build = null } = {}) {
  const roomAll = (cid) => `c:${cid}`;
  const roomDM = (cid) => `c:${cid}:dm`;
  const roomPl = (cid) => `c:${cid}:pl`;
  const roomUser = (cid, name) => `c:${cid}:u:${name}`;

  // Llamadas de voz/vídeo: quién está dentro de cada campaña (solo en memoria).
  const calls = new Map(); // cid → Map(socketId → { id, name, role, color, mic, cam, deaf })
  const callOf = (cid) => { if (!calls.has(cid)) calls.set(cid, new Map()); return calls.get(cid); };
  const roster = (cid) => [...callOf(cid).values()];
  const iceServers = () => {
    const list = [];
    const stun = (process.env.STUN_URLS ?? 'stun:stun.l.google.com:19302,stun:stun.cloudflare.com:3478').split(',').map((u) => u.trim()).filter(Boolean);
    if (stun.length) list.push({ urls: stun });
    const turn = (process.env.TURN_URLS || '').split(',').map((u) => u.trim()).filter(Boolean);
    if (turn.length) list.push({ urls: turn, username: process.env.TURN_USERNAME || '', credential: process.env.TURN_CREDENTIAL || '' });
    return list;
  };

  const socketsIn = (room) => {
    const ids = io.sockets.adapter.rooms.get(room);
    return ids ? [...ids].map((id) => io.sockets.sockets.get(id)).filter(Boolean) : [];
  };

  const presence = (cid) => {
    const seen = new Map();
    for (const s of socketsIn(roomAll(cid))) {
      const key = `${s.data.role}:${s.data.name}`;
      if (!seen.has(key)) seen.set(key, { name: s.data.name, role: s.data.role, color: s.data.color });
    }
    return [...seen.values()];
  };

  // Reenvía una parte del estado a cada cliente, filtrada según quién es.
  const PARTS = {
    handouts: (c, role, name) => handoutsFor(c, role, name),
    showing: (c, role, name) => showingFor(c, role, name),
    initiative: (c, role) => initiativeFor(c.initiative, role),
    settings: (c, role) => (role === 'dm' ? c.settings : publicSettings(c.settings)),
    audio: (c) => publicAudio(c.audio),
    audioDm: (c, role) => (role === 'dm' ? { playlists: c.audio.playlists, sfx: c.audio.sfx } : undefined),
    assets: (c, role) => (role === 'dm' ? c.assets : undefined),
    name: (c) => c.name,
    narrative: (c, role) => (role === 'dm' ? c.narrative : undefined),
  };

  function push(c, parts, except = null) {
    for (const s of socketsIn(roomAll(c.id))) {
      if (except && s.id === except) continue;
      const patch = {};
      for (const p of parts) {
        const v = PARTS[p](c, s.data.role, s.data.name);
        if (v !== undefined) patch[p] = v;
      }
      if (Object.keys(patch).length) s.emit('patch', patch);
    }
  }

  // Envía un evento de escena: al DM siempre, a los jugadores solo si es la escena activa.
  function emitScene(socket, c, sceneId, event, payload, playerPayload = payload) {
    const exceptId = socket?.id;
    let dm = io.to(roomDM(c.id));
    if (exceptId) dm = dm.except(exceptId);
    dm.emit(event, { sceneId, ...payload });
    if (sceneId === c.activeSceneId && playerPayload) {
      let pl = io.to(roomPl(c.id));
      if (exceptId) pl = pl.except(exceptId);
      pl.emit(event, { sceneId, ...playerPayload });
    }
  }

  function emitChat(c, msg) {
    io.to(roomDM(c.id)).emit('chat', msg);
    if (!msg.private) io.to(roomPl(c.id)).emit('chat', msg);
    else if (msg.role !== 'dm') io.to(roomUser(c.id, msg.from)).emit('chat', msg);
  }

  function addChat(c, msg) {
    c.chat.push(msg);
    if (c.chat.length > 300) c.chat.splice(0, c.chat.length - 300);
    store.touch(c.id);
    emitChat(c, msg);
  }

  // Autoguardado periódico mientras haya gente conectada.
  setInterval(() => {
    for (const c of store.campaigns.values()) {
      if (socketsIn(roomAll(c.id)).length) store.maybeAutoSnapshot(c.id, 20).catch(() => {});
    }
  }, 5 * 60 * 1000).unref();

  io.use((socket, next) => {
    const payload = verifyToken(socket.handshake.auth?.token);
    if (!payload) return next(new Error('auth'));
    const c = store.get(payload.cid);
    if (!c) return next(new Error('notfound'));
    socket.data = { cid: payload.cid, role: payload.role, name: payload.name, color: colorFor(payload.name) };
    next();
  });

  io.on('connection', (socket) => {
    const { cid, role, name } = socket.data;
    const isDM = role === 'dm';
    const C = () => store.get(cid);

    socket.join(roomAll(cid));
    socket.join(isDM ? roomDM(cid) : roomPl(cid));
    socket.join(roomUser(cid, name));

    const c0 = C();
    c0.players[name] = { color: socket.data.color, role, lastSeen: Date.now() };
    socket.emit('init', { me: { name, role, color: socket.data.color }, state: viewFor(c0, role, name), serverTime: Date.now(), build });
    io.to(roomAll(cid)).emit('presence', presence(cid));
    socket.emit('call:roster', roster(cid));

    const fail = (ack, text) => {
      if (typeof ack === 'function') ack({ ok: false, error: text });
      else socket.emit('toast', { type: 'error', text });
    };

    // Registro de manejadores con control de permisos y errores.
    const on = (event, opts, fn) => {
      socket.on(event, async (payload = {}, ack) => {
        try {
          if (opts.dm && !isDM) return fail(ack, 'Solo el DM puede hacer eso');
          const c = C();
          if (!c) return fail(ack, 'La campaña ya no existe');
          const result = await fn(c, payload || {}, ack);
          if (typeof ack === 'function' && result !== undefined) ack(result);
        } catch (err) {
          console.error(`[socket] ${event}:`, err);
          fail(ack, err.message || 'Error inesperado');
        }
      });
    };

    const sceneOf = (c, sceneId) => c.scenes.find((s) => s.id === sceneId);
    const perms = (c) => c.settings.permissions;

    // ---------- Reloj compartido (para sincronizar la música) ----------
    socket.on('time', (_p, ack) => typeof ack === 'function' && ack(Date.now()));

    // ---------- Objetos del tablero ----------
    on('item:add', {}, (c, { sceneId, item: raw }) => {
      const scene = sceneOf(c, sceneId);
      if (!scene) return;
      if (!isDM) {
        if (sceneId !== c.activeSceneId || raw?.kind !== 'drawing' || !perms(c).draw) return;
        raw = { ...raw, owner: name, hidden: false, locked: false, layer: 'drawing' };
      }
      const item = sanitizeNewItem(raw);
      if (!item || scene.items.some((i) => i.id === item.id)) return;
      if (!isDM) item.owner = name;
      if (scene.items.length >= 5000) return fail(null, 'La escena tiene demasiados objetos');
      scene.items.push(item);
      store.touch(cid);
      emitScene(socket, c, sceneId, 'item:add', { item }, item.hidden ? null : { item });
    });

    on('item:update', {}, (c, { sceneId, id, patch, live }) => {
      const scene = sceneOf(c, sceneId);
      const item = scene?.items.find((i) => i.id === id);
      if (!item) return;
      let allowedPatch = patch;
      if (!isDM) {
        if (sceneId !== c.activeSceneId || item.hidden || item.locked) return;
        const p = perms(c);
        const ownsDrawing = item.kind === 'drawing' && item.owner === name;
        const canMoveToken = item.kind === 'image' && item.layer === 'token' &&
          (p.moveTokens === 'all' || (p.moveTokens === 'owned' && item.owner === name));
        if (!ownsDrawing && !canMoveToken) return;
        allowedPatch = { x: patch?.x, y: patch?.y };
        if (allowedPatch.x === undefined) delete allowedPatch.x;
        if (allowedPatch.y === undefined) delete allowedPatch.y;
      }
      const clean = sanitizeItemPatch(item.kind, allowedPatch);
      if (!Object.keys(clean).length) return;
      const before = itemVisibleToPlayers(c, sceneId, item);
      Object.assign(item, clean);
      const after = itemVisibleToPlayers(c, sceneId, item);
      if (!live) store.touch(cid);
      else store.dirty.add(cid);

      io.to(roomDM(cid)).except(socket.id).emit('item:update', { sceneId, id, patch: clean, live: !!live });
      const pl = io.to(roomPl(cid)).except(socket.id);
      if (before && after) pl.emit('item:update', { sceneId, id, patch: clean, live: !!live });
      else if (!before && after) pl.emit('item:add', { sceneId, item });
      else if (before && !after) pl.emit('item:remove', { sceneId, ids: [id] });
    });

    on('item:remove', {}, (c, { sceneId, ids }) => {
      const scene = sceneOf(c, sceneId);
      if (!scene || !Array.isArray(ids)) return;
      const removable = scene.items.filter((i) => ids.includes(i.id) &&
        (isDM || (sceneId === c.activeSceneId && i.kind === 'drawing' && i.owner === name && !i.hidden)));
      if (!removable.length) return;
      scene.items = scene.items.filter((i) => !removable.includes(i));
      store.touch(cid);
      const visibleIds = removable.filter((i) => !i.hidden).map((i) => i.id);
      emitScene(socket, c, sceneId, 'item:remove', { ids: removable.map((i) => i.id) }, visibleIds.length ? { ids: visibleIds } : null);
    });

    on('item:order', { dm: true }, (c, { sceneId, id, to }) => {
      const scene = sceneOf(c, sceneId);
      const idx = scene?.items.findIndex((i) => i.id === id);
      if (idx == null || idx < 0) return;
      const [item] = scene.items.splice(idx, 1);
      const target = { front: scene.items.length, back: 0, forward: Math.min(scene.items.length, idx + 1), backward: Math.max(0, idx - 1) }[to] ?? idx;
      scene.items.splice(target, 0, item);
      store.touch(cid);
      const order = scene.items.map((i) => i.id);
      emitScene(socket, c, sceneId, 'item:order', { order }, { order: scene.items.filter((i) => !i.hidden).map((i) => i.id) });
    });

    on('drawings:clear', {}, (c, { sceneId, scope }) => {
      const scene = sceneOf(c, sceneId);
      if (!scene) return;
      const all = scope === 'all' && isDM;
      const removed = scene.items.filter((i) => i.kind === 'drawing' && (all || i.owner === name));
      if (!removed.length) return;
      scene.items = scene.items.filter((i) => !removed.includes(i));
      store.touch(cid);
      const visibleIds = removed.filter((i) => !i.hidden).map((i) => i.id);
      emitScene(null, c, sceneId, 'item:remove', { ids: removed.map((i) => i.id) }, visibleIds.length ? { ids: visibleIds } : null);
    });

    // ---------- Niebla de guerra ----------
    on('fog:add', { dm: true }, (c, { sceneId, shape }) => {
      const scene = sceneOf(c, sceneId);
      const clean = sanitizeFogShape(shape);
      if (!scene || !clean) return;
      scene.fog.shapes.push(clean);
      store.touch(cid);
      emitScene(socket, c, sceneId, 'fog:add', { shape: clean });
    });

    on('fog:remove', { dm: true }, (c, { sceneId, ids }) => {
      const scene = sceneOf(c, sceneId);
      if (!scene || !Array.isArray(ids)) return;
      scene.fog.shapes = scene.fog.shapes.filter((s) => !ids.includes(s.id));
      store.touch(cid);
      emitScene(socket, c, sceneId, 'fog:remove', { ids });
    });

    on('fog:update', { dm: true }, (c, { sceneId, patch }) => {
      const scene = sceneOf(c, sceneId);
      if (!scene || !patch) return;
      const clean = {};
      if ('enabled' in patch) clean.enabled = bool(patch.enabled);
      if ('fillAll' in patch) clean.fillAll = bool(patch.fillAll);
      if ('color' in patch) clean.color = color(patch.color, scene.fog.color);
      if (patch.clear === true) scene.fog.shapes = [];
      Object.assign(scene.fog, clean);
      store.touch(cid);
      emitScene(null, c, sceneId, 'fog:set', { fog: scene.fog });
    });

    // ---------- Escenas ----------
    const cloneScene = (scene) => {
      const copy = JSON.parse(JSON.stringify(scene));
      copy.id = uid();
      copy.name = `${scene.name} (copia)`;
      copy.createdAt = Date.now();
      for (const i of copy.items) i.id = uid();
      for (const f of copy.fog.shapes) f.id = uid();
      return copy;
    };

    on('scene:create', { dm: true }, (c, { name: sceneName, grid, copyFrom }) => {
      const source = copyFrom ? sceneOf(c, copyFrom) : null;
      const scene = source ? cloneScene(source) : defaultScene(str(sceneName, 80) || 'Escena nueva');
      if (grid) scene.grid = sanitizeGrid(grid, scene.grid);
      c.scenes.push(scene);
      store.touch(cid);
      io.to(roomDM(cid)).emit('scene:add', { scene });
      return { ok: true, id: scene.id };
    });

    on('scene:update', { dm: true }, (c, { id, patch }) => {
      const scene = sceneOf(c, id);
      if (!scene || !patch) return;
      const clean = {};
      if ('name' in patch) clean.name = str(patch.name, 80) || scene.name;
      if ('bg' in patch) clean.bg = color(patch.bg, scene.bg);
      if ('grid' in patch) clean.grid = sanitizeGrid(patch.grid, scene.grid);
      Object.assign(scene, clean);
      store.touch(cid);
      emitScene(null, c, id, 'scene:update', { patch: clean });
    });

    on('scene:delete', { dm: true }, (c, { id }) => {
      if (c.scenes.length <= 1) return fail(null, 'Tiene que quedar al menos una escena');
      const idx = c.scenes.findIndex((s) => s.id === id);
      if (idx < 0) return;
      c.scenes.splice(idx, 1);
      io.to(roomDM(cid)).emit('scene:remove', { id });
      if (c.activeSceneId === id) activateScene(c, c.scenes[0].id);
      store.touch(cid);
    });

    on('scene:reorder', { dm: true }, (c, { ids }) => {
      if (!Array.isArray(ids)) return;
      const byId = new Map(c.scenes.map((s) => [s.id, s]));
      const ordered = ids.map((id) => byId.get(id)).filter(Boolean);
      for (const s of c.scenes) if (!ordered.includes(s)) ordered.push(s);
      c.scenes = ordered;
      store.touch(cid);
      io.to(roomDM(cid)).emit('scene:order', { ids: c.scenes.map((s) => s.id) });
    });

    function activateScene(c, id) {
      const scene = sceneOf(c, id);
      if (!scene) return;
      c.activeSceneId = id;
      store.touch(cid);
      io.to(roomDM(cid)).emit('scene:active', { id });
      io.to(roomPl(cid)).emit('scene:load', { scene: sceneForPlayers(scene) });
    }
    on('scene:activate', { dm: true }, (c, { id }) => activateScene(c, id));

    // ---------- Vista, pings y regla (efímeros, no se guardan) ----------
    on('view:sync', { dm: true }, (c, { sceneId, cx, cy, scale }) => {
      if (sceneId !== c.activeSceneId) return;
      io.to(roomPl(cid)).emit('view:sync', { cx: num(cx), cy: num(cy), scale: num(scale, 1, 0.02, 20) });
    });

    on('ping', {}, (c, { sceneId, x, y }) => {
      if (!isDM && (sceneId !== c.activeSceneId || !perms(c).ping)) return;
      emitScene(socket, c, sceneId, 'ping', { x: num(x), y: num(y), color: socket.data.color, name });
    });

    on('ruler', {}, (c, { sceneId, ruler }) => {
      if (!isDM && (sceneId !== c.activeSceneId || !perms(c).ruler)) return;
      const clean = ruler ? {
        shape: ['line', 'circle', 'cone', 'square'].includes(ruler.shape) ? ruler.shape : 'line',
        points: Array.isArray(ruler.points) ? ruler.points.slice(0, 40).map((v) => num(v)) : [],
        text: str(ruler.text, 40),
      } : null;
      emitScene(socket, c, sceneId, 'ruler', { from: socket.id, name, color: socket.data.color, ruler: clean });
    });

    // ---------- Música y sonido sincronizados ----------
    const channelOf = (c, ch) => (AUDIO_CHANNELS.includes(ch) ? c.audio.channels[ch] : null);
    const nowPosition = (ch) => (ch.playing ? ch.position + (Date.now() - ch.updatedAt) / 1000 : ch.position);
    // Pistas: archivos de audio subidos o enlaces de YouTube.
    const audioAsset = (c, id) => c.assets.find((a) => a.id === id && (a.type === 'audio' || a.type === 'youtube'));
    const fileAudioAsset = (c, id) => c.assets.find((a) => a.id === id && a.type === 'audio');

    function setTrack(ch, asset) {
      ch.trackId = asset.id;
      ch.file = asset.type === 'audio' ? asset.file : null;
      ch.videoId = asset.type === 'youtube' ? asset.videoId : null;
      ch.name = asset.name;
      ch.position = 0;
      ch.updatedAt = Date.now();
    }

    on('audio:set', { dm: true }, (c, { channel, patch = {} }) => {
      const ch = channelOf(c, channel);
      if (!ch) return;
      let position = nowPosition(ch);
      if (patch.trackId) {
        const asset = audioAsset(c, patch.trackId);
        if (!asset) return fail(null, 'Esa pista ya no está en la biblioteca');
        setTrack(ch, asset);
        position = 0;
        if (!('playing' in patch)) ch.playing = true;
      }
      if ('position' in patch) position = num(patch.position, 0, 0, 1e6);
      if ('playing' in patch) ch.playing = bool(patch.playing) && !!(ch.file || ch.videoId);
      if ('volume' in patch) ch.volume = num(patch.volume, 0.8, 0, 1);
      if ('loop' in patch && !('repeat' in patch)) patch.repeat = bool(patch.loop) ? 'one' : 'off';
      if ('repeat' in patch && REPEAT_MODES.includes(patch.repeat)) {
        ch.repeat = patch.repeat;
        ch.loop = ch.repeat === 'one';
      }
      if (patch.stop) { ch.playing = false; position = 0; }
      ch.position = position;
      ch.updatedAt = Date.now();
      store.touch(cid);
      push(c, ['audio']);
    });

    on('audio:next', { dm: true }, (c, { channel, fromTrackId, dir = 1, auto = false }) => {
      const ch = channelOf(c, channel);
      if (!ch) return;
      if (fromTrackId && fromTrackId !== ch.trackId) return; // otro DM ya avanzó
      const list = c.audio.playlists[channel].filter((id) => audioAsset(c, id));
      if (!list.length) {
        // La pista que suena no está en ninguna lista: al acabar, con «Repetir lista» vuelve a
        // empezar ella sola; si no, se para (antes se quedaba «sonando» en silencio).
        if (!auto) return;
        const current = audioAsset(c, ch.trackId);
        if (ch.repeat === 'all' && current) { setTrack(ch, current); ch.playing = true; }
        else { ch.playing = false; ch.position = 0; ch.updatedAt = Date.now(); }
        store.touch(cid);
        push(c, ['audio']);
        return;
      }
      const idx = list.indexOf(ch.trackId);
      let next = idx + (dir < 0 ? -1 : 1);
      // Al acabar la lista: con «Repetir lista» vuelve a la primera; si no, se para.
      if (auto && next >= list.length && ch.repeat !== 'all') {
        ch.playing = false; ch.position = 0; ch.updatedAt = Date.now();
      } else {
        next = (next + list.length) % list.length;
        setTrack(ch, audioAsset(c, list[next]));
        ch.playing = true;
      }
      store.touch(cid);
      push(c, ['audio']);
    });

    on('audio:playlist', { dm: true }, (c, { channel, ids }) => {
      if (!AUDIO_CHANNELS.includes(channel) || !Array.isArray(ids)) return;
      c.audio.playlists[channel] = ids.filter((id) => audioAsset(c, id)).slice(0, 300);
      store.touch(cid);
      push(c, ['audioDm']);
    });

    on('audio:sfxlist', { dm: true }, (c, { ids }) => {
      if (!Array.isArray(ids)) return;
      c.audio.sfx = ids.filter((id) => fileAudioAsset(c, id)).slice(0, 100);
      store.touch(cid);
      push(c, ['audioDm']);
    });

    on('audio:sfx', { dm: true }, (c, { assetId, volume }) => {
      const asset = fileAudioAsset(c, assetId);
      if (!asset) return;
      io.to(roomAll(cid)).emit('audio:sfx', { file: asset.file, name: asset.name, volume: num(volume, 1, 0, 1) });
    });

    // ---------- Documentos (handouts) ----------
    on('handout:create', { dm: true }, (c, payload) => {
      const asset = payload.assetId ? c.assets.find((a) => a.id === payload.assetId) : null;
      const kind = asset ? (asset.type === 'pdf' ? 'pdf' : 'image') : 'text';
      const h = sanitizeHandout({ title: payload.title || asset?.name || 'Documento', kind, file: asset?.file || null, assetId: asset?.id || null, text: payload.text || '', sharedWith: [] },
        { id: uid(), createdAt: Date.now(), sharedWith: [] });
      c.handouts.push(h);
      store.touch(cid);
      push(c, ['handouts']);
      return { ok: true, id: h.id };
    });

    on('handout:update', { dm: true }, (c, { id, patch }) => {
      const h = c.handouts.find((x) => x.id === id);
      if (!h || !patch) return;
      const { kind, file, assetId, ...rest } = patch;
      Object.assign(h, sanitizeHandout(rest, h));
      store.touch(cid);
      push(c, ['handouts', 'showing']);
    });

    on('handout:delete', { dm: true }, (c, { id }) => {
      c.handouts = c.handouts.filter((h) => h.id !== id);
      if (c.showing?.handoutId === id) c.showing = null;
      store.touch(cid);
      push(c, ['handouts', 'showing']);
    });

    const normalizeTargets = (to) => (to === 'all' ? 'all' : Array.isArray(to) ? to.map((n) => str(n, 40)).filter(Boolean) : 'all');

    on('handout:show', { dm: true }, (c, { id, to, page }) => {
      const h = c.handouts.find((x) => x.id === id);
      if (!h) return;
      const targets = normalizeTargets(to);
      if (targets === 'all') h.sharedWith = 'all';
      else if (h.sharedWith !== 'all') h.sharedWith = [...new Set([...(h.sharedWith || []), ...targets])];
      c.showing = { handoutId: h.id, to: targets, page: num(page, 1, 1, 9999), ts: Date.now() };
      store.touch(cid);
      push(c, ['handouts', 'showing']);
    });

    on('handout:page', { dm: true }, (c, { page }) => {
      if (!c.showing) return;
      c.showing.page = num(page, 1, 1, 9999);
      c.showing.ts = Date.now();
      push(c, ['showing']);
    });

    on('handout:hide', { dm: true }, (c) => {
      c.showing = null;
      store.touch(cid);
      push(c, ['showing']);
    });

    // Leer en voz alta una descripción de la narrativa: aparece a los jugadores y queda en el chat.
    on('narrate', { dm: true }, (c, { title, text, to }) => {
      const body = str(text, 20000).trim();
      if (!body) return;
      const targets = normalizeTargets(to);
      c.showing = { handoutId: null, to: targets, title: str(title, 160), text: body, ts: Date.now() };
      const msg = { id: uid(), ts: Date.now(), from: name, role, color: socket.data.color, kind: 'narration', title: str(title, 160), text: body, private: targets !== 'all' };
      addChat(c, msg);
      push(c, ['showing']);
    });

    // ---------- Narrativa privada del DM ----------
    on('narrative:set', { dm: true }, (c, { narrative }) => {
      c.narrative = sanitizeNarrative(narrative);
      store.touch(cid);
      io.to(roomDM(cid)).except(socket.id).emit('patch', { narrative: c.narrative });
    });

    // ---------- Iniciativa ----------
    // Pasar turno: el DM siempre; un jugador solo cuando es el turno de una ficha suya.
    // expectId evita pasar dos turnos si dos personas pulsan a la vez.
    const ownsEntry = (c, entry) => !!entry?.itemId && c.scenes.some((sc) => sc.items.some((i) => i.id === entry.itemId && i.owner === name));
    on('initiative:next', {}, (c, { dir = 1, expectId } = {}) => {
      const I = c.initiative;
      if (!I.entries.length) return { ok: false, error: 'No hay nadie en la iniciativa' };
      const current = I.entries[I.turn];
      if (expectId && current?.id !== expectId) return { ok: true, stale: true };
      if (!isDM && (dir !== 1 || !ownsEntry(c, current))) return { ok: false, error: 'Solo puedes pasar tu propio turno' };
      let t = I.turn + (dir < 0 ? -1 : 1);
      if (t >= I.entries.length) { t = 0; I.round = Math.min(9999, I.round + 1); }
      if (t < 0) { t = I.entries.length - 1; I.round = Math.max(1, I.round - 1); }
      I.turn = t;
      store.touch(cid);
      push(c, ['initiative']);
      return { ok: true, turn: t, round: I.round };
    });

    on('initiative:set', { dm: true }, (c, { initiative }) => {
      c.initiative = sanitizeInitiative(initiative);
      store.touch(cid);
      push(c, ['initiative'], socket.id);
    });

    // ---------- Chat y dados ----------
    function doRoll(c, expr, isPrivate) {
      const roll = rollDice(expr);
      addChat(c, { id: uid(), ts: Date.now(), from: name, role, color: socket.data.color, kind: 'roll', roll, private: !!isPrivate });
    }

    on('chat:send', {}, (c, { text, private: priv }) => {
      const t = str(text, 2000).trim();
      if (!t) return;
      const m = /^\/(r|roll|tirar|t|gr|ocult[ao])\s+(.+)$/i.exec(t);
      if (m) {
        const hidden = /^(gr|ocult)/i.test(m[1]);
        return doRoll(c, m[2], hidden || priv);
      }
      addChat(c, { id: uid(), ts: Date.now(), from: name, role, color: socket.data.color, kind: 'text', text: t, private: !!priv });
    });

    on('dice:roll', {}, (c, { expr, private: priv }) => doRoll(c, str(expr, 200), priv));

    // Vaciar: todo, solo las tiradas ('rolls') o solo los mensajes ('messages').
    on('chat:clear', { dm: true }, (c, { scope } = {}) => {
      const which = scope === 'rolls' || scope === 'messages' ? scope : 'all';
      c.chat = which === 'all' ? [] : c.chat.filter((m) => (which === 'rolls' ? m.kind !== 'roll' : m.kind === 'roll'));
      store.touch(cid);
      io.to(roomAll(cid)).emit('chat:cleared', { scope: which });
    });

    // ---------- Ajustes ----------
    on('settings:set', { dm: true }, (c, { patch = {} }) => {
      if ('name' in patch) c.name = str(patch.name, 100) || c.name;
      if (patch.permissions) {
        const p = patch.permissions;
        const cur = c.settings.permissions;
        if (['all', 'owned', 'none'].includes(p.moveTokens)) cur.moveTokens = p.moveTokens;
        for (const k of ['draw', 'ruler', 'ping']) if (k in p) cur[k] = bool(p[k]);
      }
      if ('dmFogOpacity' in patch) c.settings.dmFogOpacity = num(patch.dmFogOpacity, 0.45, 0.05, 0.95);
      store.touch(cid);
      push(c, ['settings', 'name']);
    });

    // ---------- Sesiones guardadas ----------
    on('snapshot:create', { dm: true }, async (c, { label }) => {
      store.saveNow(cid);
      const meta = await store.createSnapshot(cid, str(label, 120), false);
      return { ok: true, meta };
    });
    on('snapshot:list', { dm: true }, async () => ({ ok: true, list: await store.listSnapshots(cid) }));
    on('snapshot:delete', { dm: true }, async (c, { id }) => { await store.deleteSnapshot(cid, str(id, 100)); return { ok: true }; });
    on('snapshot:restore', { dm: true }, async (c, { id }) => {
      const ok = await store.restoreSnapshot(cid, str(id, 100));
      if (!ok) return { ok: false, error: 'No se encontró esa sesión' };
      io.to(roomAll(cid)).emit('reload');
      return { ok: true };
    });

    // ---------- Biblioteca ----------
    on('asset:update', { dm: true }, (c, { id, patch = {} }) => {
      const a = c.assets.find((x) => x.id === id);
      if (!a) return;
      if ('name' in patch) a.name = str(patch.name, 120) || a.name;
      if ('folder' in patch) a.folder = str(patch.folder, 60);
      store.touch(cid);
      push(c, ['assets']);
    });

    // Añadir un enlace de YouTube a la biblioteca. El título se pide a YouTube (oEmbed) si hay internet.
    on('asset:youtube', { dm: true }, async (c, { url, name: given, folder }) => {
      const videoId = parseYouTubeId(url);
      if (!videoId) return { ok: false, error: 'Ese enlace no parece de un vídeo de YouTube' };
      const existing = c.assets.find((a) => a.type === 'youtube' && a.videoId === videoId);
      if (existing) return { ok: true, asset: existing, existed: true };
      let title = str(given, 120).trim();
      if (!title) {
        try {
          const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + videoId)}`, { signal: AbortSignal.timeout(4000) });
          if (res.ok) title = str((await res.json()).title, 120);
        } catch { /* sin internet o vídeo privado: se usa un nombre genérico */ }
        c = C(); // mientras se esperaba a YouTube pudo restaurarse una copia
        if (!c) return { ok: false, error: 'La campaña ya no existe' };
        const again = c.assets.find((a) => a.type === 'youtube' && a.videoId === videoId);
        if (again) return { ok: true, asset: again, existed: true };
      }
      const asset = { id: uid(), name: title || `Vídeo de YouTube (${videoId})`, type: 'youtube', videoId, url: `https://www.youtube.com/watch?v=${videoId}`, folder: str(folder, 60), createdAt: Date.now() };
      c.assets.push(asset);
      store.touch(cid);
      push(c, ['assets']);
      return { ok: true, asset };
    });

    // Mover uno o varios archivos a una carpeta ('' = sin carpeta).
    on('asset:move', { dm: true }, (c, { ids, folder }) => {
      if (!Array.isArray(ids)) return;
      const set = new Set(ids.map(String));
      const target = str(folder, 60).trim();
      let n = 0;
      for (const a of c.assets) if (set.has(a.id)) { a.folder = target; n++; }
      if (!n) return { ok: true, moved: 0 };
      store.touch(cid);
      push(c, ['assets']);
      return { ok: true, moved: n };
    });

    // Eliminar uno o varios archivos. Lo que los usaba se limpia para que nada quede roto:
    // objetos del tablero, documentos, listas de música y lo que esté sonando.
    on('asset:delete', { dm: true }, (c, { id, ids }) => {
      const wanted = new Set((Array.isArray(ids) ? ids : [id]).map(String));
      const gone = c.assets.filter((x) => wanted.has(x.id));
      if (!gone.length) return { ok: true, removed: 0 };
      const goneIds = new Set(gone.map((a) => a.id));
      const goneFiles = new Set(gone.map((a) => a.file).filter(Boolean));
      const uses = (o) => goneIds.has(o.assetId) || (o.file && goneFiles.has(o.file)) || (o.src && goneFiles.has(o.src));
      c.assets = c.assets.filter((x) => !goneIds.has(x.id));

      let items = 0;
      for (const scene of c.scenes) {
        const removed = scene.items.filter(uses);
        if (!removed.length) continue;
        items += removed.length;
        scene.items = scene.items.filter((i) => !removed.includes(i));
        const visibleIds = removed.filter((i) => !i.hidden).map((i) => i.id);
        emitScene(null, c, scene.id, 'item:remove', { ids: removed.map((i) => i.id) }, visibleIds.length ? { ids: visibleIds } : null);
      }

      const parts = new Set(['assets', 'audioDm']);
      const handouts = c.handouts.filter(uses);
      if (handouts.length) {
        const hIds = new Set(handouts.map((x) => x.id));
        c.handouts = c.handouts.filter((x) => !hIds.has(x.id));
        if (c.showing?.handoutId && hIds.has(c.showing.handoutId)) c.showing = null;
        parts.add('handouts').add('showing');
      }

      for (const ch of AUDIO_CHANNELS) {
        c.audio.playlists[ch] = c.audio.playlists[ch].filter((x) => !goneIds.has(x));
        const st = c.audio.channels[ch];
        if (goneIds.has(st.trackId)) {
          Object.assign(st, { trackId: null, file: null, videoId: null, name: null, playing: false, position: 0, updatedAt: Date.now() });
          parts.add('audio');
        }
      }
      c.audio.sfx = c.audio.sfx.filter((x) => !goneIds.has(x));

      for (const f of goneFiles) fs.promises.unlink(path.join(store.assetsDir(cid), f)).catch(() => {});
      store.touch(cid);
      push(c, [...parts]);
      return { ok: true, removed: gone.length, items, handouts: handouts.length };
    });

    // ---------- Llamada de voz y vídeo (señalización WebRTC) ----------
    // El audio y el vídeo viajan directamente entre navegadores; el servidor solo presenta a unos con otros.
    const leaveCall = () => {
      const call = callOf(cid);
      if (!call.delete(socket.id)) return;
      io.to(roomAll(cid)).emit('call:roster', roster(cid));
    };

    socket.on('call:config', (_p, ack) => typeof ack === 'function' && ack({ ok: true, iceServers: iceServers() }));

    on('call:join', {}, (c, { mic, cam }) => {
      const call = callOf(cid);
      if (call.size >= 16 && !call.has(socket.id)) return { ok: false, error: 'La llamada está llena (16 personas)' };
      const peers = [...call.values()];
      call.set(socket.id, { id: socket.id, name, role, color: socket.data.color, mic: !!mic, cam: !!cam, deaf: false });
      io.to(roomAll(cid)).emit('call:roster', roster(cid));
      return { ok: true, peers };
    });

    on('call:leave', {}, () => { leaveCall(); return { ok: true }; });

    on('call:state', {}, (c, patch) => {
      const me = callOf(cid).get(socket.id);
      if (!me) return;
      for (const k of ['mic', 'cam', 'deaf']) if (k in patch) me[k] = !!patch[k];
      io.to(roomAll(cid)).emit('call:roster', roster(cid));
    });

    socket.on('call:signal', ({ to, data } = {}) => {
      const call = callOf(cid);
      if (!call.has(socket.id) || !call.has(to) || !data || typeof data !== 'object') return;
      const size = JSON.stringify(data).length;
      if (size > 100000) return;
      io.to(to).emit('call:signal', { from: socket.id, data });
    });

    on('call:mute', { dm: true }, (c, { id }) => {
      if (!callOf(cid).has(id)) return;
      io.to(id).emit('call:force-mute', { by: name });
    });

    // ---------- Desconexión ----------
    socket.on('disconnect', () => {
      leaveCall();
      const c = C();
      if (!c) return;
      if (c.players[name]) c.players[name].lastSeen = Date.now();
      io.to(roomAll(cid)).emit('presence', presence(cid));
      io.to(roomAll(cid)).emit('ruler', { sceneId: null, from: socket.id, ruler: null });
      if (!socketsIn(roomAll(cid)).length) {
        store.saveNow(cid);
        store.maybeAutoSnapshot(cid, 0).catch(() => {});
      }
    });
  });

  return { push, presence };
}
