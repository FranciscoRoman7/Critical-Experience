// Ajustes: permisos, contraseñas, sesiones guardadas y atajos.
import { h, icon, toast, confirmBox, fmtDate, fmtSize, debounce, fill } from '../util.js';

const SHORTCUTS = [
  ['V', 'Seleccionar y mover'], ['R', 'Medir'], ['D', 'Dibujar'], ['P', 'Señalar'], ['F', 'Niebla (DM)'], ['T', 'Texto (DM)'],
  ['Espacio + arrastrar', 'Mover la vista'], ['Rueda', 'Zoom'], ['Flechas', 'Mover la ficha una casilla'],
  ['H', 'Ocultar/mostrar selección (DM)'], ['L', 'Bloquear selección (DM)'], ['Ctrl+D', 'Duplicar (DM)'], ['Supr', 'Eliminar'],
  ['Alt al soltar', 'Colocar sin ajustar al grid'], ['Intro', 'Cerrar polígono de niebla'], ['Esc', 'Cancelar'],
];

export function createSettingsPanel(app) {
  const el = h('section.panel.settings', { 'aria-label': 'Ajustes' });
  const snapList = h('div.snap-list');
  const sendSettings = debounce((patch) => app.send('settings:set', { patch }), 250);

  async function loadSnapshots() {
    if (!app.isDM) return;
    try {
      const { list } = await app.request('snapshot:list');
      fill(snapList, ...(list.length ? list.map((s) => h(`div.snap-row${s.auto ? '.auto' : ''}`,
        h('div.snap-info', h('strong', s.label), h('span.muted.small', `${fmtDate(s.createdAt)} · ${fmtSize(s.size)}${s.auto ? ' · automático' : ''}`)),
        h('button.btn.small', { onclick: async () => {
          if (!(await confirmBox(`¿Volver a «${s.label}» (${fmtDate(s.createdAt)})? Antes se guarda una copia del estado actual, así que puedes deshacerlo.`, { okLabel: 'Restaurar' }))) return;
          app.request('snapshot:restore', { id: s.id }).catch((err) => toast(err.message, 'error'));
        } }, icon('rotate-ccw', 14), 'Restaurar'),
        h('a.icon-btn', { href: `/api/c/${encodeURIComponent(app.cid)}/snapshots/${encodeURIComponent(s.id)}/download`, title: 'Descargar copia', 'aria-label': 'Descargar copia', download: '' }, icon('download', 15)),
        h('button.icon-btn.danger', { title: 'Eliminar', 'aria-label': `Eliminar ${s.label}`, onclick: async () => { if (await confirmBox(`¿Eliminar la sesión guardada «${s.label}»?`, { danger: true, okLabel: 'Eliminar' })) { await app.request('snapshot:delete', { id: s.id }); loadSnapshots(); } } }, icon('trash-2', 15)))) : [h('p.empty', 'Todavía no hay sesiones guardadas.')]));
    } catch (err) {
      fill(snapList, h('p.form-error', err.message));
    }
  }

  async function changePasswords(player, dm) {
    const body = {};
    if (player) body.playerPassword = player;
    if (dm) body.dmPassword = dm;
    if (!Object.keys(body).length) return toast('Escribe al menos una contraseña nueva', 'error');
    const res = await fetch(`/api/c/${encodeURIComponent(app.cid)}/password`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem(`hoguera:${app.cid}`)}` }, body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return toast(data.error || 'No se pudo cambiar', 'error');
    toast('Contraseñas actualizadas. Quien ya está dentro sigue conectado.', 'info');
  }

  function render() {
    const shortcuts = h('details.shortcuts', h('summary', 'Atajos de teclado'), h('dl', SHORTCUTS.flatMap(([k, d]) => [h('dt', h('kbd', k)), h('dd', d)])));
    if (!app.isDM) {
      fill(el, 
        h('div.panel-head', h('h2', 'Ajustes')),
        h('p', 'Estás en la mesa como ', h('strong', app.me.name), '.'),
        shortcuts,
        h('button.btn.small', { onclick: () => app.logout() }, icon('log-out', 14), 'Salir de la mesa'));
      return;
    }
    const p = app.s.settings.permissions;
    const link = `${location.origin}/c/${app.cid}`;
    const newSnapLabel = h('input.input', { placeholder: 'Nombre (ej.: Final de la partida 3)', maxlength: 120 });
    const importInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async () => {
      const file = importInput.files[0];
      importInput.value = '';
      if (!file) return;
      try {
        const json = JSON.parse(await file.text());
        const res = await fetch(`/api/c/${encodeURIComponent(app.cid)}/import`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem(`hoguera:${app.cid}`)}` }, body: JSON.stringify(json) });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        toast('Sesión importada: ya puedes restaurarla desde la lista', 'info');
        loadSnapshots();
      } catch (err) { toast(`No se pudo importar: ${err.message}`, 'error'); }
    } });
    const pPlayer = h('input.input', { type: 'password', placeholder: 'Nueva contraseña de jugadores', autocomplete: 'new-password' });
    const pDm = h('input.input', { type: 'password', placeholder: 'Nueva contraseña del DM', autocomplete: 'new-password' });

    fill(el, 
      h('div.panel-head', h('h2', 'Ajustes de la mesa')),

      h('h3', 'Sesiones guardadas'),
      h('p.hint', 'Todo se guarda solo al momento. Aquí puedes crear puntos de guardado con nombre y volver a ellos. Cada 20 minutos de juego se guarda una copia automática, y otra cuando se va el último.'),
      h('div.inline', newSnapLabel, h('button.btn.small.primary', { onclick: async () => {
        try { await app.request('snapshot:create', { label: newSnapLabel.value || 'Sesión guardada' }); newSnapLabel.value = ''; toast('Sesión guardada', 'info'); loadSnapshots(); } catch (err) { toast(err.message, 'error'); }
      } }, icon('save', 14), 'Guardar')),
      snapList,
      h('div.inline',
        h('button.btn.small.ghost', { onclick: () => importInput.click() }, icon('upload', 14), 'Importar .json'),
        h('a.btn.small.ghost', { href: `/api/c/${encodeURIComponent(app.cid)}/export`, download: '' }, icon('download', 14), 'Exportar estado actual'),
        importInput),

      h('h3', 'Enlace para tus jugadores'),
      h('div.inline', h('input.input', { value: link, readonly: true, onfocus: (e) => e.target.select() }),
        h('button.btn.small', { onclick: () => navigator.clipboard?.writeText(link).then(() => toast('Enlace copiado', 'info', 1500)) }, icon('link', 14), 'Copiar')),

      h('h3', 'Qué pueden hacer los jugadores'),
      h('label.field', h('span', 'Mover fichas'), h('select.input', { value: p.moveTokens, onchange: (e) => app.send('settings:set', { patch: { permissions: { moveTokens: e.target.value } } }) },
        h('option', { value: 'all' }, 'Todas las fichas visibles'), h('option', { value: 'owned' }, 'Solo las que controlan'), h('option', { value: 'none' }, 'Ninguna'))),
      ...[['draw', 'Dibujar en el mapa'], ['ruler', 'Usar la regla'], ['ping', 'Señalar puntos']].map(([k, l]) => h('label.check', h('input', { type: 'checkbox', checked: p[k], onchange: (e) => app.send('settings:set', { patch: { permissions: { [k]: e.target.checked } } }) }), h('span', l))),

      h('h3', 'Tu vista como DM'),
      h('label.field', h('span', `Transparencia de la niebla para ti (${Math.round(app.s.settings.dmFogOpacity * 100)} %)`),
        h('input', { type: 'range', min: 0.05, max: 0.95, step: 0.05, value: app.s.settings.dmFogOpacity, oninput: (e) => { app.s.settings.dmFogOpacity = Number(e.target.value); app.board.applyFogOpacity(); sendSettings({ dmFogOpacity: Number(e.target.value) }); } })),

      h('h3', 'Campaña'),
      h('label.field', h('span', 'Nombre'), h('input.input', { value: app.s.name, maxlength: 100, onchange: (e) => app.send('settings:set', { patch: { name: e.target.value } }) })),
      h('div.insp-grid', pPlayer, pDm),
      h('button.btn.small', { onclick: () => changePasswords(pPlayer.value, pDm.value).then(() => { pPlayer.value = ''; pDm.value = ''; }) }, 'Cambiar contraseñas'),

      shortcuts,
      h('button.btn.small.ghost', { onclick: () => app.logout() }, icon('log-out', 14), 'Salir de la mesa'),
    );
    loadSnapshots();
  }

  const rerender = () => { if (!el.contains(document.activeElement)) render(); };
  app.on('init', render);
  app.on('settings', rerender);
  app.on('name', rerender);

  return { id: 'settings', label: 'Ajustes', icon: 'settings', el, onShow: () => { if (app.isDM) loadSnapshots(); } };
}
