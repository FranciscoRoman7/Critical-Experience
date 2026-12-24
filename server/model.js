// Plantillas y validación del modelo de datos de una campaña.
import crypto from 'node:crypto';

export const uid = () => crypto.randomUUID();

export const GRID_TYPES = ['none', 'square', 'hex-pointy', 'hex-flat', 'iso', 'dimetric'];
export const MEASUREMENTS = ['chebyshev', 'alternating', 'euclidean', 'manhattan'];
export const ITEM_LAYERS = ['map', 'prop', 'token', 'drawing', 'text'];
export const AUDIO_CHANNELS = ['music', 'ambience'];

export function defaultGrid() {
  return {
    type: 'square',
    size: 70,
    offsetX: 0,
    offsetY: 0,
    color: '#000000',
    opacity: 0.35,
    lineWidth: 1,
    style: 'solid',
    scale: 5,
    unit: 'ft',
    measurement: 'alternating',
    snap: true,
  };
}

export function defaultScene(name = 'Escena nueva') {
  return {
    id: uid(),
    name,
    bg: '#2b3140',
    grid: defaultGrid(),
    fog: { enabled: true, fillAll: false, color: '#0e1118', shapes: [] },
    items: [],
    createdAt: Date.now(),
  };
}

// Modos al terminar una pista: 'off' pasa a la siguiente y se para al final de la lista,
// 'all' vuelve a empezar la lista, 'one' repite la misma pista. `loop` se mantiene por compatibilidad.
export const REPEAT_MODES = ['off', 'all', 'one'];
export function defaultChannel(repeat = 'all') {
  return { trackId: null, file: null, videoId: null, name: null, playing: false, position: 0, updatedAt: Date.now(), volume: 0.8, repeat, loop: repeat === 'one' };
}

