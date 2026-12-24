// Dados: la bandeja para tirar y el registro de tiradas de la mesa. Las tiradas se hacen en el servidor.
import { h, icon, confirmBox, fill, toast } from '../util.js';
import { dieSvg, DICE_SIDES } from './dice-icons.js';
import { createLog, MODE_TEXT, dieName } from './messages.js';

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
  // Se mueven los mismos nodos (registro y bandeja), así no se pierde nada al separarla o devolverla.
  const KEY = 'hoguera:dados-ventana';
  const prefs = (() => { try { return { floating: false, x: null, y: null, w: 380, h: 560, mode: 'full', ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { floating: false, x: null, y: null, w: 380, h: 560, mode: 'full' }; } })();
  const savePrefs = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* sin almacenamiento */ } };
  let floating = false;
  let lastFullMode = prefs.mode === 'min' ? 'full' : prefs.mode;

  const lastChip = h('span.float-last');
  const winBadge = h('span.float-badge', { hidden: true });
  const histBtn = h('button.icon-btn', { type: 'button', onclick: () => setMode(prefs.mode === 'full' ? 'compact' : 'full') });
  const minBtn = h('button.icon-btn', { type: 'button', title: 'Minimizar', 'aria-label': 'Minimizar los dados', onclick: () => setMode('min') }, icon('minus', 16));
  const dockBtn = h('button.icon-btn', { type: 'button', title: 'Devolver al panel lateral', 'aria-label': 'Devolver los dados al panel lateral', onclick: () => dock(true) }, icon('panel-right-open', 16));
  const winHead = h('div.float-head', { title: 'Arrastra para mover (o usa las flechas)', tabindex: '0', role: 'group', 'aria-label': 'Barra de la ventana de dados: flechas para moverla' },
    h('span.float-grip', icon('grip-horizontal', 14)), icon('d20', 17), h('strong', 'Dados'), winBadge, lastChip, h('span.spacer'), histBtn, minBtn, dockBtn);
  const winBody = h('div.float-body');
  // data-own-keys: las teclas pulsadas aquí no activan los atajos del tablero.
  const win = h('section.float-win', { id: 'dice-float', 'aria-label': 'Dados', 'data-own-keys': '', hidden: true }, winHead, winBody);
  document.body.append(win);

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function place(x, y) {
    const r = win.getBoundingClientRect();
    prefs.x = Math.round(clamp(x, 120 - r.width, innerWidth - 120));
    prefs.y = Math.round(clamp(y, 0, innerHeight - 44));
    win.style.left = `${prefs.x}px`;
    win.style.top = `${prefs.y}px`;
  }
  function applySize() {
    win.classList.toggle('compact', prefs.mode === 'compact');
    win.classList.toggle('min', prefs.mode === 'min');
    if (prefs.mode === 'full') { win.style.width = `${prefs.w}px`; win.style.height = `${prefs.h}px`; }
    else if (prefs.mode === 'compact') { win.style.width = `${prefs.w}px`; win.style.height = ''; }
    else { win.style.width = ''; win.style.height = ''; }
    histBtn.title = prefs.mode === 'full' ? 'Ocultar el historial (solo la última tirada)' : 'Ver todo el historial';
    histBtn.setAttribute('aria-label', histBtn.title);
    fill(histBtn, icon(prefs.mode === 'full' ? 'list-collapse' : 'history', 16));
  }
  function setMode(mode) {
    if (mode !== 'min') lastFullMode = mode;
    prefs.mode = mode;
    applySize();
    if (mode !== 'min') { clearUnread(); log.toBottom(); }
    place(prefs.x ?? 0, prefs.y ?? 0);
    savePrefs();
  }

  function undock() {
    if (floating) return;
    floating = true;
    prefs.floating = true;
    winBody.append(log.list, diceBar);
    fill(el, header, away);
    win.hidden = false;
    applySize();
    const r = win.getBoundingClientRect();
    place(prefs.x ?? 72, prefs.y ?? innerHeight - r.height - 24);
    if (prefs.mode !== 'min') clearUnread();
    log.toBottom();
    savePrefs();
    renderHeader();
  }
  function dock(open) {
    if (!floating) return;
    floating = false;
    prefs.floating = false;
    win.hidden = true;
    fill(el, header, log.list, diceBar);
    savePrefs();
    renderHeader();
    if (open) app.openPanel('dice');
    log.toBottom();
  }

  // Arrastrar desde la barra de título. Un clic sin arrastrar en la ventana minimizada la despliega.
  winHead.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    const r = win.getBoundingClientRect();
    const ox = e.clientX - r.left;
    const oy = e.clientY - r.top;
    let moved = false;
    winHead.setPointerCapture(e.pointerId);
    win.classList.add('dragging');
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
      moved = true;
      place(ev.clientX - ox, ev.clientY - oy);
    };
    const up = () => {
      winHead.removeEventListener('pointermove', move);
      win.classList.remove('dragging');
      if (!moved && prefs.mode === 'min') setMode(lastFullMode);
      savePrefs();
    };
    winHead.addEventListener('pointermove', move);
    winHead.addEventListener('pointerup', up, { once: true });
    winHead.addEventListener('pointercancel', up, { once: true });
  });
  // También se mueve con el teclado: flechas (Mayús para ir más rápido); Intro despliega la minimizada.
  winHead.addEventListener('keydown', (e) => {
    if (e.target !== winHead) return;
    const step = e.shiftKey ? 80 : 20;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (d) { e.preventDefault(); place((prefs.x ?? 0) + d[0], (prefs.y ?? 0) + d[1]); savePrefs(); }
    else if ((e.key === 'Enter' || e.key === ' ') && prefs.mode === 'min') { e.preventDefault(); setMode(lastFullMode); }
  });
  // El tamaño elegido con la esquina se recuerda (solo en modo completo).
  let sizeTimer = null;
  new ResizeObserver(() => {
    if (!floating || prefs.mode !== 'full' || win.classList.contains('dragging')) return;
    clearTimeout(sizeTimer);
    sizeTimer = setTimeout(() => { prefs.w = Math.round(win.offsetWidth); prefs.h = Math.round(win.offsetHeight); savePrefs(); }, 200);
  }).observe(win);
  window.addEventListener('resize', () => { if (floating) place(prefs.x ?? 0, prefs.y ?? 0); });

  // Lo que queda en el panel lateral mientras los dados están fuera.
  const away = h('div.dice-away',
    dieSvg(20, null, { size: 64 }),
    h('p', 'Los dados están en una ventana que puedes mover por la pantalla.'),
    h('div.dice-away-actions',
      h('button.btn', { type: 'button', onclick: () => { if (prefs.mode === 'min') setMode(lastFullMode); win.classList.remove('flash'); void win.offsetWidth; win.classList.add('flash'); } }, icon('scan-eye', 15), 'Mostrar la ventana'),
      h('button.btn.ghost', { type: 'button', onclick: () => dock(true) }, icon('panel-right-open', 15), 'Devolver aquí')));

  const undockBtn = h('button.icon-btn.undock', { type: 'button', title: 'Sacar los dados a una ventana que puedes mover', 'aria-label': 'Sacar los dados a una ventana', onclick: undock }, icon('picture-in-picture-2', 16));
  const header = h('div.panel-head', h('h2', 'Dados'));
  function renderHeader() { undockBtn.hidden = floating; }
  header.append(undockBtn);
  el.append(header, log.list, diceBar);

  const rollsVisible = () => (floating ? prefs.mode !== 'min' : app.isPanelOpen('dice'));
  function clearUnread() {
    if (!unread) return;
    unread = 0;
    winBadge.hidden = true;
    setTimeout(() => app.emit('tabs'), 0);
  }

  let started = false;
  app.on('init', () => {
    if (app.isDM && !header.querySelector('.clear')) {
      header.append(h('button.icon-btn.clear', { title: 'Borrar las tiradas', 'aria-label': 'Borrar las tiradas', onclick: async () => { if (await confirmBox('¿Borrar todas las tiradas para todos? Los mensajes del chat se quedan.', { danger: true, okLabel: 'Borrar tiradas' })) app.send('chat:clear', { scope: 'rolls' }); } }, icon('trash-2', 16)));
    }
    renderDice();
    log.renderAll();
    const last = app.s.chat.filter(isRoll).at(-1);
    lastChip.textContent = last ? String(last.roll.total) : '';
    if (!started) { started = true; if (prefs.floating) undock(); }
  });
  app.on('chat', (m) => {
    if (!log.add(m)) return;
    lastChip.textContent = String(m.roll.total);
    lastChip.title = `Última tirada: ${m.from}, ${m.roll.total}`;
    if (rollsVisible()) return;
    unread++;
    winBadge.hidden = false;
    winBadge.textContent = String(Math.min(unread, 99));
    app.emit('tabs');
    // Con los dados a la vista no hace falta; si no, la tirada se anuncia un momento para que nadie se la pierda.
    const r = m.roll;
    const extra = [r.mode ? MODE_TEXT[r.mode] : '', r.label].filter(Boolean).join(', ');
    toast(`${m.from}: ${r.total} en ${r.notation}${extra ? ` (${extra})` : ''}${r.crit === 'max' ? '. ¡20 natural!' : r.crit === 'min' ? '. 1 natural' : ''}`, r.crit === 'min' ? 'error' : 'info', 4500);
  });
  app.on('chat:cleared', () => { log.renderAll(); const last = app.s.chat.filter(isRoll).at(-1); lastChip.textContent = last ? String(last.roll.total) : ''; });

  return {
    id: 'dice', label: 'Dados', icon: 'd20', el,
    badge: () => (unread ? String(Math.min(unread, 99)) : null),
    onShow: () => { if (!floating) { clearUnread(); log.toBottom(); } },
  };
}
