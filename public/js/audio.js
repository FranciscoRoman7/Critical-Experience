// Motor de audio sincronizado: todos oyen lo mismo en el mismo punto de la pista.
// El servidor guarda {pista, reproduciendo, posición, momento}; cada navegador calcula
// dónde debería ir con el reloj compartido y corrige si se desvía más de medio segundo.
import { fileUrl } from './util.js';

const CHANNELS = ['music', 'ambience'];

export class AudioEngine {
  constructor(app) {
    this.app = app;
    this.unlocked = false;
    this.local = loadLocal();
    this.ch = {};
    for (const name of CHANNELS) {
      const el = new Audio();
      el.preload = 'auto';
      el.addEventListener('ended', () => this.onEnded(name));
      el.addEventListener('loadedmetadata', () => this.sync(name, true));
      this.ch[name] = { el, state: null, file: null };
    }
    setInterval(() => CHANNELS.forEach((n) => this.sync(n)), 2000);
  }

  unlock() {
    this.unlocked = true;
    for (const n of CHANNELS) this.sync(n, true);
    this.app.emit('audio:unlocked');
  }

  apply(channels) {
    for (const name of CHANNELS) {
      const state = channels?.[name];
      const c = this.ch[name];
      c.state = state;
      if (!state || !state.file) { c.el.pause(); c.file = null; c.el.removeAttribute('src'); continue; }
      const fileChanged = c.file !== state.file;
      if (fileChanged) {
        c.file = state.file;
        c.el.src = fileUrl(this.app.cid, state.file);
        c.el.load();
      }
      c.el.loop = !!state.loop;
      // Solo se fuerza el salto si cambia la pista; un cambio de volumen no debe dar tirones.
      this.sync(name, fileChanged);
    }
  }

  // Posición que debería tener la pista ahora mismo.
  expected(name) {
    const c = this.ch[name];
    const st = c.state;
    if (!st) return 0;
    let pos = st.position + (st.playing ? (this.app.serverNow() - st.updatedAt) / 1000 : 0);
    const dur = c.el.duration;
    if (Number.isFinite(dur) && dur > 0) {
      if (st.loop) pos %= dur;
      else pos = Math.min(pos, dur);
    }
    return Math.max(0, pos);
  }

  volumeFor(name) {
    const st = this.ch[name].state;
    return Math.max(0, Math.min(1, (st?.volume ?? 0.8) * this.local.master * this.local[name] * (this.local.muted ? 0 : 1)));
  }

  sync(name, force = false) {
    const c = this.ch[name];
    const st = c.state;
    if (!st || !st.file) return;
    c.el.volume = this.volumeFor(name);
    if (!this.unlocked) return;
    const target = this.expected(name);
    const dur = c.el.duration;
    const finished = !st.loop && Number.isFinite(dur) && target >= dur - 0.05;
    if (st.playing && !finished) {
      if (c.el.readyState >= 1 && (force || Math.abs(c.el.currentTime - target) > 0.5)) {
        try { c.el.currentTime = target; } catch { /* aún sin metadatos */ }
      }
      if (c.el.paused) c.el.play().catch(() => {});
    } else {
      if (!c.el.paused) c.el.pause();
      if (c.el.readyState >= 1 && Math.abs(c.el.currentTime - target) > 0.5) {
        try { c.el.currentTime = target; } catch { /* ignorado */ }
      }
    }
  }

  // Al terminar una pista sin bucle, el DM pide la siguiente de la lista.
  onEnded(name) {
    const st = this.ch[name].state;
    if (!this.app.isDM || !st || st.loop) return;
    this.app.send('audio:next', { channel: name, fromTrackId: st.trackId, auto: true });
  }

  playSfx({ file, volume = 1 }) {
    if (!this.unlocked) return;
    const el = new Audio(fileUrl(this.app.cid, file));
    el.volume = Math.max(0, Math.min(1, volume * this.local.master * this.local.sfx * (this.local.muted ? 0 : 1)));
    el.play().catch(() => {});
  }

  setLocal(patch) {
    Object.assign(this.local, patch);
    localStorage.setItem('hoguera:audio', JSON.stringify(this.local));
    for (const n of CHANNELS) this.ch[n].el.volume = this.volumeFor(n);
  }

  duration(name) {
    const d = this.ch[name].el.duration;
    return Number.isFinite(d) ? d : 0;
  }
}

function loadLocal() {
  const def = { master: 0.9, music: 1, ambience: 1, sfx: 1, muted: false };
  try { return { ...def, ...JSON.parse(localStorage.getItem('hoguera:audio') || '{}') }; } catch { return def; }
}
