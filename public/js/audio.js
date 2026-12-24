// Motor de audio sincronizado: todos oyen lo mismo en el mismo punto de la pista.
// El servidor guarda {pista, reproduciendo, posición, momento}; cada navegador calcula
// dónde debería ir con el reloj compartido y corrige si se desvía.
// Una pista puede ser un archivo subido (<audio>) o un vídeo de YouTube (reproductor oficial,
// que las normas de YouTube obligan a mostrar con al menos 200×200 px).
import { fileUrl, fill, h, icon, toast } from './util.js';

const CHANNELS = ['music', 'ambience'];
const LABEL = { music: 'Música', ambience: 'Ambiente' };

let ytApi = null;
function loadYouTube() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!ytApi) {
    ytApi = new Promise((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT); };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.async = true;
      s.onerror = () => { ytApi = null; reject(new Error('No se pudo cargar YouTube. ¿Hay conexión a internet?')); };
      document.head.append(s);
    });
  }
  return ytApi;
}

const YT_ERRORS = {
  2: 'El enlace de YouTube no es válido.',
  5: 'Este navegador no puede reproducir ese vídeo.',
  100: 'Ese vídeo de YouTube ya no existe o es privado.',
  101: 'Su autor no permite reproducir ese vídeo fuera de YouTube. Prueba con otro.',
  150: 'Su autor no permite reproducir ese vídeo fuera de YouTube. Prueba con otro.',
  153: 'YouTube no ha recibido el origen de la página: revisa que el tablero esté actualizado.',
};

export class AudioEngine {
  constructor(app) {
    this.app = app;
    this.unlocked = false;
    this.local = loadLocal();
    this.ch = {};
    this.dock = null;
    for (const name of CHANNELS) {
      const el = new Audio();
      el.preload = 'auto';
      el.addEventListener('ended', () => this.onEnded(name));
      el.addEventListener('loadedmetadata', () => this.sync(name, true));
      this.ch[name] = { el, state: null, file: null, yt: null, ytReady: false, ytVideo: null, slot: null };
    }
    setInterval(() => CHANNELS.forEach((n) => this.sync(n)), 2000);
  }

  unlock() {
    if (this.unlocked) return; // solo la primera vez: avisar de nuevo repintaría paneles sin motivo
    this.unlocked = true;
    for (const n of CHANNELS) this.sync(n, true);
    this.app.emit('audio:unlocked');
  }

  isYouTube(name) { return !!this.ch[name].state?.videoId; }

