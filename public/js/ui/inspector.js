// Inspector: propiedades del objeto seleccionado en el tablero.
import { h, icon, fill, fileUrl } from '../util.js';
import { cellBox, snapCenter } from '../board/grid.js';

const RINGS = [null, '#f4b04a', '#e06464', '#7fbf8a', '#6fb3e0', '#a98bf0', '#e9dfc8'];
const TEXT_COLORS = ['#e9dfc8', '#f4b04a', '#e06464', '#7fbf8a', '#6fb3e0', '#141823'];

export function createInspector(app, host) {
  host.hidden = true;

  const render = () => {
    const item = app.selectedId ? app.itemById(app.selectedId) : null;
    if (!item || app.tool !== 'select') { host.hidden = true; fill(host); return; }
    if (!app.isDM && !(item.kind === 'drawing' && item.owner === app.me.name)) {
      host.hidden = false;
      fill(host, h('div.insp-head', h('strong', item.label || 'Ficha'), item.owner ? h('span.muted.small', `de ${item.owner}`) : null));
      return;
    }
    if (!app.isDM) {
      host.hidden = false;
      fill(host, h('div.insp-head', h('strong', 'Tu dibujo')), h('div.insp-row', h('button.btn.small.danger', { onclick: () => app.removeItems([item.id]) }, icon('trash-2', 15), 'Borrar')));
      return;
    }
    host.hidden = false;
    fill(host, ...dmControls(app, item));
  };

  app.on('selection', render);
  app.on('tool', render);
  app.on('items', () => { if (app.selectedId && !host.contains(document.activeElement)) render(); });
  app.on('players', render);
}

