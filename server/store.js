// Persistencia en disco: cada campaña es una carpeta con campaign.json, assets/ y snapshots/.
// Sin base de datos ni módulos nativos, para que funcione igual en Windows que en Linux.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { defaultCampaign } from './model.js';

export class Store {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.root = path.join(dataDir, 'campaigns');
    fs.mkdirSync(this.root, { recursive: true });
    this.campaigns = new Map();
    this.timers = new Map();
    this.dirty = new Set();
    this.lastAutoSnapshot = new Map();
  }

  loadAll() {
    for (const id of fs.readdirSync(this.root)) {
      const file = path.join(this.root, id, 'campaign.json');
      if (!fs.existsSync(file)) continue;
      try {
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        this.campaigns.set(data.id, migrate(data));
      } catch (err) {
        console.error(`[store] No se pudo leer ${file}:`, err.message);
      }
    }
    return this.campaigns.size;
  }

  dir(id) { return path.join(this.root, id); }
  assetsDir(id) { return path.join(this.root, id, 'assets'); }
  snapshotsDir(id) { return path.join(this.root, id, 'snapshots'); }
  get(id) { return this.campaigns.get(id) || null; }
  list() { return [...this.campaigns.values()].map((c) => ({ id: c.id, name: c.name, updatedAt: c.updatedAt })); }

  create(opts) {
    const campaign = defaultCampaign(opts);
    if (opts.owner) campaign.members[opts.owner] = 'dm';
    fs.mkdirSync(this.assetsDir(campaign.id), { recursive: true });
    fs.mkdirSync(this.snapshotsDir(campaign.id), { recursive: true });
    this.campaigns.set(campaign.id, campaign);
    this.saveNow(campaign.id);
    return campaign;
  }

  touch(id) {
    const c = this.get(id);
    if (!c) return;
    c.updatedAt = Date.now();
    this.dirty.add(id);
    clearTimeout(this.timers.get(id));
    this.timers.set(id, setTimeout(() => this.saveNow(id), 1500));
  }

  saveNow(id) {
    const c = this.get(id);
    if (!c) return;
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    const file = path.join(this.dir(id), 'campaign.json');
    const tmp = file + '.tmp';
    try {
      const json = JSON.stringify(c);
      fs.writeFileSync(tmp, json);
      try {
        fs.renameSync(tmp, file);
      } catch {
        // En Windows un antivirus puede bloquear el renombrado un instante: se escribe directamente.
        fs.writeFileSync(file, json);
        fs.rmSync(tmp, { force: true });
      }
      this.dirty.delete(id);
    } catch (err) {
      console.error(`[store] Error guardando ${id}:`, err.message);
    }
  }

  flushAll() {
    for (const id of [...this.dirty]) this.saveNow(id);
  }

  // ---------- Instantáneas (sesiones guardadas) ----------
  snapshotPath(id, snapId) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(snapId)) return null;
    return path.join(this.snapshotsDir(id), `${snapId}.json`);
  }

  async createSnapshot(id, label, auto = false) {
    const c = this.get(id);
    if (!c) return null;
    fs.mkdirSync(this.snapshotsDir(id), { recursive: true });
    const createdAt = Date.now();
    const snapId = `${createdAt}${auto ? '-auto' : ''}`;
    const meta = { id: snapId, label: String(label || (auto ? 'Guardado automático' : 'Sesión guardada')).slice(0, 120), auto, createdAt };
    const { auth, owner, members, ...state } = c;
    await fsp.writeFile(this.snapshotPath(id, snapId), JSON.stringify({ meta, state }));
    if (auto) await this.pruneAuto(id, 15);
    return meta;
  }

  async listSnapshots(id) {
    const dir = this.snapshotsDir(id);
    if (!fs.existsSync(dir)) return [];
    const files = (await fsp.readdir(dir)).filter((f) => f.endsWith('.json'));
    const out = [];
    for (const f of files) {
      try {
        const raw = await fsp.readFile(path.join(dir, f), 'utf8');
        // Solo necesitamos la cabecera, pero los ficheros son pequeños: se parsean enteros.
        const { meta, state } = JSON.parse(raw);
        out.push({ ...meta, size: raw.length, scenes: state?.scenes?.length ?? 0 });
      } catch { /* fichero corrupto: se ignora */ }
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }

  async pruneAuto(id, keep) {
    const autos = (await this.listSnapshots(id)).filter((s) => s.auto);
    for (const s of autos.slice(keep)) await this.deleteSnapshot(id, s.id);
  }

  async deleteSnapshot(id, snapId) {
    const p = this.snapshotPath(id, snapId);
    if (p && fs.existsSync(p)) await fsp.unlink(p);
  }

  async readSnapshot(id, snapId) {
    const p = this.snapshotPath(id, snapId);
    if (!p || !fs.existsSync(p)) return null;
    return JSON.parse(await fsp.readFile(p, 'utf8'));
  }

  async restoreSnapshot(id, snapId) {
    const c = this.get(id);
    const snap = await this.readSnapshot(id, snapId);
    if (!c || !snap?.state) return false;
    await this.createSnapshot(id, 'Copia antes de restaurar', true);
    this.replaceState(id, snap.state);
    return true;
  }

  // Sustituye el estado de juego conservando id, contraseñas, dueño, miembros y biblioteca de archivos.
  replaceState(id, state) {
    const c = this.get(id);
    const next = migrate({ ...state, id: c.id, auth: c.auth, owner: c.owner, members: c.members, assets: c.assets, updatedAt: Date.now() });
    this.campaigns.set(id, next);
    this.saveNow(id);
    return next;
  }

  async importSnapshot(id, json) {
    const state = json?.state ?? json;
    if (!state || !Array.isArray(state.scenes)) throw new Error('El archivo no es una sesión guardada de este tablero');
    fs.mkdirSync(this.snapshotsDir(id), { recursive: true });
    const createdAt = Date.now();
    const meta = { id: `${createdAt}-import`, label: `Importada: ${String(json?.meta?.label || state.name || 'sesión').slice(0, 100)}`, auto: false, createdAt };
    const { auth, owner, members, ...clean } = state;
    await fsp.writeFile(this.snapshotPath(id, meta.id), JSON.stringify({ meta, state: clean }));
    return meta;
  }

  async maybeAutoSnapshot(id, minutes = 20) {
    const last = this.lastAutoSnapshot.get(id) || 0;
    const c = this.get(id);
    if (!c || c.updatedAt <= last || Date.now() - last < minutes * 60 * 1000) return null;
    this.lastAutoSnapshot.set(id, Date.now());
    return this.createSnapshot(id, 'Guardado automático', true);
  }
}

