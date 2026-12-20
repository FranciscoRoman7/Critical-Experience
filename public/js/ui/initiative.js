// Iniciativa: orden de turnos compartido. El DM puede tener criaturas ocultas en la lista.
import { h, icon, uid, confirmBox, fill } from '../util.js';

export function createInitiativePanel(app) {
  const el = h('section.panel.initiative', { 'aria-label': 'Iniciativa' });

  const ini = () => app.s.initiative;
  const commit = () => { app.send('initiative:set', { initiative: ini() }); app.emit('initiative', ini()); };

  function step(d) {
    const I = ini();
    if (!I.entries.length) return;
    let t = I.turn + d;
    if (t >= I.entries.length) { t = 0; I.round += 1; }
    if (t < 0) { t = I.entries.length - 1; I.round = Math.max(1, I.round - 1); }
    I.turn = t;
    commit();
    focusEntry(I.entries[t]);
  }

  function focusEntry(entry) {
    if (!entry?.itemId) return;
    const item = app.itemById(entry.itemId);
    if (item) app.board.centerOn({ cx: item.x, cy: item.y });
  }

  function render() {
    const I = ini();
    if (app.isDM) {
      const nameIn = h('input.input', { placeholder: 'Nombre', 'aria-label': 'Nombre', maxlength: 60 });
      const valIn = h('input.input.num', { type: 'number', placeholder: 'Ini.', 'aria-label': 'Iniciativa' });
      const add = () => {
        if (!nameIn.value.trim()) return;
        I.entries.push({ id: uid(), name: nameIn.value.trim(), value: Number(valIn.value) || 0, itemId: null, hidden: false });
        commit(); render();
      };
      valIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
      nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
      const selected = app.selectedId ? app.itemById(app.selectedId) : null;
      fill(el, 
        h('div.panel-head', h('h2', 'Iniciativa'), h('span.round', `Ronda ${I.round}`)),
        h('div.ini-controls',
          h('button.btn.small', { onclick: () => step(-1), title: 'Turno anterior' }, icon('skip-back', 15), 'Anterior'),
          h('button.btn.small.primary', { onclick: () => step(1), title: 'Siguiente turno' }, 'Siguiente', icon('skip-forward', 15)),
          h('button.btn.small.ghost', { onclick: () => { I.entries.sort((a, b) => b.value - a.value); I.turn = 0; commit(); render(); } }, 'Ordenar'),
          h('button.btn.small.ghost.danger', { onclick: async () => { if (await confirmBox('¿Vaciar la iniciativa?', { okLabel: 'Vaciar', danger: true })) { I.entries = []; I.turn = 0; I.round = 1; commit(); render(); } } }, 'Vaciar')),
        I.entries.length ? h('ol.ini-list', I.entries.map((e, i) => h(`li${i === I.turn ? '.current' : ''}${e.hidden ? '.secret' : ''}`,
          h('input.input.num', { type: 'number', value: e.value, 'aria-label': `Iniciativa de ${e.name}`, onchange: (ev) => { e.value = Number(ev.target.value) || 0; commit(); } }),
          h('input.input', { value: e.name, 'aria-label': 'Nombre', onchange: (ev) => { e.name = ev.target.value || e.name; commit(); } }),
          e.itemId ? h('button.icon-btn', { title: 'Centrar en su ficha', 'aria-label': 'Centrar en su ficha', onclick: () => focusEntry(e) }, icon('crosshair', 15)) : null,
          h(`button.icon-btn${e.hidden ? '.secret-on' : ''}`, { title: e.hidden ? 'Oculto a los jugadores' : 'Visible para los jugadores', 'aria-pressed': String(e.hidden), onclick: () => { e.hidden = !e.hidden; commit(); render(); } }, icon(e.hidden ? 'eye-off' : 'eye', 15)),
          h('button.icon-btn', { title: 'Quitar', 'aria-label': `Quitar a ${e.name}`, onclick: () => { I.entries.splice(i, 1); if (I.turn >= I.entries.length) I.turn = 0; commit(); render(); } }, icon('x', 15))))) : h('p.empty', 'Añade criaturas a mano o desde una ficha seleccionada (clic derecho → Añadir a la iniciativa).'),
        h('div.ini-add', valIn, nameIn, h('button.btn.small', { onclick: add }, icon('plus', 14), 'Añadir')),
        selected && selected.kind === 'image' ? h('button.btn.small.ghost', { onclick: () => { app.addToInitiative(selected); render(); } }, icon('swords', 14), `Añadir «${selected.label || 'ficha'}»`) : null);
    } else {
      fill(el, 
        h('div.panel-head', h('h2', 'Iniciativa'), I.entries.length ? h('span.round', `Ronda ${I.round}`) : null),
        I.entries.length ? h('ol.ini-list.readonly', I.entries.map((e, i) => h(`li${i === I.turn ? '.current' : ''}`,
          h('span.ini-value', String(e.value)),
          h('button.ini-name', { onclick: () => focusEntry(e), disabled: !e.itemId }, e.name)))) : h('p.empty', 'Cuando empiece un combate, aquí verás el orden de turnos.'));
    }
  }

  app.on('init', render);
  app.on('initiative', () => { if (!el.contains(document.activeElement) || document.activeElement.tagName === 'BUTTON') render(); });
  app.on('selection', () => { if (app.isDM && !el.hidden) render(); });

  return { id: 'initiative', label: 'Iniciativa', icon: 'swords', el, onShow: render };
}