// Saca el identificador de vídeo de cualquier enlace habitual de YouTube (o lo acepta tal cual).
export function parseYouTubeId(input) {
  const s = String(input || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  let u;
  try { u = new URL(s); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else {
      const m = u.pathname.match(/^\/(embed|shorts|live|v)\/([^/?#]+)/);
      if (m) id = m[2];
    }
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

export function defaultNarrativeSession(title = 'Partida nueva') {
  const act = (n) => ({ id: uid(), title: `Acto ${n}`, outline: '', blocks: [] });
  return { id: uid(), title, acts: [act('I'), act('II'), act('III')], dmGuide: '', createdAt: Date.now() };
}

export function defaultCampaign({ name, playerHash, dmHash, owner = null }) {
  const scene = defaultScene('Primera escena');
  return {
    version: 1,
    id: uid().slice(0, 8) + uid().slice(0, 4),
    name: name || 'Campaña sin nombre',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    auth: { player: playerHash, dm: dmHash },
    owner, // id de la cuenta que la creó (DM principal)
    members: {}, // id de cuenta → 'dm' | 'player' (quien ha entrado con su cuenta)
    settings: {
      permissions: { moveTokens: 'all', draw: true, ruler: true, ping: true },
      dmFogOpacity: 0.45,
    },
    activeSceneId: scene.id,
    scenes: [scene],
    assets: [],
    audio: {
      channels: { music: defaultChannel('all'), ambience: defaultChannel('one') },
      playlists: { music: [], ambience: [] },
      sfx: [],
    },
    handouts: [],
    showing: null,
    narrative: { general: '', sessions: [defaultNarrativeSession('Partida 1')] },
    initiative: { round: 1, turn: 0, entries: [] },
    chat: [],
    players: {},
  };
}

// ---------- Validación ----------
const num = (v, def = 0, min = -1e7, max = 1e7) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
};
const str = (v, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '');
const color = (v, def) => (typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : def);
const bool = (v) => v === true;
const fileName = (v) => (typeof v === 'string' && /^[a-zA-Z0-9._-]{1,120}$/.test(v) ? v : null);

export function sanitizeGrid(input, base = defaultGrid()) {
  const g = { ...base };
  if (!input || typeof input !== 'object') return g;
  if ('type' in input && GRID_TYPES.includes(input.type)) g.type = input.type;
  if ('size' in input) g.size = num(input.size, base.size, 8, 1000);
  if ('offsetX' in input) g.offsetX = num(input.offsetX, 0, -10000, 10000);
  if ('offsetY' in input) g.offsetY = num(input.offsetY, 0, -10000, 10000);
  if ('color' in input) g.color = color(input.color, base.color);
  if ('opacity' in input) g.opacity = num(input.opacity, base.opacity, 0, 1);
  if ('lineWidth' in input) g.lineWidth = num(input.lineWidth, 1, 0.5, 10);
  if ('style' in input && ['solid', 'dashed', 'dotted'].includes(input.style)) g.style = input.style;
  if ('scale' in input) g.scale = num(input.scale, 5, 0.01, 10000);
  if ('unit' in input) g.unit = str(input.unit, 12) || 'ft';
  if ('measurement' in input && MEASUREMENTS.includes(input.measurement)) g.measurement = input.measurement;
  if ('snap' in input) g.snap = bool(input.snap);
  return g;
}

function sanitizePoints(points) {
  if (!Array.isArray(points)) return [];
  return points.slice(0, 20000).map((p) => num(p, 0)).map((p) => Math.round(p * 10) / 10);
}

// Campos que cualquier objeto del tablero puede tener.
const COMMON_FIELDS = ['x', 'y', 'w', 'h', 'rotation', 'hidden', 'locked', 'label', 'layer', 'owner'];
const KIND_FIELDS = {
  image: ['src', 'assetId', 'ring', 'flipX', 'showLabel'],
  drawing: ['shape', 'points', 'stroke', 'strokeWidth', 'fill', 'opacity'],
  text: ['text', 'fontSize', 'color', 'bg', 'align'],
};

export function sanitizeItemPatch(kind, patch) {
  const out = {};
  if (!patch || typeof patch !== 'object') return out;
  const allowed = [...COMMON_FIELDS, ...(KIND_FIELDS[kind] || [])];
  for (const key of allowed) {
    if (!(key in patch)) continue;
    const v = patch[key];
    switch (key) {
      case 'x': case 'y': out[key] = num(v, 0); break;
      case 'w': case 'h': out[key] = num(v, 70, 1, 50000); break;
      case 'rotation': out[key] = num(v, 0, -3600, 3600); break;
      case 'hidden': case 'locked': case 'flipX': case 'showLabel': out[key] = bool(v); break;
      case 'label': out[key] = str(v, 80); break;
      case 'owner': out[key] = v ? str(v, 40) : null; break;
      case 'layer': if (ITEM_LAYERS.includes(v)) out[key] = v; break;
      case 'src': { const f = fileName(v); if (f) out[key] = f; break; }
      case 'assetId': out[key] = str(v, 64); break;
      case 'ring': out[key] = v ? color(v, null) : null; break;
      case 'shape': if (['path', 'line', 'rect', 'ellipse', 'arrow'].includes(v)) out[key] = v; break;
      case 'points': out[key] = sanitizePoints(v); break;
      case 'stroke': out[key] = color(v, '#f4b04a'); break;
      case 'strokeWidth': out[key] = num(v, 4, 0.5, 200); break;
      case 'fill': out[key] = v ? color(v, null) : null; break;
      case 'opacity': out[key] = num(v, 1, 0.05, 1); break;
      case 'text': out[key] = str(v, 5000); break;
      case 'fontSize': out[key] = num(v, 24, 6, 400); break;
      case 'color': out[key] = color(v, '#e9dfc8'); break;
      case 'bg': out[key] = v ? color(v, null) : null; break;
      case 'align': if (['left', 'center', 'right'].includes(v)) out[key] = v; break;
    }
  }
  return out;
}

export function sanitizeNewItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = ['image', 'drawing', 'text'].includes(raw.kind) ? raw.kind : null;
  if (!kind) return null;
  const base = {
    id: typeof raw.id === 'string' && /^[a-zA-Z0-9-]{8,64}$/.test(raw.id) ? raw.id : uid(),
    kind,
    layer: kind === 'drawing' ? 'drawing' : kind === 'text' ? 'text' : 'token',
    x: 0, y: 0, w: 70, h: 70, rotation: 0,
    hidden: false, locked: false, label: '', owner: null,
  };
  if (kind === 'image') Object.assign(base, { src: null, assetId: null, ring: null, flipX: false, showLabel: true });
  if (kind === 'drawing') Object.assign(base, { shape: 'path', points: [], stroke: '#f4b04a', strokeWidth: 4, fill: null, opacity: 1 });
  if (kind === 'text') Object.assign(base, { text: 'Texto', fontSize: 28, color: '#e9dfc8', bg: null, align: 'left' });
  const item = { ...base, ...sanitizeItemPatch(kind, raw) };
  if (kind === 'image' && !item.src) return null;
  return item;
}

export function sanitizeFogShape(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = ['rect', 'poly', 'ellipse', 'stroke'].includes(raw.type) ? raw.type : null;
  if (!type) return null;
  return {
    id: typeof raw.id === 'string' && raw.id.length <= 64 ? raw.id : uid(),
    type,
    mode: raw.mode === 'reveal' ? 'reveal' : 'hide',
    x: num(raw.x), y: num(raw.y), w: num(raw.w, 0, -1e6, 1e6), h: num(raw.h, 0, -1e6, 1e6),
    points: sanitizePoints(raw.points),
    strokeWidth: num(raw.strokeWidth, 70, 1, 5000),
  };
}

export function sanitizeNarrative(raw) {
  // La narrativa es solo del DM: se guarda tal cual pero limitando tamaño y forma.
  const out = { general: str(raw?.general, 200000), sessions: [] };
  const sessions = Array.isArray(raw?.sessions) ? raw.sessions.slice(0, 200) : [];
  for (const s of sessions) {
    out.sessions.push({
      id: str(s.id, 64) || uid(),
      title: str(s.title, 120) || 'Partida',
      dmGuide: str(s.dmGuide, 200000),
      createdAt: num(s.createdAt, Date.now(), 0, 1e15),
      acts: (Array.isArray(s.acts) ? s.acts.slice(0, 30) : []).map((a) => ({
        id: str(a.id, 64) || uid(),
        title: str(a.title, 120) || 'Acto',
        outline: str(a.outline, 100000),
        blocks: (Array.isArray(a.blocks) ? a.blocks.slice(0, 300) : []).map((b) => ({
          id: str(b.id, 64) || uid(),
          title: str(b.title, 160),
          when: str(b.when, 1000),
          text: str(b.text, 50000),
          sceneId: b.sceneId ? str(b.sceneId, 64) : null,
          handoutId: b.handoutId ? str(b.handoutId, 64) : null,
          done: bool(b.done),
        })),
      })),
    });
  }
  return out;
}

export function sanitizeInitiative(raw) {
  const entries = (Array.isArray(raw?.entries) ? raw.entries.slice(0, 100) : []).map((e) => ({
    id: str(e.id, 64) || uid(),
    name: str(e.name, 60) || '¿?',
    value: num(e.value, 0, -999, 999),
    itemId: e.itemId ? str(e.itemId, 64) : null,
    hidden: bool(e.hidden),
  }));
  return {
    round: num(raw?.round, 1, 1, 9999),
    turn: Math.min(num(raw?.turn, 0, 0, 999), Math.max(0, entries.length - 1)),
    entries,
  };
}

export function sanitizeHandout(raw, base = {}) {
  const h = { ...base };
  if ('title' in raw) h.title = str(raw.title, 120) || 'Documento';
  if ('kind' in raw && ['image', 'pdf', 'text'].includes(raw.kind)) h.kind = raw.kind;
  if ('file' in raw) h.file = raw.file ? fileName(raw.file) : null;
  if ('assetId' in raw) h.assetId = raw.assetId ? str(raw.assetId, 64) : null;
  if ('text' in raw) h.text = str(raw.text, 100000);
  if ('sharedWith' in raw) {
    h.sharedWith = raw.sharedWith === 'all' ? 'all' : (Array.isArray(raw.sharedWith) ? raw.sharedWith.map((n) => str(n, 40)).filter(Boolean).slice(0, 50) : []);
  }
  return h;
}

export { num, str, color, bool, fileName };
