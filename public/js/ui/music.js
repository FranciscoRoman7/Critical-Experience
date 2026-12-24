// Música, ambiente y efectos: el DM controla, todos escuchan sincronizados.
// Dos vistas para el DM: «En juego» (lo que suena) y «Biblioteca» (todas las pistas: archivos y YouTube).
import { h, icon, fmtTime, fmtSize, debounce, fill, normalize, searchPicker, toast, promptBox, confirmBox, contextMenu, fileUrl, safeRender } from '../util.js';
import { uploadFiles } from './library.js';

const CHANNEL_LABEL = { music: 'Música', ambience: 'Ambiente' };
const isTrack = (a) => a.type === 'audio' || a.type === 'youtube';
const hasTrack = (st) => !!(st?.file || st?.videoId);
const repeatOf = (st) => st?.repeat || (st?.loop ? 'one' : 'off');
const REPEAT = [
  { id: 'off', label: 'Sin repetir', icon: 'list-end', hint: 'Al acabar cada pista pasa a la siguiente y se para al final de la lista' },
  { id: 'all', label: 'Repetir lista', icon: 'repeat', hint: 'Al acabar la lista vuelve a empezar por la primera' },
  { id: 'one', label: 'Repetir pista', icon: 'repeat-1', hint: 'La misma pista suena en bucle hasta que la cambies' },
];
const byName = (x, y) => x.name.localeCompare(y.name, 'es');

