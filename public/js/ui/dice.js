// Dados: la bandeja para tirar y el registro de tiradas de la mesa. Las tiradas se hacen en el servidor.
import { h, icon, confirmBox, fill, toast } from '../util.js';
import { dieSvg, DICE_SIDES } from './dice-icons.js';
import { createLog, MODE_TEXT, dieName } from './messages.js';
import { createFloating } from './floating.js';

const isRoll = (m) => m.kind === 'roll';

export function createDicePanel(app) {
  const el = h('section.panel.dice-panel', { 'aria-label': 'Dados' });
  const log = createLog(app, { filter: isRoll, emptyText: 'Aún no hay tiradas. Toca un d20 y pulsa Tirar.' });
  let unread = 0;
  let priv = false;

  // Bandeja: los dados que vas a tirar. Tras tirar se queda armada para repetir;
  // tocar un dado empieza una tirada nueva.
  const tray = { dice: new Map(), mod: 0, mode: null, label: '', spent: false };

  const groups = () => DICE_SIDES.filter((d) => tray.dice.get(d)).map((d) => [d, tray.dice.get(d)]);
  const modText = (m, spaced) => (m > 0 ? `${spaced ? ' + ' : '+'}${m}` : m < 0 ? `${spaced ? ' − ' : '-'}${Math.abs(m)}` : '');
  const expr = () => groups().map(([d, n]) => `${n}d${d}`).join('+') + modText(tray.mod, false);
  const prettyExpr = () => groups().map(([d, n]) => `${n}d${d}`).join(' + ') + modText(tray.mod, true);

  function freshIfSpent() {
    if (!tray.spent) return;
    Object.assign(tray, { spent: false, mod: 0, mode: null, label: '' });
    tray.dice.clear();
  }
  function addDie(sides) {
    freshIfSpent();
    tray.dice.set(sides, Math.min(99, (tray.dice.get(sides) || 0) + 1));
    renderDice();
  }
  function removeDie(sides, all = false) {
    tray.spent = false;
    const n = all ? 0 : (tray.dice.get(sides) || 0) - 1;
    if (n > 0) tray.dice.set(sides, n); else tray.dice.delete(sides);
    renderDice();
  }
  function rollTray() {
    if (!groups().length) { toast('Toca primero los dados que quieres tirar', 'info'); return; }
    let text = expr();
    if (tray.mode) text += tray.mode === 'adv' ? ' ventaja' : ' desventaja';
    if (tray.label.trim()) text += ` # ${tray.label.trim()}`;
    app.send('dice:roll', { expr: text, private: priv });
    tray.spent = true;
    renderDice();
  }

  const diceBar = h('div.dice-tray');
  const renderDice = () => {
    const pool = groups();
    const picker = h('div.dice-picker', { role: 'group', 'aria-label': 'Dados' }, DICE_SIDES.map((d) => {
      const n = tray.spent ? 0 : tray.dice.get(d) || 0;
      return h(`button.die-btn${n ? '.in-pool' : ''}${d === 20 ? '.d20' : ''}`, {
        type: 'button', title: `Añadir un ${dieName(d)} (clic derecho para quitar uno)`, 'aria-label': `Añadir un ${dieName(d)}${n ? `, llevas ${n}` : ''}`,
        onclick: () => addDie(d),
        oncontextmenu: (e) => { e.preventDefault(); if (!tray.spent && n) removeDie(d); },
      }, dieSvg(d, null, { size: 30 }), h('span.die-label', dieName(d)), n ? h('span.die-count', String(n)) : null);
    }));

    const modStep = h('div.mod-step', { role: 'group', 'aria-label': 'Modificador' },
      h('span.mod-label', 'Mod.'),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Restar 1 al modificador', onclick: () => { tray.spent = false; tray.mod = Math.max(-99, tray.mod - 1); renderDice(); } }, icon('minus', 14)),
      h('span.mod-value', { 'aria-live': 'polite' }, tray.mod > 0 ? `+${tray.mod}` : tray.mod < 0 ? `−${Math.abs(tray.mod)}` : '0'),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Sumar 1 al modificador', onclick: () => { tray.spent = false; tray.mod = Math.min(99, tray.mod + 1); renderDice(); } }, icon('plus', 14)));

    const poolRow = h(`div.dice-pool${tray.spent ? '.spent' : ''}`,
      pool.length
        ? pool.map(([d, n]) => h('span.pool-chip', dieSvg(d, null, { size: 18 }), h('span', `${n}${dieName(d)}`),
          h('button.chip-x', { type: 'button', title: `Quitar los ${dieName(d)}`, 'aria-label': `Quitar los ${dieName(d)}`, onclick: () => removeDie(d, true) }, icon('x', 12))))
        : h('span.pool-hint', 'Toca los dados que quieras tirar'),
      modStep);

    const modeSeg = h('div.seg.full.adv-seg', { role: 'radiogroup', 'aria-label': 'Tipo de tirada' },
      [[null, 'Normal', 'dices'], ['adv', 'Ventaja', 'chevrons-up'], ['dis', 'Desventaja', 'chevrons-down']].map(([v, l, ic]) => h(`button${tray.mode === v ? '.on' : ''}`, {
        type: 'button', role: 'radio', 'aria-checked': String(tray.mode === v),
        title: v === 'adv' ? 'Se tira dos veces y cuenta la más alta' : v === 'dis' ? 'Se tira dos veces y cuenta la más baja' : 'Una sola tirada',
        onclick: () => { tray.spent = false; tray.mode = v; renderDice(); },
      }, icon(ic, 14), l)));

    const label = h('input.input.roll-label-input', { value: tray.label, placeholder: 'Motivo (opcional): ataque, sigilo…', 'aria-label': 'Motivo de la tirada', maxlength: 80,
      oninput: (e) => { tray.label = e.target.value; },
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); rollTray(); } } });
    const privBox = h(`label.check${app.isDM ? '.secret' : ''}`, { title: app.isDM ? 'Solo tú verás el resultado' : 'Solo tú y el DM veréis el resultado' },
      h('input', { type: 'checkbox', checked: priv, onchange: (e) => { priv = e.target.checked; } }), h('span', app.isDM ? 'Oculta' : 'Solo al DM'));

    const what = pool.length ? `${prettyExpr()}${tray.mode ? ` ${MODE_TEXT[tray.mode]}` : ''}` : '';
    const rollBtn = h('button.btn.primary.roll-btn', { type: 'button', disabled: !pool.length, onclick: rollTray, title: what ? `Tirar ${what}` : 'Elige dados para tirar' },
      icon(tray.spent ? 'rotate-ccw' : 'dices', 17), h('span', pool.length ? `${tray.spent ? 'Repetir' : 'Tirar'} ${what}` : 'Tirar'));

    fill(diceBar, picker, poolRow, modeSeg, h('div.tray-row', label, privBox), rollBtn,
      tray.spent ? h('p.tray-note', 'Toca un dado para empezar otra tirada.') : null);
  };

  // ---------- Ventana flotante ----------
  // Los dados pueden salir del panel a una ventana que cada jugador coloca donde quiera.
  const header = h('div.panel-head', h('h2', 'Dados'));
  el.append(header, log.list, diceBar);
  const float = createFloating({
    app, panelId: 'dice', el, header, nodes: [log.list, diceBar],
    key: 'hoguera:dados-ventana', title: 'Dados', noun: 'los dados', headIcon: 'd20',
    awayArt: dieSvg(20, null, { size: 64 }), awayText: 'Los dados están en una ventana que puedes mover por la pantalla.',
    compactTitles: ['Ocultar el historial (solo la última tirada)', 'Ver todo el historial'],
    onModeChange: (mode) => { if (mode !== 'min' && mode !== 'docked') clearUnread(); log.toBottom(); },
  });

  const rollsVisible = () => float.visible();
  function clearUnread() {
    if (!unread) return;
    unread = 0;
    float.setBadge(0);
    setTimeout(() => app.emit('tabs'), 0);
  }

  app.on('init', () => {
    if (app.isDM && !header.querySelector('.clear')) {
      header.append(h('button.icon-btn.clear', { title: 'Borrar las tiradas', 'aria-label': 'Borrar las tiradas', onclick: async () => { if (await confirmBox('¿Borrar todas las tiradas para todos? Los mensajes del chat se quedan.', { danger: true, okLabel: 'Borrar tiradas' })) app.send('chat:clear', { scope: 'rolls' }); } }, icon('trash-2', 16)));
    }
    renderDice();
    log.renderAll();
    const last = app.s.chat.filter(isRoll).at(-1);
    float.setChip(last ? String(last.roll.total) : '');
    float.restore();
  });
  app.on('chat', (m) => {
    if (!log.add(m)) return;
    float.setChip(String(m.roll.total), `Última tirada: ${m.from}, ${m.roll.total}`);
    if (rollsVisible()) return;
    unread++;
    float.setBadge(unread);
    app.emit('tabs');
    // Con los dados a la vista no hace falta; si no, la tirada se anuncia un momento para que nadie se la pierda.
    const r = m.roll;
    const extra = [r.mode ? MODE_TEXT[r.mode] : '', r.label].filter(Boolean).join(', ');
    toast(`${m.from}: ${r.total} en ${r.notation}${extra ? ` (${extra})` : ''}${r.crit === 'max' ? '. ¡20 natural!' : r.crit === 'min' ? '. 1 natural' : ''}`, r.crit === 'min' ? 'error' : 'info', 4500);
  });
  app.on('chat:cleared', () => { log.renderAll(); const last = app.s.chat.filter(isRoll).at(-1); float.setChip(last ? String(last.roll.total) : ''); });

  return {
    id: 'dice', label: 'Dados', icon: 'd20', el,
    badge: () => (unread ? String(Math.min(unread, 99)) : null),
    onShow: () => { if (!float.isFloating()) { clearUnread(); log.toBottom(); } },
  };
}