function dmControls(app, item) {
  const set = (patch) => app.updateItem(item.id, patch);
  const grid = app.scene().grid;
  const cb = cellBox(grid);
  const kindName = item.kind === 'image' ? ({ map: 'Mapa', prop: 'Decorado', token: 'Ficha' }[item.layer] || 'Imagen') : item.kind === 'text' ? 'Texto' : 'Dibujo';

  const head = h('div.insp-head',
    item.kind === 'image' ? h('img.insp-thumb', { src: fileUrl(app.cid, item.src), alt: '' }) : h('span.insp-kind', icon(item.kind === 'text' ? 'type' : 'pencil', 16)),
    h('div.insp-title', h('strong', item.label || kindName), h('span.muted.small', kindName)),
    item.hidden ? h('span.secret-badge', icon('eye-off', 13), 'Solo tú lo ves') : null,
    h('button.icon-btn', { title: 'Cerrar', 'aria-label': 'Cerrar', onclick: () => app.select(null) }, icon('x', 16)));

  const flags = h('div.insp-row',
    h(`button.btn.small${item.hidden ? '.secret-on' : ''}`, { title: 'Ocultar o mostrar a los jugadores (H)', onclick: () => set({ hidden: !item.hidden }) }, icon(item.hidden ? 'eye-off' : 'eye', 15), item.hidden ? 'Oculto' : 'Visible'),
    h(`button.btn.small${item.locked ? '.on' : ''}`, { title: 'Bloquear para que no se mueva sin querer (L)', onclick: () => { set({ locked: !item.locked }); app.board.refreshInteractivity(); } }, icon(item.locked ? 'lock' : 'lock-open', 15), item.locked ? 'Bloqueado' : 'Libre'),
    h('button.icon-btn', { title: 'Duplicar (Ctrl+D)', 'aria-label': 'Duplicar', onclick: () => app.duplicate(item) }, icon('copy', 16)),
    h('button.icon-btn', { title: 'Traer al frente', 'aria-label': 'Traer al frente', onclick: () => app.order(item, 'front') }, icon('chevrons-up', 16)),
    h('button.icon-btn', { title: 'Enviar al fondo', 'aria-label': 'Enviar al fondo', onclick: () => app.order(item, 'back') }, icon('chevrons-down', 16)),
    h('button.icon-btn.danger', { title: 'Eliminar (Supr)', 'aria-label': 'Eliminar', onclick: () => app.removeItems([item.id]) }, icon('trash-2', 16)));

  if (item.kind === 'image') {
    const wCells = Math.round((item.w / cb.w) * 100) / 100;
    const hCells = Math.round((item.h / cb.h) * 100) / 100;
    const owners = Object.entries(app.s.players || {}).filter(([, p]) => p.role !== 'dm').map(([n]) => n);
    return [
      head,
      h('div.insp-grid',
        h('label.field', h('span', 'Nombre'), h('input.input', { value: item.label || '', maxlength: 80, onchange: (e) => set({ label: e.target.value }) })),
        h('label.field', h('span', 'Capa'), h('select.input', { value: item.layer, onchange: (e) => set({ layer: e.target.value, ...(e.target.value === 'map' ? { locked: true } : {}) }) },
          h('option', { value: 'map' }, 'Mapa'), h('option', { value: 'prop' }, 'Decorado'), h('option', { value: 'token' }, 'Ficha'))),
        h('label.field', h('span', 'Ancho (casillas)'), h('input.input', {
          type: 'number', min: 0.25, step: 0.25, value: wCells,
          onchange: (e) => { const w = Math.max(0.1, Number(e.target.value) || 1) * cb.w; set({ w, h: item.h * (w / item.w) }); },
        })),
        h('label.field', h('span', 'Alto (casillas)'), h('input.input', {
          type: 'number', min: 0.25, step: 0.25, value: hCells,
          onchange: (e) => set({ h: Math.max(0.1, Number(e.target.value) || 1) * cb.h }),
        })),
        item.layer === 'token' ? h('label.field', h('span', 'Controla'), h('select.input', { value: item.owner || '', onchange: (e) => set({ owner: e.target.value || null }) },
          h('option', { value: '' }, 'Nadie en concreto'), owners.map((n) => h('option', { value: n }, n)))) : null,
        h('label.field', h('span', 'Giro (°)'), h('input.input', { type: 'number', step: 15, value: Math.round(item.rotation || 0), onchange: (e) => set({ rotation: Number(e.target.value) || 0 }) })),
      ),
      item.layer === 'token' ? h('div.insp-row', h('span.opt-label', 'Anillo'), h('div.swatches', RINGS.map((c) => h(`button.swatch${(item.ring || null) === c ? '.on' : ''}${c ? '' : '.none'}`, {
        style: c ? { '--c': c } : {}, title: c || 'Sin anillo', 'aria-label': c ? `Anillo ${c}` : 'Sin anillo', onclick: () => set({ ring: c }),
      })))) : null,
      h('div.insp-row',
        item.layer === 'token' ? h('label.check', h('input', { type: 'checkbox', checked: item.showLabel !== false, onchange: (e) => set({ showLabel: e.target.checked }) }), h('span', 'Mostrar nombre')) : null,
        h('button.btn.small.ghost', { onclick: () => set({ flipX: !item.flipX }) }, icon('flip-horizontal-2', 15), 'Voltear'),
        h('button.btn.small.ghost', { onclick: () => { const p = snapCenter(grid, item.x, item.y, Math.max(1, Math.round(item.w / cb.w)), Math.max(1, Math.round(item.h / cb.h))); set(p); } }, icon('grid-3x3', 15), 'Ajustar al grid'),
        item.layer === 'token' ? h('button.btn.small.ghost', { onclick: () => app.addToInitiative(item) }, icon('swords', 15), 'A la iniciativa') : null,
      ),
      flags,
    ];
  }

  if (item.kind === 'text') {
    return [
      head,
      h('label.field', h('span', 'Texto'), h('textarea.input', { rows: 3, value: item.text, onchange: (e) => set({ text: e.target.value || ' ' }) })),
      h('div.insp-row',
        h('label.field.narrow', h('span', 'Tamaño'), h('input.input', { type: 'number', min: 6, max: 400, value: item.fontSize, onchange: (e) => set({ fontSize: Number(e.target.value) || 24 }) })),
        h('div.swatches', TEXT_COLORS.map((c) => h(`button.swatch${item.color === c ? '.on' : ''}`, { style: { '--c': c }, 'aria-label': `Color ${c}`, onclick: () => set({ color: c }) }))),
        h('label.check', h('input', { type: 'checkbox', checked: !!item.bg, onchange: (e) => set({ bg: e.target.checked ? '#141823cc' : null }) }), h('span', 'Fondo')),
      ),
      flags,
    ];
  }

  // Dibujo
  return [
    head,
    item.owner ? h('p.muted.small', `Dibujado por ${item.owner}`) : null,
    h('div.insp-row', h('div.swatches', ['#f4b04a', '#e9dfc8', '#e06464', '#7fbf8a', '#6fb3e0', '#a98bf0'].map((c) => h(`button.swatch${item.stroke === c ? '.on' : ''}`, { style: { '--c': c }, 'aria-label': `Color ${c}`, onclick: () => set({ stroke: c, fill: item.fill ? c + '40' : null }) })))),
    flags,
  ];
}