export function createMusicPanel(app) {
  const el = h('section.panel.music', { 'aria-label': 'Música y sonido' });
  const body = h('div');
  const sendVolume = debounce((channel, volume) => app.send('audio:set', { channel, patch: { volume } }), 120);
  const timers = [];
  let view = 'play';          // 'play' | 'library'
  let libQuery = '';
  let libFilter = 'all';      // 'all' | 'audio' | 'youtube'
  let highlight = null;       // pista recién añadida
  let scrollToFresh = false;
  let ytDraft = '';
  let preview = null;

  const assetName = (id) => app.assetById(id)?.name || 'Pista borrada';
  const tracks = () => app.s.assets.filter(isTrack);
  const lists = () => app.s.audioDm || { playlists: { music: [], ambience: [] }, sfx: [] };

  const pickerItems = (exclude, { filesOnly = false } = {}) => tracks()
    .filter((a) => !exclude.includes(a.id) && (!filesOnly || a.type === 'audio'))
    .sort(byName)
    .map((a) => ({ id: a.id, label: a.name, hint: [a.type === 'youtube' ? 'YouTube' : '', a.folder].filter(Boolean).join(', '), icon: a.type === 'youtube' ? 'square-play' : 'file-audio' }));

  function addTo(channel, id) {
    const L = lists();
    if (channel === 'sfx') return app.send('audio:sfxlist', { ids: [...new Set([...L.sfx, id])] });
    app.send('audio:playlist', { channel, ids: [...new Set([...L.playlists[channel], id])] });
  }
  function removeFrom(channel, id) {
    const L = lists();
    if (channel === 'sfx') return app.send('audio:sfxlist', { ids: L.sfx.filter((x) => x !== id) });
    app.send('audio:playlist', { channel, ids: L.playlists[channel].filter((x) => x !== id) });
  }
  function playNow(channel, id) {
    addTo(channel, id);
    app.send('audio:set', { channel, patch: { trackId: id } });
  }

  // ---------- En juego ----------
  function channelCard(name) {
    const st = app.s.audio.channels[name];
    const list = lists().playlists[name] || [];
    const set = (patch) => app.send('audio:set', { channel: name, patch });
    const dur = app.audio.duration(name);
    const pos = app.audio.expected(name);
    const seek = h('input.seek', { type: 'range', min: 0, max: dur || 1, step: 0.5, value: pos, disabled: !hasTrack(st), 'aria-label': `Posición de ${CHANNEL_LABEL[name]}`, onchange: (e) => set({ position: Number(e.target.value) }) });
    const time = h('span.time', `${fmtTime(pos)} / ${fmtTime(dur)}`);
    // La barra solo deja de moverse mientras la arrastras. Antes se quedaba quieta todo el rato
    // que tenía el foco (tras tocarla), y al dar la vuelta una pista en bucle parecía llena.
    let dragging = false;
    seek.addEventListener('pointerdown', () => { dragging = true; });
    const release = () => { dragging = false; };
    seek.addEventListener('pointerup', release);
    seek.addEventListener('pointercancel', release);
    seek.addEventListener('change', release);
    timers.push(() => {
      const d = app.audio.duration(name), p = app.audio.expected(name);
      if (!dragging) { seek.max = d || 1; seek.value = p; }
      time.textContent = `${fmtTime(p)} / ${fmtTime(d)}`;
    });

    return h(`div.channel-card${st.playing ? '.playing' : ''}`,
      h('div.channel-head', h('h3', CHANNEL_LABEL[name]), h('span.now', st.videoId ? icon('square-play', 13) : null, hasTrack(st) ? st.name : 'En silencio')),
      h('div.transport',
        h('button.icon-btn', { title: 'Anterior', 'aria-label': 'Anterior', onclick: () => app.send('audio:next', { channel: name, dir: -1 }) }, icon('skip-back', 17)),
        h('button.play-btn', { title: st.playing ? 'Pausa' : 'Reproducir', 'aria-label': st.playing ? 'Pausa' : 'Reproducir', disabled: !hasTrack(st) && !list.length, onclick: () => {
          if (!hasTrack(st) && list.length) set({ trackId: list[0] });
          else set({ playing: !st.playing });
        } }, icon(st.playing ? 'pause' : 'play', 20)),
        h('button.icon-btn', { title: 'Parar', 'aria-label': 'Parar', onclick: () => set({ stop: true }) }, icon('square', 16)),
        h('button.icon-btn', { title: 'Siguiente', 'aria-label': 'Siguiente', onclick: () => app.send('audio:next', { channel: name, dir: 1 }) }, icon('skip-forward', 17)),
        h('label.vol', icon('volume-2', 15), h('input', { type: 'range', min: 0, max: 1, step: 0.02, value: st.volume, 'aria-label': `Volumen de ${CHANNEL_LABEL[name]} para todos`, oninput: (e) => sendVolume(name, Number(e.target.value)) }))),
      h('div.seek-row', seek, time),
      h('div.seg.full.repeat-seg', { role: 'radiogroup', 'aria-label': `Al terminar una pista de ${CHANNEL_LABEL[name]}` }, REPEAT.map((m) => {
        const on = repeatOf(st) === m.id;
        return h(`button${on ? '.on' : ''}`, {
          type: 'button', role: 'radio', 'aria-checked': String(on), title: m.hint,
          // Se manda la posición real para que, al quitar el bucle, la pista siga donde suena.
          onclick: () => { if (!on) set(hasTrack(st) ? { repeat: m.id, position: app.audio.expected(name) } : { repeat: m.id }); },
        }, icon(m.icon, 14), m.label);
      })),
      h('ol.playlist', list.map((id, i) => h(`li${id === st.trackId ? '.current' : ''}`,
        h('button.track', { onclick: () => set({ trackId: id }), title: 'Reproducir para todos' }, h('span.n', String(i + 1)), app.assetById(id)?.type === 'youtube' ? icon('square-play', 13) : null, h('span.track-name', assetName(id))),
        h('button.icon-btn', { title: 'Quitar de la lista', 'aria-label': 'Quitar de la lista', onclick: () => removeFrom(name, id) }, icon('x', 14))))),
      searchPicker({
        items: pickerItems(list),
        placeholder: tracks().length ? 'Buscar en la biblioteca para añadir…' : 'Añade pistas desde la pestaña Biblioteca',
        label: `Añadir pista a ${CHANNEL_LABEL[name]}`,
        onPick: (item) => addTo(name, item.id),
      }));
  }

  function sfxCard() {
    const ids = lists().sfx;
    return h('div.channel-card',
      h('div.channel-head', h('h3', 'Efectos'), h('span.now', 'Suenan una vez para todos')),
      ids.length ? h('div.sfx-grid', ids.map((id) => h('div.sfx',
        h('button.btn.small', { onclick: () => app.send('audio:sfx', { assetId: id, volume: 1 }) }, icon('radio', 14), assetName(id)),
        h('button.icon-btn', { title: 'Quitar', 'aria-label': 'Quitar efecto', onclick: () => removeFrom('sfx', id) }, icon('x', 13))))) : h('p.hint', 'Puertas, rugidos, truenos… lo que quieras lanzar en el momento.'),
      searchPicker({
        items: pickerItems(ids, { filesOnly: true }),
        placeholder: 'Buscar efecto para añadir…',
        label: 'Añadir efecto',
        onPick: (item) => addTo('sfx', item.id),
      }));
  }

  function localVolumes() {
    const L = app.audio.local;
    const row = (key, label) => h('label.vol-row', h('span', label), h('input', { type: 'range', min: 0, max: 1, step: 0.02, value: L[key], oninput: (e) => app.audio.setLocal({ [key]: Number(e.target.value) }) }));
    return h('div.channel-card.local',
      h('div.channel-head', h('h3', 'Tu volumen'), h('span.now', 'Solo en este dispositivo')),
      row('master', 'General'), row('music', 'Música'), row('ambience', 'Ambiente'), row('sfx', 'Efectos'),
      !app.audio.unlocked ? h('button.btn.primary.small.unlock-btn', { onclick: () => app.audio.unlock() }, icon('volume-2', 15), 'Activar sonido') : null);
  }

  function playerNowPlaying() {
    return ['music', 'ambience'].map((name) => {
      const st = app.s.audio.channels[name];
      const mode = REPEAT.find((m) => m.id === repeatOf(st));
      return h(`div.channel-card${st.playing ? '.playing' : ''}`,
        h('div.channel-head', h('h3', CHANNEL_LABEL[name]), h('span.now', hasTrack(st) && st.playing ? st.name : 'En silencio')),
        hasTrack(st) && st.playing && mode.id !== 'off' ? h('span.repeat-note', icon(mode.icon, 13), mode.label) : null);
    });
  }

  // ---------- Biblioteca de música ----------
  const listBox = h('div.track-lib');
  const fileInput = h('input', { type: 'file', multiple: true, accept: 'audio/*', hidden: true, onchange: async () => {
    const added = await uploadFiles(app, fileInput.files, '').catch(() => []);
    fileInput.value = '';
    const audio = added.filter((a) => a.type === 'audio');
    if (audio.length) { highlight = audio[0].id; scrollToFresh = true; toast(audio.length === 1 ? `«${audio[0].name}» está en la biblioteca` : `${audio.length} pistas añadidas a la biblioteca`); }
  } });

  function youtubeForm() {
    const input = h('input.input', { type: 'url', value: ytDraft, placeholder: 'Pega un enlace de YouTube', 'aria-label': 'Enlace de YouTube', autocomplete: 'off', inputmode: 'url', oninput: (e) => { ytDraft = e.target.value; } });
    const btn = h('button.btn.primary', { type: 'submit' }, icon('plus', 15), 'Añadir');
    return h('form.yt-add', { onsubmit: async (e) => {
      e.preventDefault();
      const url = input.value.trim();
      if (!url) return input.focus();
      btn.disabled = true;
      try {
        const res = await app.request('asset:youtube', { url });
        highlight = res.asset.id;
        scrollToFresh = true;
        libQuery = ''; libFilter = 'all'; ytDraft = '';
        toast(res.existed ? `«${res.asset.name}» ya estaba en la biblioteca` : `«${res.asset.name}» añadido a la biblioteca`);
        input.value = '';
        render();
      } catch (err) { toast(err.message, 'error', 5000); btn.disabled = false; input.focus(); }
    } }, input, btn);
  }

  function toggleChip(channel, label, a, on, disabled = false) {
    return h(`button.chip${on ? '.on' : ''}`, {
      type: 'button', disabled, 'aria-pressed': String(on),
      title: disabled ? 'Los efectos solo pueden ser archivos de audio' : on ? `Quitar de ${label}` : `Añadir a ${label}`,
      onclick: () => (on ? removeFrom(channel, a.id) : addTo(channel, a.id)),
    }, on ? icon('check', 12) : null, label);
  }

  function previewButton(a) {
    if (a.type === 'youtube') {
      return h('a.icon-btn', { href: a.url, target: '_blank', rel: 'noopener', title: 'Abrir en YouTube', 'aria-label': `Abrir ${a.name} en YouTube` }, icon('external-link', 15));
    }
    const playing = preview?.dataset.id === a.id && !preview.paused;
    return h('button.icon-btn', {
      title: playing ? 'Parar la escucha' : 'Escuchar solo tú', 'aria-label': `Escuchar ${a.name}`,
      onclick: () => {
        if (preview && preview.dataset.id === a.id && !preview.paused) { preview.pause(); renderLibList(); return; }
        preview?.pause();
        preview = new Audio(fileUrl(app.cid, a.file));
        preview.dataset.id = a.id;
        preview.volume = 0.7;
        preview.addEventListener('ended', renderLibList);
        preview.play().catch(() => {});
        renderLibList();
      },
    }, icon(playing ? 'pause' : 'play', 15));
  }

  function trackMenu(a, e) {
    contextMenu(e.clientX, e.clientY, [
      { label: 'Poner ya en Música', icon: 'music', onClick: () => playNow('music', a.id) },
      { label: 'Poner ya en Ambiente', icon: 'cloud-fog', onClick: () => playNow('ambience', a.id) },
      '-',
      { label: 'Renombrar', icon: 'pen-line', onClick: async () => { const n = await promptBox('Nombre', { value: a.name, okLabel: 'Guardar' }); if (n?.trim()) app.send('asset:update', { id: a.id, patch: { name: n.trim() } }); } },
      { label: 'Mover a carpeta', icon: 'folder', onClick: async () => { const f = await promptBox('Carpeta', { value: a.folder || '', placeholder: 'Ej.: Combate, Tabernas…', okLabel: 'Guardar' }); if (f != null) app.send('asset:update', { id: a.id, patch: { folder: f.trim() } }); } },
      { label: a.type === 'youtube' ? 'Quitar de la biblioteca' : 'Eliminar archivo', icon: 'trash-2', danger: true, onClick: async () => {
        const text = a.type === 'youtube' ? `¿Quitar «${a.name}» de la biblioteca? También sale de las listas.` : `¿Eliminar «${a.name}» del servidor? También sale de las listas.`;
        if (await confirmBox(text, { danger: true, okLabel: a.type === 'youtube' ? 'Quitar' : 'Eliminar' })) app.send('asset:delete', { id: a.id });
      } },
    ]);
  }

  function renderLibList() {
    const L = lists();
    const q = normalize(libQuery.trim());
    const all = tracks();
    const items = all
      .filter((a) => libFilter === 'all' || a.type === libFilter)
      .filter((a) => !q || normalize(`${a.name} ${a.folder || ''}`).includes(q))
      .sort(byName);
    if (!items.length) {
      fill(listBox, h('p.empty', all.length ? 'Ninguna pista coincide con la búsqueda.' : 'Aún no hay música. Sube archivos de audio o pega un enlace de YouTube arriba.'));
      return;
    }
    const groups = new Map();
    for (const a of items) {
      const k = a.folder || '';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(a);
    }
    const blocks = [];
    for (const [folder, list] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, 'es'))) {
      if (folder) blocks.push(h('h3.folder', icon('folder', 15), folder));
      blocks.push(h('ul.track-rows', list.map((a) => h(`li.track-row${a.id === highlight ? '.fresh' : ''}`,
        previewButton(a),
        h('div.track-info',
          h('span.track-title', { title: a.name }, a.name),
          h('span.track-meta', a.type === 'youtube' ? [icon('square-play', 12), 'YouTube'] : [icon('file-audio', 12), fmtSize(a.size)])),
        h('div.track-chips',
          toggleChip('music', 'Música', a, L.playlists.music.includes(a.id)),
          toggleChip('ambience', 'Ambiente', a, L.playlists.ambience.includes(a.id)),
          toggleChip('sfx', 'Efectos', a, L.sfx.includes(a.id), a.type !== 'audio')),
        h('button.icon-btn', { title: 'Más opciones', 'aria-label': `Opciones de ${a.name}`, onclick: (e) => trackMenu(a, e) }, icon('ellipsis', 16))))));
    }
    fill(listBox, ...blocks);
    if (scrollToFresh) { scrollToFresh = false; requestAnimationFrame(() => listBox.querySelector('.fresh')?.scrollIntoView({ block: 'nearest' })); }
  }

  function libraryView() {
    const count = (t) => tracks().filter((a) => t === 'all' || a.type === t).length;
    const filters = h('div.seg.full', [['all', 'Todo'], ['audio', 'Archivos'], ['youtube', 'YouTube']].map(([v, l]) => h(`button${libFilter === v ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(libFilter === v), onclick: () => { libFilter = v; render(); } }, `${l} (${count(v)})`)));
    const search = h('input.input', { type: 'search', value: libQuery, placeholder: 'Buscar por nombre o carpeta…', 'aria-label': 'Buscar en la música', oninput: (e) => { libQuery = e.target.value; renderLibList(); } });
    renderLibList();
    return h('div.lib-view',
      h('div.channel-card.add-card',
        h('div.channel-head', h('h3', 'Añadir música')),
        youtubeForm(),
        h('p.hint', 'Los vídeos de YouTube suenan con su reproductor a la vista en una esquina del tablero, como pide YouTube. Algunos vídeos no se dejan reproducir fuera de su web.'),
        h('div.or-line', 'o'),
        h('button.btn', { type: 'button', onclick: () => fileInput.click() }, icon('upload', 15), 'Subir archivos de audio'), fileInput),
      search, filters, listBox);
  }

  // ---------- Montaje ----------
  function render() {
    timers.length = 0;
    if (!app.isDM) {
      fill(body, h('div.panel-head', h('h2', 'Música y sonido')), ...playerNowPlaying(), localVolumes());
      return;
    }
    const tabs = h('div.seg.full.music-tabs', { role: 'tablist' },
      h(`button${view === 'play' ? '.on' : ''}`, { role: 'tab', 'aria-selected': String(view === 'play'), onclick: () => { view = 'play'; render(); } }, icon('audio-lines', 15), 'En juego'),
      h(`button${view === 'library' ? '.on' : ''}`, { role: 'tab', 'aria-selected': String(view === 'library'), onclick: () => { view = 'library'; render(); } }, icon('list-music', 15), `Biblioteca (${tracks().length})`));
    fill(body,
      h('div.panel-head', h('h2', 'Música y sonido')),
      tabs,
      ...(view === 'play' ? [channelCard('music'), channelCard('ambience'), sfxCard(), localVolumes()] : [libraryView()]));
  }

  el.append(body);
  setInterval(() => { if (!el.hidden) timers.forEach((t) => t()); }, 500);
  // Al repintar se conserva el foco y el cursor del campo en el que escribes;
  // mientras arrastras un deslizador no se repinta para no cortarte el gesto.
  const rerender = safeRender(el, () => {
    const a = document.activeElement;
    const inside = el.contains(a);
    if (inside && a.closest('.picker')) return;
    // Mientras arrastras un deslizador, safeRender espera a que lo sueltes.
    const label = inside && ['search', 'url', 'text', 'range'].includes(a.type) ? a.getAttribute('aria-label') : null;
    const caret = label && a.type !== 'range' ? [a.selectionStart, a.selectionEnd] : null;
    render();
    if (!label) return;
    const again = body.querySelector(`[aria-label="${CSS.escape(label)}"]`);
    if (!again) return;
    again.focus({ preventScroll: true });
    if (caret) try { again.setSelectionRange(...caret); } catch { /* type=url no admite selección */ }
  });
  app.on('init', render);
  app.on('audio', rerender);
  app.on('audioDm', rerender);
  app.on('assets', rerender);
  // Al activarse el sonido (con el primer clic en la página) solo sobra el botón «Activar sonido»;
  // repintar todo el panel en ese momento hacía que ese primer clic se perdiera.
  app.on('audio:unlocked', () => el.querySelectorAll('.unlock-btn').forEach((b) => b.remove()));

  return { id: 'music', label: 'Música y sonido', icon: 'music', el, onShow: render };
}