// Rellena campos que falten en campañas antiguas o importadas.
export function migrate(c) {
  const base = defaultCampaign({ name: c.name, playerHash: c.auth?.player, dmHash: c.auth?.dm });
  const out = { ...base, ...c };
  out.settings = { ...base.settings, ...(c.settings || {}), permissions: { ...base.settings.permissions, ...(c.settings?.permissions || {}) } };
  out.audio = {
    ...base.audio,
    ...(c.audio || {}),
    channels: { ...base.audio.channels, ...(c.audio?.channels || {}) },
    playlists: { ...base.audio.playlists, ...(c.audio?.playlists || {}) },
  };
  for (const ch of Object.values(out.audio.channels)) {
    if (!['off', 'all', 'one'].includes(ch.repeat)) ch.repeat = ch.loop ? 'one' : 'off';
    ch.loop = ch.repeat === 'one';
  }
  out.narrative = c.narrative && Array.isArray(c.narrative.sessions) ? c.narrative : base.narrative;
  out.initiative = c.initiative || base.initiative;
  if (!Array.isArray(out.scenes) || out.scenes.length === 0) out.scenes = base.scenes;
  if (!out.scenes.some((s) => s.id === out.activeSceneId)) out.activeSceneId = out.scenes[0].id;
  for (const s of out.scenes) {
    s.items = Array.isArray(s.items) ? s.items : [];
    s.fog = s.fog || { enabled: true, fillAll: false, color: '#0e1118', shapes: [] };
    s.fog.shapes = Array.isArray(s.fog.shapes) ? s.fog.shapes : [];
  }
  out.chat = Array.isArray(out.chat) ? out.chat : [];
  out.handouts = Array.isArray(out.handouts) ? out.handouts : [];
  out.assets = Array.isArray(out.assets) ? out.assets : [];
  out.players = out.players || {};
  out.owner = c.owner || null;
  out.members = c.members && typeof c.members === 'object' ? c.members : {};
  return out;
}
