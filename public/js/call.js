// Llamada de voz y vídeo entre todos los de la mesa, al estilo de un canal de voz de Discord.
// Malla P2P con WebRTC: el audio y el vídeo van de navegador a navegador; el servidor
// solo intercambia los mensajes de conexión (señalización). Pensado para grupos de rol (2-8 personas).
import { toast } from './util.js';

const SPEAK_THRESHOLD = 0.035;
const VIDEO_BITRATE = 600_000;

export class CallManager {
  constructor(app) {
    this.app = app;
    this.roster = [];
    this.inCall = false;
    this.joining = false;
    this.iceServers = [];
    this.localStream = new MediaStream();
    this.audioTrack = null;
    this.videoTrack = null;
    this.state = { mic: true, cam: false, deaf: false };
    this.micBeforeDeaf = true;
    this.peers = new Map();
    this.speaking = new Map(); // id → bool
    this.meters = new Map(); // id → { analyser, data, last }
    this.prefs = loadPrefs();
    this.audioCtx = null;

    const s = app.socket;
    s.on('call:roster', (list) => this.onRoster(list));
    s.on('call:signal', (msg) => this.onSignal(msg).catch((err) => console.warn('señal', err)));
    s.on('call:force-mute', ({ by }) => {
      if (!this.inCall || !this.state.mic) return;
      this.setMic(false);
      toast(`${by} te ha silenciado el micrófono`, 'info');
    });
    s.on('disconnect', () => { if (this.inCall) { this.teardown(true); toast('Se cortó la conexión: vuelve a unirte a la llamada cuando reconecte', 'error', 5000); } });

    setInterval(() => this.measure(), 90);
  }

  get secure() { return window.isSecureContext && !!navigator.mediaDevices?.getUserMedia; }
  get myId() { return this.app.socket.id; }
  inCallIds() { return new Set(this.roster.map((r) => r.id)); }

