// Chat y dados. Las tiradas se hacen en el servidor.
import { h, icon, md, confirmBox, fill, toast } from '../util.js';
import { initials } from './call.js';
import { dieSvg, DICE_SIDES } from './dice-icons.js';

const MODE_TEXT = { adv: 'con ventaja', dis: 'con desventaja' };
const dieName = (sides) => (sides === 100 ? 'd100' : `d${sides}`);

// Una cara de dado con su forma y el número que salió.
function face(sides, r) {
  const cls = `span.face${r.kept === false ? '.dropped' : ''}${r.v === sides ? '.max' : r.v === 1 ? '.min' : ''}`;
  return h(cls, { role: 'img', 'aria-label': `${dieName(sides)}: ${r.v}${r.kept === false ? ' (descartado)' : ''}`, title: `${dieName(sides)}: ${r.v}` }, dieSvg(sides, String(r.v), { size: 30 }));
}

function termsView(terms) {
  return terms.map((t, i) => {
    const sign = t.sign < 0 ? '−' : i > 0 ? '+' : '';
    if (t.type === 'num') return h('span.term', `${sign}${t.value}`);
    return h('span.term', sign ? h('span.sign', sign) : null, h('span.dice-faces', t.rolls.map((x) => face(t.sides, x))));
  });
}

export function createChatPanel(app) {
  const el = h('section.panel.chat-panel', { 'aria-label': 'Chat y dados' });
  const list = h('div.chat-list', { role: 'log', 'aria-live': 'polite' });
  const input = h('textarea.input.chat-input', { rows: 1, placeholder: 'Escribe, o tira con /r 2d6+3', 'aria-label': 'Mensaje' });
  let unread = 0;
  let priv = false;

  const send = () => {
    const text = input.value.trim();
    if (!text) return;
    app.send('chat:send', { text, private: priv });
    input.value = '';
    input.style.height = '';
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  });
  input.addEventListener('input', () => { input.style.height = ''; input.style.height = Math.min(140, input.scrollHeight) + 'px'; });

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

  // Fila con avatar a la izquierda; los mensajes seguidos de la misma persona se agrupan.
  const renderMsg = (m, prev) => {
    const body = renderBody(m);
    const grouped = prev && prev.from === m.from && prev.role === m.role && m.ts - prev.ts < 3 * 60 * 1000 && m.kind !== 'narration' && prev.kind !== 'narration';
    if (m.kind === 'narration') return body;
    body.classList.toggle('grouped', !!grouped);
    return h(`div.msg-row${grouped ? '.grouped' : ''}`,
      grouped ? h('span.msg-gutter') : h(`span.avatar.small${m.role === 'dm' ? '.dm' : ''}`, { style: { '--c': m.color }, 'aria-hidden': 'true' }, initials(m.from)),
      body);
  };

  const renderBody = (m) => {
    const time = new Date(m.ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    const who = h('span.who', { style: { color: m.color } }, m.from, m.role === 'dm' ? h('span.role', ' · DM') : null);
    const privTag = m.private ? h('span.secret-badge', icon('eye-off', 12), m.role === 'dm' ? 'Oculta' : 'Al DM') : null;
    if (m.kind === 'roll') {
      const r = m.roll;
      const head = h('div.roll-notation', r.notation, r.mode ? h('span.roll-mode', ` ${MODE_TEXT[r.mode]}`) : null, r.label ? h('span.roll-label', `, ${r.label}`) : null);
      const critNote = r.crit === 'max' ? h('div.crit-note', '¡20 natural!') : r.crit === 'min' ? h('div.crit-note', '1 natural') : null;
      let detail;
      if (r.rolls?.length === 2) {
        // Ventaja / desventaja: las dos tiradas, la que cuenta resaltada.
        detail = h('div.roll-pair', r.rolls.map((x, i) => {
          const kept = i === r.chosen;
          return h(`div.roll-line${kept ? '.chosen' : '.discarded'}`,
            h('span.line-tag', kept ? (r.mode === 'adv' ? 'Más alta' : 'Más baja') : 'Descartada'),
            h('div.roll-terms', termsView(x.terms)),
            h('span.line-total', { 'aria-label': `Total ${x.total}` }, String(x.total)));
        }));
      } else {
        detail = h('div.roll-terms', termsView(r.terms));
      }
      return h(`div.msg.roll${r.crit === 'max' ? '.crit' : r.crit === 'min' ? '.fumble' : ''}${r.mode ? `.${r.mode}` : ''}${m.private ? '.private' : ''}`,
        h('div.msg-meta', who, h('span.time', time), privTag),
        h('div.roll-body',
          h('div.roll-total', String(r.total)),
          h('div.roll-detail', head, detail, critNote)));
    }
    if (m.kind === 'narration') {
      return h(`div.msg.narration${m.private ? '.private' : ''}`,
        h('div.msg-meta', h('span.who', icon('scroll-text', 14), m.title || 'Narración'), h('span.time', time), privTag),
        h('div.prose.read-aloud', { html: md(m.text) }));
    }
    return h(`div.msg${m.private ? '.private' : ''}`, h('div.msg-meta', who, h('span.time', time), privTag), h('div.msg-text', m.text));
  };

  const atBottom = () => list.scrollHeight - list.scrollTop - list.clientHeight < 60;
  const renderAll = () => {
    fill(list, ...(app.s.chat.length ? app.s.chat.map((m, i) => renderMsg(m, app.s.chat[i - 1])) : [h('p.empty', 'Aún no hay mensajes. Prueba a tirar un d20.')]));
    list.scrollTop = list.scrollHeight;
  };

  const header = h('div.panel-head', h('h2', 'Chat y dados'));
  el.append(header, list, diceBar, h('div.chat-compose', input, h('button.icon-btn.send', { title: 'Enviar', 'aria-label': 'Enviar', onclick: send }, icon('send'))));

  app.on('init', () => {
    if (app.isDM && !header.querySelector('.clear')) {
      header.append(h('button.icon-btn.clear', { title: 'Vaciar el chat', 'aria-label': 'Vaciar el chat', onclick: async () => { if (await confirmBox('¿Vaciar el chat para todos? Las tiradas y mensajes se borran.', { danger: true, okLabel: 'Vaciar' })) app.send('chat:clear'); } }, icon('trash-2', 16)));
    }
    renderDice();
    renderAll();
  });
  app.on('chat', (m) => {
    const stick = atBottom();
    list.querySelector('.empty')?.remove();
    list.append(renderMsg(m, app.s.chat[app.s.chat.length - 2]));
    if (stick || m.from === app.me.name) list.scrollTop = list.scrollHeight;
    if (!app.isPanelOpen('chat')) { unread++; app.emit('tabs'); }
  });
  app.on('chat:cleared', renderAll);

  return {
    id: 'chat', label: 'Chat y dados', icon: 'message-square', el,
    badge: () => (unread ? String(Math.min(unread, 99)) : null),
    onShow: () => { if (unread) { unread = 0; setTimeout(() => app.emit('tabs'), 0); } list.scrollTop = list.scrollHeight; },
  };
}
