// Interfaz de la llamada: personas conectadas, controles (micro, cámara, ensordecer, colgar),
// panel con volúmenes y dispositivos, y el mosaico de cámaras sobre el tablero.
import { h, icon, fill, modal, toast } from '../util.js';

export function initials(name) {
  return String(name).split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
}

export function createCallUI(app, { people, controls, stage }) {
  const call = app.call;
  let popover = null;

  // ---------- Personas conectadas (con su estado en la llamada) ----------
  function renderPeople() {
    const inCall = new Map(call.roster.map((r) => [r.name + '|' + r.role, r]));
    const list = [...app.presence].sort((a, b) => (a.role === 'dm' ? -1 : b.role === 'dm' ? 1 : a.name.localeCompare(b.name, 'es')));
    fill(people, ...list.map((p) => {
      const member = inCall.get(p.name + '|' + p.role);
      const speaking = member && call.isSpeaking(member.id === call.myId ? call.myId : member.id);
      return h(`button.avatar${p.role === 'dm' ? '.dm' : ''}${member ? '.in-call' : ''}${speaking ? '.speaking' : ''}`, {
        style: { '--c': p.color },
        title: `${p.name}${p.role === 'dm' ? ' (DM)' : ''}${member ? (member.mic ? ' · en la llamada' : ' · en la llamada, silenciado') : ''}`,
        dataset: { member: member?.id || '' },
        onclick: () => togglePopover(),
      }, initials(p.name), member && !member.mic ? h('span.av-badge', icon('mic-off', 10)) : null);
    }));
  }

  // Solo cambia las clases de "está hablando", sin rehacer nada.
  function refreshSpeaking() {
    for (const el of people.querySelectorAll('.avatar')) {
      const id = el.dataset.member;
      el.classList.toggle('speaking', !!id && call.isSpeaking(id));
    }
    for (const tile of stage.querySelectorAll('.tile')) tile.classList.toggle('speaking', call.isSpeaking(tile.dataset.id));
    popover?.querySelectorAll('[data-speak]').forEach((el) => el.classList.toggle('speaking', call.isSpeaking(el.dataset.speak)));
  }

  // ---------- Controles ----------
  function renderControls() {
    const count = call.roster.length;
    if (!call.inCall) {
      fill(controls, h('button.btn.call-join', {
        onclick: join,
        disabled: call.joining,
        title: call.secure ? 'Entrar en la llamada de voz de la mesa' : 'El micro y la cámara necesitan https://',
      }, icon('headphones', 16), call.joining ? 'Conectando…' : 'Unirse a la llamada', count ? h('span.call-count', String(count)) : null));
      return;
    }
    const st = call.state;
    fill(controls, h('div.call-bar', { role: 'group', 'aria-label': 'Controles de la llamada' },
      h(`button.call-btn${st.mic ? '' : '.off'}`, { title: st.mic ? 'Silenciar micrófono' : 'Activar micrófono', 'aria-pressed': String(!st.mic), onclick: () => call.setMic(!st.mic) }, icon(st.mic ? 'mic' : 'mic-off', 17)),
      h(`button.call-btn${st.cam ? '.on' : ''}`, { title: st.cam ? 'Apagar cámara' : 'Encender cámara', 'aria-pressed': String(st.cam), onclick: () => call.setCam(!st.cam) }, icon(st.cam ? 'video' : 'video-off', 17)),
      h(`button.call-btn${st.deaf ? '.off' : ''}`, { title: st.deaf ? 'Volver a oír' : 'Ensordecer (no oyes ni te oyen)', 'aria-pressed': String(st.deaf), onclick: () => call.setDeaf(!st.deaf) }, icon(st.deaf ? 'headphone-off' : 'headphones', 17)),
      h('button.call-btn', { title: 'Participantes y dispositivos', onclick: () => togglePopover() }, icon('sliders-horizontal', 17)),
      h('button.call-btn.leave', { title: 'Salir de la llamada', onclick: () => call.leave() }, icon('phone-off', 17))));
  }

  async function join() {
    if (!call.secure) return insecureHelp();
    renderControls();
    try {
      await call.join();
    } catch (err) {
      if (err.message !== 'insecure') toast(`No se pudo entrar en la llamada: ${err.message}`, 'error');
    }
    renderControls();
  }

  function insecureHelp() {
    modal({
      title: 'El micro y la cámara necesitan https',
      body: [
        h('p', 'Los navegadores solo dejan usar el micrófono y la cámara en páginas seguras: las que empiezan por https:// o las abiertas en el propio servidor (localhost).'),
        h('p', `Ahora mismo la mesa está abierta como ${location.origin}.`),
        h('p', 'Para la llamada, entrad con la dirección https de Cloudflare Tunnel o de Caddy, o activa el https del servidor en el archivo .env. Está explicado en el README, en el apartado de la llamada.'),
      ],
      actions: [{ label: 'Entendido', primary: true }],
    });
  }

  // ---------- Panel de participantes y dispositivos ----------
  function togglePopover() {
    if (popover) { closePopover(); return; }
    popover = h('div.call-popover', { role: 'dialog', 'aria-label': 'Llamada' });
    document.body.append(popover);
    renderPopover();
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  }
  function closePopover() {
    popover?.remove();
    popover = null;
    document.removeEventListener('pointerdown', outside, true);
  }
  function outside(e) {
    if (popover && !popover.contains(e.target) && !people.contains(e.target) && !controls.contains(e.target)) closePopover();
  }

  async function renderPopover() {
    if (!popover) return;
    if (popover.contains(document.activeElement) && document.activeElement.tagName !== 'BUTTON') return;
    const rows = call.roster.map((m) => {
      const me = m.id === call.myId;
      return h('div.cp-row',
        h(`span.avatar.small${m.role === 'dm' ? '.dm' : ''}.in-call`, { style: { '--c': m.color }, dataset: { speak: m.id } }, initials(m.name)),
        h('div.cp-who', h('strong', m.name, me ? h('span.muted', ' (tú)') : null), h('span.cp-icons', icon(m.mic ? 'mic' : 'mic-off', 13), m.cam ? icon('video', 13) : null, m.deaf ? icon('headphone-off', 13) : null,
          !me && call.inCall ? h('span.muted.small', stateLabel(call.connectionState(m.id))) : null)),
        !me && call.inCall ? h('label.cp-vol', { title: `Volumen de ${m.name} (solo para ti)` }, icon('volume-1', 14), h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: call.volumeOf(m.name), oninput: (e) => call.setVolume(m.name, Number(e.target.value)) })) : null,
        !me && app.isDM && m.mic ? h('button.btn.small.ghost', { title: `Silenciar el micrófono de ${m.name}`, onclick: () => app.send('call:mute', { id: m.id }) }, icon('mic-off', 13), 'Silenciar') : null);
    });
    const devices = call.secure ? await call.devices() : null;
    if (!popover) return;
    const pick = (kind, label, list) => list && list.length ? h('label.field', h('span', label), h('select.input', { value: call.prefs[kind] || '', onchange: (e) => call.switchDevice(kind, e.target.value) },
      h('option', { value: '' }, 'Predeterminado del sistema'), list.filter((d) => d.deviceId && d.deviceId !== 'default').map((d, i) => h('option', { value: d.deviceId }, d.label || `${label} ${i + 1}`)))) : null;
    fill(popover,
      h('div.cp-head', h('h3', 'Llamada de la mesa'), h('span.muted.small', call.roster.length === 1 ? '1 persona' : `${call.roster.length} personas`)),
      rows.length ? h('div.cp-list', rows) : h('p.empty', 'Nadie en la llamada todavía.'),
      !call.secure ? h('p.form-error', 'Esta página no es https: el navegador no deja usar micro ni cámara.') : null,
      devices ? h('div.cp-devices', h('h4', 'Tus dispositivos'),
        pick('audioIn', 'Micrófono', devices.audioIn),
        pick('videoIn', 'Cámara', devices.videoIn),
        'setSinkId' in HTMLMediaElement.prototype ? pick('audioOut', 'Altavoces', devices.audioOut) : null,
        !call.inCall ? h('p.hint', 'Los nombres de los dispositivos aparecen al dar permiso al navegador la primera vez.') : null) : null,
      !call.inCall ? h('button.btn.primary.small', { onclick: () => { closePopover(); join(); } }, icon('headphones', 15), 'Unirse a la llamada') : null);
  }

  function stateLabel(st) {
    return { connected: '', connecting: 'conectando…', new: 'conectando…', disconnected: 'reconectando…', failed: 'sin conexión' }[st] ?? '';
  }

  // ---------- Mosaico de cámaras sobre el tablero ----------
  const tiles = new Map();
  let size = localStorage.getItem('hoguera:tiles') || 'm';
  let collapsed = false;
  let spotlight = null;

  function renderStage() {
    const withCam = call.inCall ? call.roster.filter((m) => m.cam && (m.id === call.myId ? !!call.videoTrack : true)) : [];
    stage.hidden = withCam.length === 0;
    stage.dataset.size = size;
    stage.classList.toggle('collapsed', collapsed);
    let head = stage.querySelector('.stage-head');
    if (!head) {
      head = h('div.stage-head');
      stage.prepend(head);
    }
    fill(head,
      h('span.stage-count', icon('video', 13), `${withCam.length}`),
      h('button.icon-btn.tiny', { title: 'Cambiar tamaño de las cámaras', onclick: () => { size = { s: 'm', m: 'l', l: 's' }[size]; localStorage.setItem('hoguera:tiles', size); renderStage(); } }, icon(size === 'l' ? 'minimize-2' : 'maximize-2', 14)),
      h('button.icon-btn.tiny', { title: collapsed ? 'Mostrar cámaras' : 'Ocultar cámaras', onclick: () => { collapsed = !collapsed; renderStage(); } }, icon(collapsed ? 'chevron-left' : 'chevron-right', 14)));

    const keep = new Set(withCam.map((m) => m.id));
    for (const [id, tile] of tiles) if (!keep.has(id)) { tile.remove(); tiles.delete(id); }
    for (const m of withCam) {
      let tile = tiles.get(m.id);
      if (!tile) {
        const video = h('video', { autoplay: true, playsInline: true, muted: true });
        video.muted = true;
        tile = h('div.tile', { dataset: { id: m.id }, tabindex: 0, title: 'Clic para ampliar' }, video, h('div.tile-label'));
        tile.addEventListener('click', () => { spotlight = spotlight === m.id ? null : m.id; renderStage(); });
        tiles.set(m.id, tile);
        stage.append(tile);
      }
      const video = tile.querySelector('video');
      const stream = call.videoFor(m.id);
      const track = stream?.getVideoTracks()[0] || null;
      if (video._trackId !== (track?.id || null)) {
        video.srcObject = stream;
        video._trackId = track?.id || null;
        video.play().catch(() => {});
      }
      tile.classList.toggle('me', m.id === call.myId);
      tile.classList.toggle('spot', spotlight === m.id);
      tile.style.setProperty('--c', m.color);
      fill(tile.querySelector('.tile-label'), m.mic ? null : icon('mic-off', 12), m.name, m.id === call.myId ? ' (tú)' : '');
    }
    if (spotlight && !keep.has(spotlight)) spotlight = null;
    stage.classList.toggle('has-spot', !!spotlight);
    refreshSpeaking();
  }

  const renderAll = () => { renderPeople(); renderControls(); renderStage(); renderPopover(); };
  app.on('call', renderAll);
  app.on('presence', () => { renderPeople(); renderPopover(); });
  app.on('call:speaking', refreshSpeaking);
  app.on('init', renderAll);
  renderAll();
}