  // ---------- Entrar y salir ----------
  async join() {
    if (this.inCall || this.joining) return;
    if (!this.secure) throw new Error('insecure');
    this.joining = true;
    try {
      const cfg = await this.app.request('call:config');
      this.iceServers = cfg.iceServers || [];
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: this.audioConstraints(), video: false });
        this.audioTrack = stream.getAudioTracks()[0];
        this.localStream.addTrack(this.audioTrack);
        this.audioTrack.enabled = this.state.mic;
      } catch (err) {
        console.warn('micro', err);
        this.state.mic = false;
        toast('No se pudo usar el micrófono: entras solo para escuchar. Revisa los permisos del navegador.', 'error', 6000);
      }
      this.ensureAudioCtx();
      if (this.audioTrack) this.watch(this.myId, new MediaStream([this.audioTrack]));
      const res = await this.app.request('call:join', { mic: this.state.mic, cam: false });
      this.inCall = true;
      // Quien llega es quien llama a los que ya estaban.
      for (const p of res.peers) this.connect(p.id, true);
      this.app.emit('call');
    } catch (err) {
      this.stopLocal();
      throw err;
    } finally {
      this.joining = false;
    }
  }

  async leave() {
    if (!this.inCall) return;
    this.app.send('call:leave');
    this.teardown(true);
  }

  teardown(emit = true) {
    for (const id of [...this.peers.keys()]) this.closePeer(id);
    this.stopLocal();
    this.inCall = false;
    this.state.cam = false;
    if (emit) this.app.emit('call');
  }

  stopLocal() {
    for (const t of this.localStream.getTracks()) { t.stop(); this.localStream.removeTrack(t); }
    this.audioTrack = null;
    this.videoTrack = null;
    this.unwatch(this.myId);
  }

  // ---------- Controles ----------
  setMic(on) {
    if (on && this.state.deaf) this.setDeaf(false);
    this.state.mic = !!on && !!this.audioTrack;
    if (this.audioTrack) this.audioTrack.enabled = this.state.mic;
    if (on && !this.audioTrack) toast('No hay micrófono disponible', 'error');
    this.pushState();
  }

  setDeaf(on) {
    this.state.deaf = !!on;
    if (on) { this.micBeforeDeaf = this.state.mic; this.state.mic = false; if (this.audioTrack) this.audioTrack.enabled = false; }
    else if (this.micBeforeDeaf && this.audioTrack) { this.state.mic = true; this.audioTrack.enabled = true; }
    for (const p of this.peers.values()) p.audioEl.muted = this.state.deaf;
    this.pushState();
  }

  async setCam(on) {
    if (on) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: this.videoConstraints(), audio: false });
        this.videoTrack = stream.getVideoTracks()[0];
        this.localStream.addTrack(this.videoTrack);
        this.videoTrack.addEventListener('ended', () => this.setCam(false));
      } catch (err) {
        console.warn('cámara', err);
        toast('No se pudo encender la cámara. Revisa que no la use otra aplicación y los permisos del navegador.', 'error', 6000);
        return;
      }
    } else if (this.videoTrack) {
      this.videoTrack.stop();
      this.localStream.removeTrack(this.videoTrack);
      this.videoTrack = null;
    }
    this.state.cam = !!this.videoTrack;
    for (const p of this.peers.values()) await this.attachLocal(p);
    this.pushState();
  }

  pushState() {
    this.app.send('call:state', { mic: this.state.mic, cam: this.state.cam, deaf: this.state.deaf });
    this.app.emit('call');
  }

  // Cambiar de micro o cámara en mitad de la llamada.
  async switchDevice(kind, deviceId) {
    this.prefs[kind] = deviceId || '';
    savePrefs(this.prefs);
    if (!this.inCall) return;
    if (kind === 'audioIn') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: this.audioConstraints(), video: false });
        const track = stream.getAudioTracks()[0];
        track.enabled = this.state.mic;
        if (this.audioTrack) { this.audioTrack.stop(); this.localStream.removeTrack(this.audioTrack); }
        this.audioTrack = track;
        this.localStream.addTrack(track);
        this.unwatch(this.myId);
        this.watch(this.myId, new MediaStream([track]));
        for (const p of this.peers.values()) await this.attachLocal(p);
      } catch { toast('No se pudo usar ese micrófono', 'error'); }
    }
    if (kind === 'videoIn' && this.state.cam) { await this.setCam(false); await this.setCam(true); }
    if (kind === 'audioOut') for (const p of this.peers.values()) this.applySink(p.audioEl);
  }

  setVolume(name, volume) {
    this.prefs.volumes[name] = volume;
    savePrefs(this.prefs);
    for (const p of this.peers.values()) if (p.name === name) p.audioEl.volume = volume;
  }

  volumeOf(name) { return this.prefs.volumes[name] ?? 1; }

  audioConstraints() {
    return { deviceId: this.prefs.audioIn ? { exact: this.prefs.audioIn } : undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  }

  videoConstraints() {
    return { deviceId: this.prefs.videoIn ? { exact: this.prefs.videoIn } : undefined, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 } };
  }

  async devices() {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      return {
        audioIn: list.filter((d) => d.kind === 'audioinput'),
        videoIn: list.filter((d) => d.kind === 'videoinput'),
        audioOut: list.filter((d) => d.kind === 'audiooutput'),
      };
    } catch { return { audioIn: [], videoIn: [], audioOut: [] }; }
  }

  // ---------- Lista de participantes ----------
  onRoster(list) {
    this.roster = Array.isArray(list) ? list : [];
    if (this.inCall) {
      const ids = this.inCallIds();
      for (const id of [...this.peers.keys()]) if (!ids.has(id)) this.closePeer(id);
      if (!ids.has(this.myId)) this.teardown(true); // el servidor ya no nos tiene (p. ej. reconexión)
    }
    this.app.emit('call');
  }

  member(id) { return this.roster.find((r) => r.id === id) || null; }

  // ---------- Conexiones con cada persona ----------
  makePeer(id, initiator) {
    const member = this.member(id);
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const audioEl = new Audio();
    audioEl.autoplay = true;
    audioEl.muted = this.state.deaf;
    audioEl.volume = this.volumeOf(member?.name);
    this.applySink(audioEl);
    const peer = { id, pc, initiator, name: member?.name || '¿?', audioEl, videoStream: null, pendingIce: [], audioTx: null, videoTx: null };
    this.peers.set(id, peer);

    pc.onicecandidate = (e) => { if (e.candidate) this.signal(id, { candidate: e.candidate.toJSON() }); };
    pc.ontrack = (e) => {
      if (e.track.kind === 'audio') {
        const stream = new MediaStream([e.track]);
        audioEl.srcObject = stream;
        audioEl.play().catch(() => {});
        this.watch(id, stream);
      } else {
        peer.videoStream = new MediaStream([e.track]);
        this.app.emit('call');
      }
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'failed' && peer.initiator) this.renegotiate(peer, true).catch(() => {});
      this.app.emit('call');
    };
    return peer;
  }

  async connect(id, initiator) {
    if (this.peers.has(id)) return;
    const peer = this.makePeer(id, initiator);
    if (!initiator) return;
    peer.audioTx = peer.pc.addTransceiver('audio', { direction: 'sendrecv' });
    peer.videoTx = peer.pc.addTransceiver('video', { direction: 'sendrecv' });
    await this.attachLocal(peer);
    await this.renegotiate(peer, false);
  }

  async renegotiate(peer, iceRestart) {
    const offer = await peer.pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
    await peer.pc.setLocalDescription(offer);
    this.signal(peer.id, { sdp: peer.pc.localDescription.toJSON() });
  }

  async attachLocal(peer) {
    if (peer.audioTx) await peer.audioTx.sender.replaceTrack(this.audioTrack || null);
    if (peer.videoTx) {
      await peer.videoTx.sender.replaceTrack(this.videoTrack || null);
      if (this.videoTrack) limitBitrate(peer.videoTx.sender);
    }
  }

  signal(to, data) { this.app.socket.emit('call:signal', { to, data }); }

  async onSignal({ from, data }) {
    if (!this.inCall || !data) return;
    let peer = this.peers.get(from);
    if (data.sdp) {
      if (data.sdp.type === 'offer') {
        if (!peer) peer = this.makePeer(from, false);
        await peer.pc.setRemoteDescription(data.sdp);
        // Al responder, aprovechamos los canales que propone quien llama y ponemos nuestras pistas.
        for (const t of peer.pc.getTransceivers()) {
          const kind = t.receiver.track?.kind;
          if (kind === 'audio' && !peer.audioTx) peer.audioTx = t;
          if (kind === 'video' && !peer.videoTx) peer.videoTx = t;
        }
        if (peer.audioTx) peer.audioTx.direction = 'sendrecv';
        if (peer.videoTx) peer.videoTx.direction = 'sendrecv';
        await this.attachLocal(peer);
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        this.signal(from, { sdp: peer.pc.localDescription.toJSON() });
      } else if (peer) {
        await peer.pc.setRemoteDescription(data.sdp);
      }
      if (peer) for (const c of peer.pendingIce.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
    } else if (data.candidate && peer) {
      if (!peer.pc.remoteDescription) peer.pendingIce.push(data.candidate);
      else await peer.pc.addIceCandidate(data.candidate).catch(() => {});
    }
  }

  closePeer(id) {
    const p = this.peers.get(id);
    if (!p) return;
    try { p.pc.close(); } catch { /* ya cerrada */ }
    p.audioEl.srcObject = null;
    this.peers.delete(id);
    this.unwatch(id);
  }

  applySink(el) {
    if (this.prefs.audioOut && typeof el.setSinkId === 'function') el.setSinkId(this.prefs.audioOut).catch(() => {});
  }

  connectionState(id) { return this.peers.get(id)?.pc.connectionState || null; }
  videoFor(id) { return id === this.myId ? (this.videoTrack ? new MediaStream([this.videoTrack]) : null) : this.peers.get(id)?.videoStream || null; }

  // ---------- Quién está hablando ----------
  ensureAudioCtx() {
    if (!this.audioCtx) this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (this.audioCtx.state === 'suspended') this.audioCtx.resume().catch(() => {});
  }

  watch(id, stream) {
    try {
      this.ensureAudioCtx();
      const src = this.audioCtx.createMediaStreamSource(stream);
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      this.meters.set(id, { src, analyser, data: new Float32Array(analyser.fftSize), last: 0 });
    } catch (err) { console.warn('medidor', err); }
  }

  unwatch(id) {
    const m = this.meters.get(id);
    if (m) { try { m.src.disconnect(); } catch { /* nada */ } }
    this.meters.delete(id);
    this.speaking.delete(id);
  }

  level(id) {
    const m = this.meters.get(id);
    if (!m) return 0;
    m.analyser.getFloatTimeDomainData(m.data);
    let sum = 0;
    for (const v of m.data) sum += v * v;
    return Math.sqrt(sum / m.data.length);
  }

  measure() {
    if (!this.inCall) return;
    const now = performance.now();
    let changed = false;
    for (const [id, m] of this.meters) {
      const muted = id === this.myId ? !this.state.mic : this.member(id)?.mic === false;
      const loud = !muted && this.level(id) > SPEAK_THRESHOLD;
      if (loud) m.last = now;
      const speaking = now - m.last < 350;
      if (speaking !== !!this.speaking.get(id)) { this.speaking.set(id, speaking); changed = true; }
    }
    if (changed) this.app.emit('call:speaking');
  }

  isSpeaking(id) { return !!this.speaking.get(id); }
}

function limitBitrate(sender) {
  try {
    const params = sender.getParameters();
    if (!params.encodings || !params.encodings.length) params.encodings = [{}];
    params.encodings[0].maxBitrate = VIDEO_BITRATE;
    sender.setParameters(params).catch(() => {});
  } catch { /* algunos navegadores no lo permiten antes de negociar */ }
}

function loadPrefs() {
  const def = { audioIn: '', videoIn: '', audioOut: '', volumes: {} };
  try { return { ...def, ...JSON.parse(localStorage.getItem('hoguera:call') || '{}') }; } catch { return def; }
}
function savePrefs(p) { localStorage.setItem('hoguera:call', JSON.stringify(p)); }