  apply(channels) {
    for (const name of CHANNELS) {
      const state = channels?.[name];
      const c = this.ch[name];
      c.state = state;
      if (state?.videoId) {
        if (c.file) { c.el.pause(); c.el.removeAttribute('src'); c.el.load(); c.file = null; }
        this.ensureYouTube(name);
        continue;
      }
      this.dropYouTube(name);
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
    this.renderDock();
  }

  // ---------- YouTube ----------
  dockEl() {
    if (!this.dock) {
      this.dock = h('div', { id: 'yt-dock', hidden: true, 'aria-label': 'Música de YouTube' });
      if (this.local.dockLeft) this.dock.classList.add('left');
      (document.querySelector('#board-wrap') || document.body).append(this.dock);
    }
    return this.dock;
  }

  renderDock() {
    const dock = this.dockEl();
    const active = CHANNELS.filter((n) => this.ch[n].slot);
    dock.hidden = active.length === 0;
    for (const n of CHANNELS) {
      const c = this.ch[n];
      if (!c.slot) continue;
      c.slot.querySelector('.yt-channel').textContent = LABEL[n];
      c.slot.querySelector('.yt-title').textContent = c.state?.name || '';
      c.slot.querySelector('.yt-title').title = c.state?.name || '';
    }
  }

  ensureYouTube(name) {
    const c = this.ch[name];
    const videoId = c.state.videoId;
    if (!c.slot) {
      const host = h('div.yt-player');
      c.slot = h('div.yt-slot',
        h('div.yt-head', icon('square-play', 14), h('span.yt-channel'), h('span.yt-title'),
          h('button.icon-btn.yt-corner', { title: 'Mover a la otra esquina', 'aria-label': 'Mover el reproductor a la otra esquina', onclick: () => {
            const left = !this.dock.classList.contains('left');
            this.dock.classList.toggle('left', left);
            this.setLocal({ dockLeft: left });
            this.dock.querySelectorAll('.yt-corner').forEach((b) => fill(b, icon(left ? 'chevron-right' : 'chevron-left', 15)));
          } }, icon(this.local.dockLeft ? 'chevron-right' : 'chevron-left', 15))),
        // Solo el DM controla la música: para los jugadores el reproductor se ve pero no se toca.
        h(`div.yt-frame${this.app.isDM ? '' : '.locked'}`, host));
      this.dockEl().append(c.slot);
      c.ytVideo = videoId;
      c.ytReady = false;
      loadYouTube().then((YT) => {
        if (!c.slot || c.yt) return;
        c.yt = new YT.Player(host, {
          width: 356, height: 200, videoId,
          playerVars: { playsinline: 1, rel: 0, controls: 0, disablekb: 1, fs: 0, origin: location.origin },
          events: {
            onReady: () => { c.ytReady = true; this.sync(name, true); },
            onStateChange: (e) => this.onYouTubeState(name, e.data),
            onError: (e) => { if (this.app.isDM) toast(YT_ERRORS[e.data] || 'YouTube no puede reproducir ese vídeo.', 'error', 7000); },
          },
        });
      }).catch((err) => toast(err.message, 'error', 6000));
      return;
    }
    this.sync(name, false);
  }

  dropYouTube(name) {
    const c = this.ch[name];
    if (!c.slot) return;
    try { c.yt?.destroy(); } catch { /* ya destruido */ }
    c.slot.remove();
    c.slot = null;
    c.yt = null;
    c.ytReady = false;
    c.ytVideo = null;
  }

  onYouTubeState(name, st) {
    const c = this.ch[name];
    if (st === 0) { // terminado
      if (c.state?.loop) { c.yt.seekTo(0, true); c.yt.playVideo(); }
      else this.onEnded(name);
    }
  }

  // ---------- Común ----------
  rawDuration(name) {
    const c = this.ch[name];
    if (this.isYouTube(name)) return c.ytReady ? c.yt.getDuration() || 0 : 0;
    return Number.isFinite(c.el.duration) ? c.el.duration : 0;
  }

  // Posición que debería tener la pista ahora mismo.
  expected(name) {
    const st = this.ch[name].state;
    if (!st) return 0;
    let pos = st.position + (st.playing ? (this.app.serverNow() - st.updatedAt) / 1000 : 0);
    const dur = this.rawDuration(name);
    if (dur > 0) {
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
    if (!st) return;
    if (st.videoId) return this.syncYouTube(name, force);
    if (!st.file) return;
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

  syncYouTube(name, force) {
    const c = this.ch[name];
    const st = c.state;
    if (!c.ytReady || !c.yt) return;
    c.yt.setVolume(Math.round(this.volumeFor(name) * 100));
    const target = this.expected(name);
    if (c.ytVideo !== st.videoId) {
      // Cambio de vídeo con el reproductor ya creado.
      c.ytVideo = st.videoId;
      if (st.playing && this.unlocked) c.yt.loadVideoById({ videoId: st.videoId, startSeconds: target });
      else c.yt.cueVideoById({ videoId: st.videoId, startSeconds: target });
      return;
    }
    if (!this.unlocked) return;
    const dur = this.rawDuration(name);
    const finished = !st.loop && dur > 0 && target >= dur - 0.3;
    const state = c.yt.getPlayerState();
    const current = c.yt.getCurrentTime() || 0;
    if (st.playing && !finished) {
      // YouTube tarda más en saltar que un archivo: se tolera un segundo y medio de desfase.
      if (force || Math.abs(current - target) > 1.5) c.yt.seekTo(target, true);
      if (state !== 1 && state !== 3) c.yt.playVideo();
    } else {
      if (state === 1 || state === 3) c.yt.pauseVideo();
      // Con el vídeo sin empezar, seekTo lo pondría a sonar: solo se ajusta si ya estaba en pausa.
      else if (state === 2 && Math.abs(current - target) > 1.5) c.yt.seekTo(target, true);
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
    for (const n of CHANNELS) {
      const c = this.ch[n];
      c.el.volume = this.volumeFor(n);
      if (c.ytReady) c.yt.setVolume(Math.round(this.volumeFor(n) * 100));
    }
  }

  duration(name) { return this.rawDuration(name); }
}

function loadLocal() {
  const def = { master: 0.9, music: 1, ambience: 1, sfx: 1, muted: false };
  try { return { ...def, ...JSON.parse(localStorage.getItem('hoguera:audio') || '{}') }; } catch { return def; }
}
