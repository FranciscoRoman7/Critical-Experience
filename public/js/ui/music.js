// Música, ambiente y efectos: el DM controla, todos escuchan sincronizados.
import { h, icon, fmtTime, debounce, fill } from '../util.js';
import { uploadFiles } from './library.js';

const CHANNEL_LABEL = { music: 'Música', ambience: 'Ambiente' };

export function createMusicPanel(app) {
  const el = h('section.panel.music', { 'aria-label': 'Música y sonido' });
  const body = h('div');
  const sendVolume = debounce((channel, volume) => app.send('audio:set', { channel, patch: { volume } }), 120);
  const timers = [];

  const assetName = (id) => app.assetById(id)?.name || 'Pista borrada';

  function channelCard(name) {
    const st = app.s.audio.channels[name];
    const list = app.s.audioDm?.playlists?.[name] || [];
    const set = (patch) => app.send('audio:set', { channel: name, patch });
    const dur = app.audio.duration(name);
    const pos = app.audio.expected(name);
    const seek = h('input.seek', { type: 'range', min: 0, max: dur || 1, step: 0.5, value: pos, disabled: !st.file, 'aria-label': `Posición de ${CHANNEL_LABEL[name]}`, onchange: (e) => set({ position: Number(e.target.value) }) });
    const time = h('span.time', `${fmtTime(pos)} / ${fmtTime(dur)}`);
    timers.push(() => {
      const d = app.audio.duration(name), p = app.audio.expected(name);
      if (document.activeElement !== seek) { seek.max = d || 1; seek.value = p; }
      time.textContent = `${fmtTime(p)} / ${fmtTime(d)}`;
    });
    const available = app.s.assets.filter((a) => a.type === 'audio' && !list.includes(a.id));
    const addSelect = h('select.input', { 'aria-label': 'Pista para añadir' }, h('option', { value: '' }, available.length ? 'Añadir pista de la biblioteca…' : 'Sube audio a la biblioteca'), available.map((a) => h('option', { value: a.id }, a.name)));
    addSelect.addEventListener('change', () => { if (addSelect.value) app.send('audio:playlist', { channel: name, ids: [...list, addSelect.value] }); });

    return h(`div.channel-card${st.playing ? '.playing' : ''}`,
      h('div.channel-head', h('h3', CHANNEL_LABEL[name]), h('span.now', st.file ? st.name : 'En silencio')),
      h('div.transport',
        h('button.icon-btn', { title: 'Anterior', 'aria-label': 'Anterior', onclick: () => app.send('audio:next', { channel: name, dir: -1 }) }, icon('skip-back', 17)),
        h('button.play-btn', { title: st.playing ? 'Pausa' : 'Reproducir', 'aria-label': st.playing ? 'Pausa' : 'Reproducir', disabled: !st.file && !list.length, onclick: () => {
          if (!st.file && list.length) set({ trackId: list[0] });
          else set({ playing: !st.playing });
        } }, icon(st.playing ? 'pause' : 'play', 20)),
        h('button.icon-btn', { title: 'Parar', 'aria-label': 'Parar', onclick: () => set({ stop: true }) }, icon('square', 16)),
        h('button.icon-btn', { title: 'Siguiente', 'aria-label': 'Siguiente', onclick: () => app.send('audio:next', { channel: name, dir: 1 }) }, icon('skip-forward', 17)),
        h(`button.icon-btn${st.loop ? '.on' : ''}`, { title: st.loop ? 'Repite esta pista' : 'Al acabar pasa a la siguiente', 'aria-pressed': String(st.loop), onclick: () => set({ loop: !st.loop }) }, icon('repeat', 17)),
        h('label.vol', icon('volume-2', 15), h('input', { type: 'range', min: 0, max: 1, step: 0.02, value: st.volume, 'aria-label': `Volumen de ${CHANNEL_LABEL[name]} para todos`, oninput: (e) => sendVolume(name, Number(e.target.value)) }))),
      h('div.seek-row', seek, time),
      h('ol.playlist', list.map((id, i) => h(`li${id === st.trackId ? '.current' : ''}`,
        h('button.track', { onclick: () => set({ trackId: id }), title: 'Reproducir para todos' }, h('span.n', String(i + 1)), assetName(id)),
        h('button.icon-btn', { title: 'Quitar de la lista', 'aria-label': 'Quitar de la lista', onclick: () => app.send('audio:playlist', { channel: name, ids: list.filter((x) => x !== id) }) }, icon('x', 14))))),
      addSelect);
  }

  function sfxCard() {
    const ids = app.s.audioDm?.sfx || [];
    const available = app.s.assets.filter((a) => a.type === 'audio' && !ids.includes(a.id));
    const addSelect = h('select.input', { 'aria-label': 'Efecto para añadir' }, h('option', { value: '' }, 'Añadir efecto de la biblioteca…'), available.map((a) => h('option', { value: a.id }, a.name)));
    addSelect.addEventListener('change', () => { if (addSelect.value) app.send('audio:sfxlist', { ids: [...ids, addSelect.value] }); });
    return h('div.channel-card',
      h('div.channel-head', h('h3', 'Efectos'), h('span.now', 'Suenan una vez para todos')),
      ids.length ? h('div.sfx-grid', ids.map((id) => h('div.sfx',
        h('button.btn.small', { onclick: () => app.send('audio:sfx', { assetId: id, volume: 1 }) }, icon('radio', 14), assetName(id)),
        h('button.icon-btn', { title: 'Quitar', 'aria-label': 'Quitar efecto', onclick: () => app.send('audio:sfxlist', { ids: ids.filter((x) => x !== id) }) }, icon('x', 13))))) : h('p.hint', 'Puertas, rugidos, truenos… lo que quieras lanzar en el momento.'),
      addSelect);
  }

  function localVolumes() {
    const L = app.audio.local;
    const row = (key, label) => h('label.vol-row', h('span', label), h('input', { type: 'range', min: 0, max: 1, step: 0.02, value: L[key], oninput: (e) => app.audio.setLocal({ [key]: Number(e.target.value) }) }));
    return h('div.channel-card.local',
      h('div.channel-head', h('h3', 'Tu volumen'), h('span.now', 'Solo en este dispositivo')),
      row('master', 'General'), row('music', 'Música'), row('ambience', 'Ambiente'), row('sfx', 'Efectos'),
      !app.audio.unlocked ? h('button.btn.primary.small', { onclick: () => { app.audio.unlock(); render(); } }, icon('volume-2', 15), 'Activar sonido') : null);
  }

  function playerNowPlaying() {
    return ['music', 'ambience'].map((name) => {
      const st = app.s.audio.channels[name];
      return h(`div.channel-card${st.playing ? '.playing' : ''}`, h('div.channel-head', h('h3', CHANNEL_LABEL[name]), h('span.now', st.file && st.playing ? st.name : 'En silencio')));
    });
  }

  function render() {
    timers.length = 0;
    if (app.isDM) {
      const fileInput = h('input', { type: 'file', multiple: true, accept: 'audio/*', hidden: true, onchange: async () => {
        const added = await uploadFiles(app, fileInput.files).catch(() => []);
        const ids = added.filter((a) => a.type === 'audio').map((a) => a.id);
        if (ids.length) app.send('audio:playlist', { channel: 'music', ids: [...app.s.audioDm.playlists.music, ...ids] });
      } });
      fill(body, 
        h('div.panel-head', h('h2', 'Música y sonido'), h('button.btn.small', { onclick: () => fileInput.click() }, icon('upload', 15), 'Subir audio'), fileInput),
        channelCard('music'), channelCard('ambience'), sfxCard(), localVolumes());
    } else {
      fill(body, h('div.panel-head', h('h2', 'Música y sonido')), ...playerNowPlaying(), localVolumes());
    }
  }

  el.append(body);
  setInterval(() => { if (!el.hidden) timers.forEach((t) => t()); }, 500);
  const rerender = () => { if (!el.contains(document.activeElement) || document.activeElement.type !== 'range') render(); };
  app.on('init', render);
  app.on('audio', rerender);
  app.on('audioDm', rerender);
  app.on('assets', rerender);
  app.on('audio:unlocked', rerender);

  return { id: 'music', label: 'Música y sonido', icon: 'music', el, onShow: render };
}
