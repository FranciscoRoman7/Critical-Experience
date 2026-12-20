// Escenas (solo DM): crear, preparar a escondidas, activar para los jugadores y configurar el grid.
import { h, icon, promptBox, confirmBox, contextMenu, debounce, toast, fill } from '../util.js';
import { GRID_LABELS, MEASUREMENT_LABELS } from '../board/grid.js';

export function createScenesPanel(app) {
  const el = h('section.panel', { 'aria-label': 'Escenas' });
  const listBox = h('div.scene-list');
  const settingsBox = h('div.scene-settings');

  const sendGrid = debounce((sceneId, grid) => app.send('scene:update', { id: sceneId, patch: { grid } }), 150);

  async function createScene() {
    const name = await promptBox('Nueva escena', { placeholder: 'La taberna del Ciervo Blanco', okLabel: 'Crear' });
    if (name == null) return;
    try {
      const res = await app.request('scene:create', { name: name.trim() || 'Escena nueva' });
      setTimeout(() => app.viewScene(res.id), 50);
    } catch (err) { toast(err.message, 'error'); }
  }

  function sceneMenu(scene, e) {
    const idx = app.s.scenes.indexOf(scene);
    const ids = app.s.scenes.map((s) => s.id);
    const move = (d) => { const j = idx + d; if (j < 0 || j >= ids.length) return; [ids[idx], ids[j]] = [ids[j], ids[idx]]; app.send('scene:reorder', { ids }); };
    contextMenu(e.clientX, e.clientY, [
      { label: 'Llevar a los jugadores aquí', icon: 'send', onClick: () => app.send('scene:activate', { id: scene.id }) },
      { label: 'Renombrar', icon: 'pen-line', onClick: async () => { const n = await promptBox('Nombre de la escena', { value: scene.name, okLabel: 'Guardar' }); if (n?.trim()) app.send('scene:update', { id: scene.id, patch: { name: n.trim() } }); } },
      { label: 'Duplicar', icon: 'copy', onClick: () => app.request('scene:create', { copyFrom: scene.id }).catch((err) => toast(err.message, 'error')) },
      { label: 'Subir', icon: 'arrow-up', onClick: () => move(-1) },
      { label: 'Bajar', icon: 'arrow-down', onClick: () => move(1) },
      '-',
      { label: 'Eliminar escena', icon: 'trash-2', danger: true, onClick: async () => { if (await confirmBox(`¿Eliminar «${scene.name}» con todo lo que contiene? Si no la has guardado en una sesión, no se puede recuperar.`, { danger: true, okLabel: 'Eliminar' })) app.send('scene:delete', { id: scene.id }); } },
    ]);
  }

  function renderList() {
    fill(listBox, ...app.s.scenes.map((s) => {
      const live = s.id === app.s.activeSceneId;
      const viewing = s.id === app.viewSceneId;
      return h(`div.scene-row${viewing ? '.viewing' : ''}`,
        h('button.scene-open', { onclick: () => app.viewScene(s.id), title: viewing ? 'Estás viendo esta escena' : 'Abrir para preparar (los jugadores no la ven)' },
          h('span.scene-swatch', { style: { background: s.bg } }),
          h('span.scene-title', s.name),
          live ? h('span.live-chip.small', h('span.dot'), 'En juego') : null),
        h('button.icon-btn', { title: 'Más acciones', 'aria-label': `Acciones de ${s.name}`, onclick: (e) => sceneMenu(s, e) }, icon('settings', 16)));
    }));
  }

  function renderSettings() {
    const scene = app.scene();
    if (!scene) { fill(settingsBox); return; }
    if (settingsBox.contains(document.activeElement) && document.activeElement.type !== 'checkbox') return;
    const g = scene.grid;
    const setGrid = (patch) => { Object.assign(g, patch); app.board.stage.batchDraw(); sendGrid(scene.id, { ...g }); };
    const num = (label, key, opts = {}) => h('label.field', h('span', label), h('input.input', {
      type: 'number', value: g[key], step: opts.step || 1, min: opts.min, max: opts.max,
      oninput: (e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setGrid({ [key]: v }); },
    }));
    fill(settingsBox, 
      h('h3', 'Escena que estás viendo'),
      h('div.insp-grid',
        h('label.field', h('span', 'Nombre'), h('input.input', { value: scene.name, onchange: (e) => app.send('scene:update', { id: scene.id, patch: { name: e.target.value } }) })),
        h('label.field', h('span', 'Color de fondo'), h('input.input.color', { type: 'color', value: scene.bg, onchange: (e) => app.send('scene:update', { id: scene.id, patch: { bg: e.target.value } }) })),
      ),
      h('h3', 'Grid'),
      h('div.insp-grid',
        h('label.field', h('span', 'Tipo'), h('select.input', { value: g.type, onchange: (e) => { setGrid({ type: e.target.value }); renderSettings(); } }, Object.entries(GRID_LABELS).map(([v, l]) => h('option', { value: v }, l)))),
        num('Tamaño de casilla (px)', 'size', { min: 8, max: 1000 }),
        num('Desplazamiento X', 'offsetX', { step: 1 }),
        num('Desplazamiento Y', 'offsetY', { step: 1 }),
        h('label.field', h('span', 'Cada casilla son'), h('div.inline', h('input.input', { type: 'number', value: g.scale, min: 0.1, step: 0.5, oninput: (e) => setGrid({ scale: Number(e.target.value) || 5 }) }), h('input.input.unit', { value: g.unit, maxlength: 12, oninput: (e) => setGrid({ unit: e.target.value || 'ft' }) }))),
        h('label.field', h('span', 'Medir diagonales'), h('select.input', { value: g.measurement, onchange: (e) => setGrid({ measurement: e.target.value }) }, Object.entries(MEASUREMENT_LABELS).map(([v, l]) => h('option', { value: v }, l)))),
        h('label.field', h('span', 'Color de línea'), h('input.input.color', { type: 'color', value: g.color.slice(0, 7), onchange: (e) => setGrid({ color: e.target.value }) })),
        h('label.field', h('span', `Opacidad (${Math.round(g.opacity * 100)} %)`), h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: g.opacity, oninput: (e) => { setGrid({ opacity: Number(e.target.value) }); e.target.previousSibling.textContent = `Opacidad (${Math.round(g.opacity * 100)} %)`; } })),
        h('label.field', h('span', 'Grosor'), h('input.input', { type: 'number', min: 0.5, max: 10, step: 0.5, value: g.lineWidth, oninput: (e) => setGrid({ lineWidth: Number(e.target.value) || 1 }) })),
        h('label.field', h('span', 'Estilo'), h('select.input', { value: g.style, onchange: (e) => setGrid({ style: e.target.value }) }, h('option', { value: 'solid' }, 'Continuo'), h('option', { value: 'dashed' }, 'Discontinuo'), h('option', { value: 'dotted' }, 'Puntos'))),
      ),
      h('label.check', h('input', { type: 'checkbox', checked: g.snap, onchange: (e) => setGrid({ snap: e.target.checked }) }), h('span', 'Las fichas se ajustan a las casillas (mantén Alt al soltar para evitarlo)')),
      h('p.hint', 'Para cuadrar un mapa con el grid: selecciónalo y escribe en el inspector cuántas casillas mide de ancho. Afina con el desplazamiento X/Y.'),
      h('h3', 'Niebla'),
      h('div.insp-grid',
        h('label.field', h('span', 'Color de la niebla'), h('input.input.color', { type: 'color', value: scene.fog.color.slice(0, 7), onchange: (e) => app.send('fog:update', { sceneId: scene.id, patch: { color: e.target.value } }) })),
      ),
    );
  }

  el.append(
    h('div.panel-head', h('h2', 'Escenas'), h('button.btn.small.primary', { onclick: createScene }, icon('plus', 15), 'Nueva escena')),
    h('p.hint', 'Abre una escena para prepararla sin que la vean los jugadores. El punto marca la escena en juego.'),
    listBox,
    settingsBox,
  );

  const render = () => { if (!app.isDM) return; renderList(); renderSettings(); };
  app.on('init', render);
  app.on('scenes', render);
  app.on('viewScene', render);

  return { id: 'scenes', label: 'Escenas', icon: 'map', el, dmOnly: true, onShow: render };
}
