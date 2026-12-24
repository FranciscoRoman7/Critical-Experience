// Iniciativa: orden de turnos compartido, con contador de rondas.
// Se ordena sola por iniciativa, se pasa de turno con un botón (al dar la vuelta, sube la ronda)
// y puede sacarse a una ventana flotante como los dados. El DM puede tener criaturas ocultas.
import { h, icon, uid, confirmBox, fill, toast, contextMenu, safeRender } from '../util.js';
import { createFloating } from './floating.js';

// Ordena de mayor a menor iniciativa (los empates mantienen el orden en que entraron).
// Antes de empezar, el turno es siempre del primero; con el combate en marcha, sigue en quien estaba.
export function sortInitiative(I) {
  const started = I.round > 1 || I.turn > 0;
  const currentId = I.entries[I.turn]?.id;
  I.entries = I.entries.map((e, i) => [e, i]).sort((a, b) => b[0].value - a[0].value || a[1] - b[1]).map(([e]) => e);
  const t = started ? I.entries.findIndex((e) => e.id === currentId) : 0;
  I.turn = t >= 0 ? t : 0;
  return I;
}

export function createInitiativePanel(app) {
  const el = h('section.panel.initiative', { 'aria-label': 'Iniciativa' });
  const header = h('div.panel-head', h('h2', 'Iniciativa'));
  const body = h('div.ini-body');
  el.append(header, body);

  const ini = () => app.s.initiative;
  // Cambios propios del DM: se envían, se repinta ya (con el orden nuevo) y se avisa al resto de la mesa.
  let selfChange = false;
  const commit = () => {
    app.send('initiative:set', { initiative: ini() });
    render();
    selfChange = true;
    app.emit('initiative', ini());
    selfChange = false;
  };
  const isMine = (e) => !!e?.itemId && app.itemById(e.itemId)?.owner === app.me?.name;
  const currentEntry = () => { const I = ini(); return I.turn >= 0 ? I.entries[I.turn] : null; };

  async function pass(dir = 1) {
    const cur = currentEntry();
    try {
      await app.request('initiative:next', { dir, expectId: cur?.id });
      if (app.isDM) focusEntry(currentEntry());
    } catch (err) { toast(err.message, 'error'); }
  }

  function focusEntry(entry) {
    if (!entry?.itemId) return;
    const item = app.itemById(entry.itemId);
    if (item) app.board.centerOn({ cx: item.x, cy: item.y });
  }

  function addEntry(name, value) {
    const I = ini();
    I.entries.push({ id: uid(), name, value, itemId: null, hidden: false });
    sortInitiative(I);
    commit();
  }

  function moreMenu(e) {
    const I = ini();
    contextMenu(e.clientX, e.clientY, [
      { label: 'Empezar de nuevo (ronda 1)', icon: 'rotate-ccw', onClick: () => { I.round = 1; I.turn = 0; commit(); } },
      { label: 'Vaciar la iniciativa', icon: 'trash-2', danger: true, onClick: async () => { if (await confirmBox('¿Quitar a todos de la iniciativa?', { okLabel: 'Vaciar', danger: true })) { I.entries = []; I.turn = 0; I.round = 1; commit(); } } },
    ]);
  }

  // Ronda y turno, siempre a la vista (también en la ventana compacta).
  function status() {
    const I = ini();
    const cur = currentEntry();
    const n = I.entries.length;
    const next = n > 1 && I.turn >= 0 ? I.entries[(I.turn + 1) % n] : null;
    let who;
    if (!n) who = h('strong.ini-who.muted', 'Nadie todavía');
    else if (!cur) who = h('strong.ini-who', icon('eye-off', 15), 'Alguien que no ves');
    else who = h('strong.ini-who', cur.hidden ? icon('eye-off', 15) : null, cur.name, isMine(cur) ? h('span.mine-tag', 'tú') : null);
    return h('div.ini-status',
      h('div.ini-round', h('span', 'Ronda'), h('strong', String(I.round))),
      h('div.ini-current', h('span', 'Turno de'), who, next ? h('span.ini-next', `Después: ${next.name}`) : null));
  }

  function actions() {
    const I = ini();
    if (!I.entries.length) return null;
    if (app.isDM) {
      return h('div.ini-actions',
        h('button.btn.icon-only', { type: 'button', title: 'Volver al turno anterior', 'aria-label': 'Volver al turno anterior', onclick: () => pass(-1) }, icon('skip-back', 16)),
        h('button.btn.primary.pass-btn', { type: 'button', onclick: () => pass(1), title: 'Pasar al siguiente; al acabar la vuelta empieza otra ronda' }, 'Pasar turno', icon('skip-forward', 16)));
    }
    return isMine(currentEntry())
      ? h('div.ini-actions', h('button.btn.primary.pass-btn', { type: 'button', onclick: () => pass(1) }, 'Terminar mi turno', icon('skip-forward', 16)))
      : null;
  }

  function list() {
    const I = ini();
    if (!I.entries.length) {
      return h('p.empty', app.isDM
        ? 'Añade criaturas aquí abajo o desde una ficha del mapa (clic derecho, «Añadir a la iniciativa»). Se ordenan solas.'
        : 'Cuando empiece un combate, aquí verás el orden de turnos.');
    }
    return h(`ol.ini-list${app.isDM ? '' : '.readonly'}`, I.entries.map((e, i) => {
      const cls = `li${i === I.turn ? '.current' : ''}${e.hidden ? '.secret' : ''}${isMine(e) ? '.mine' : ''}`;
      if (!app.isDM) {
        return h(cls, h('span.ini-value', String(e.value)), h('button.ini-name', { type: 'button', onclick: () => focusEntry(e), disabled: !e.itemId }, e.name));
      }
      return h(cls,
        h('input.input.num', { type: 'number', value: e.value, 'aria-label': `Iniciativa de ${e.name}`, onchange: (ev) => { e.value = Number(ev.target.value) || 0; sortInitiative(I); commit(); } }),
        h('input.input', { value: e.name, 'aria-label': 'Nombre', onchange: (ev) => { e.name = ev.target.value.trim() || e.name; commit(); } }),
        e.itemId ? h('button.icon-btn', { type: 'button', title: 'Centrar en su ficha', 'aria-label': `Centrar en la ficha de ${e.name}`, onclick: () => focusEntry(e) }, icon('crosshair', 15)) : null,
        h(`button.icon-btn${e.hidden ? '.secret-on' : ''}`, { type: 'button', title: e.hidden ? 'Oculto a los jugadores' : 'Visible para los jugadores', 'aria-pressed': String(e.hidden), onclick: () => { e.hidden = !e.hidden; commit(); } }, icon(e.hidden ? 'eye-off' : 'eye', 15)),
        h('button.icon-btn', { type: 'button', title: 'Quitar', 'aria-label': `Quitar a ${e.name}`, onclick: () => {
          const wasCurrent = i === I.turn;
          I.entries.splice(i, 1);
          if (i < I.turn) I.turn -= 1;
          if (I.turn >= I.entries.length) I.turn = 0;
          if (wasCurrent && !I.entries.length) I.round = 1;
          commit();
        } }, icon('x', 15)));
    }));
  }

  function addRow() {
    if (!app.isDM) return null;
    const valIn = h('input.input.num', { type: 'number', placeholder: 'Ini.', 'aria-label': 'Iniciativa nueva' });
    const nameIn = h('input.input', { placeholder: 'Nombre', 'aria-label': 'Nombre nuevo', maxlength: 60 });
    const add = () => {
      const name = nameIn.value.trim();
      if (!name) { nameIn.focus(); return; }
      addEntry(name, Number(valIn.value) || 0);
      body.querySelector('.ini-add input.num')?.focus(); // listo para el siguiente
    };
    for (const inp of [valIn, nameIn]) inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    const selected = app.selectedId ? app.itemById(app.selectedId) : null;
    return h('div.ini-more',
      h('div.ini-add', valIn, nameIn, h('button.btn.small', { type: 'button', onclick: add }, icon('plus', 14), 'Añadir')),
      selected && selected.kind === 'image'
        ? h('button.btn.small.ghost', { type: 'button', onclick: () => app.addToInitiative(selected) }, icon('swords', 14), `Añadir «${selected.label || 'ficha'}»`)
        : null);
  }

  function render() {
    // Si estás escribiendo en un campo, se conserva el foco tras repintar.
    const a = document.activeElement;
    const label = body.contains(a) && a.tagName === 'INPUT' ? a.getAttribute('aria-label') : null;
    fill(body, status(), actions(), list(), addRow());
    const I = ini();
    float.setChip(I.entries.length ? `Ronda ${I.round}` : '', currentEntry() ? `Turno de ${currentEntry().name}` : '');
    if (label) body.querySelector(`[aria-label="${CSS.escape(label)}"]`)?.focus();
  }
  const rerender = safeRender(el, render);

  const float = createFloating({
    app, panelId: 'initiative', el, header, nodes: [body],
    key: 'hoguera:iniciativa-ventana', title: 'Iniciativa', noun: 'la iniciativa', headIcon: 'swords',
    awayArt: icon('swords', 54), awayText: 'La iniciativa está en una ventana que puedes mover por la pantalla.',
    size: { w: 340, h: 520 }, compactTitles: ['Solo la ronda y el turno', 'Ver toda la lista'],
  });

  // Aviso al jugador cuando le toca.
  let lastTurnId = null;
  function announce() {
    const cur = currentEntry();
    const id = cur?.id ?? null;
    if (id !== lastTurnId && cur && isMine(cur) && !app.isDM) toast(`¡Te toca, ${cur.name}!`, 'info', 5000);
    lastTurnId = id;
  }

  app.on('init', () => {
    if (app.isDM && !header.querySelector('.ini-menu')) {
      header.append(h('button.icon-btn.ini-menu', { type: 'button', title: 'Más opciones', 'aria-label': 'Más opciones de la iniciativa', onclick: moreMenu }, icon('ellipsis', 16)));
    }
    lastTurnId = currentEntry()?.id ?? null;
    render();
    float.restore();
  });
  app.on('initiative', () => {
    announce();
    if (selfChange) return;
    // No repintar mientras se edita un valor de la lista (se perdería lo escrito).
    const a = document.activeElement;
    if (a?.closest?.('.ini-list') && a.tagName === 'INPUT') { float.setChip(`Ronda ${ini().round}`); return; }
    rerender();
  });
  app.on('selection', () => { if (app.isDM) rerender(); });
  app.on('items', () => { if (!app.isDM && ini().entries.length) rerender(); });

  return { id: 'initiative', label: 'Iniciativa', icon: 'swords', el, onShow: render };
}
