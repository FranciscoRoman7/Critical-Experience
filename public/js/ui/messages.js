// Cómo se ve cada mensaje del registro: texto, narración o tirada de dados.
// Lo usan el panel de Chat y el de Dados.
import { h, icon, md, fill } from '../util.js';
import { initials } from './call.js';
import { dieSvg } from './dice-icons.js';

export const MODE_TEXT = { adv: 'con ventaja', dis: 'con desventaja' };
export const dieName = (sides) => (sides === 100 ? 'd100' : `d${sides}`);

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

// Fila con avatar a la izquierda; los mensajes seguidos de la misma persona se agrupan.
export function messageRow(m, prev) {
  const body = renderBody(m);
  const grouped = prev && prev.from === m.from && prev.role === m.role && m.ts - prev.ts < 3 * 60 * 1000 && m.kind !== 'narration' && prev.kind !== 'narration';
  if (m.kind === 'narration') return body;
  body.classList.toggle('grouped', !!grouped);
  return h(`div.msg-row${grouped ? '.grouped' : ''}`,
    grouped ? h('span.msg-gutter') : h(`span.avatar.small${m.role === 'dm' ? '.dm' : ''}`, { style: { '--c': m.color }, 'aria-hidden': 'true' }, initials(m.from)),
    body);
}

function renderBody(m) {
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
}

// Registro con desplazamiento: pinta los mensajes que pasan el filtro y agrupa los seguidos.
export function createLog(app, { filter, emptyText }) {
  const list = h('div.chat-list', { role: 'log', 'aria-live': 'polite' });
  const items = () => app.s.chat.filter(filter);
  const atBottom = () => list.scrollHeight - list.scrollTop - list.clientHeight < 60;
  const renderAll = () => {
    const all = items();
    fill(list, ...(all.length ? all.map((m, i) => messageRow(m, all[i - 1])) : [h('p.empty', emptyText)]));
    list.scrollTop = list.scrollHeight;
  };
  // Devuelve true si el mensaje es de este registro.
  const add = (m) => {
    if (!filter(m)) return false;
    const all = items();
    const stick = atBottom();
    list.querySelector('.empty')?.remove();
    list.append(messageRow(m, all[all.length - 2]));
    if (stick || m.from === app.me.name) list.scrollTop = list.scrollHeight;
    return true;
  };
  return { list, renderAll, add, toBottom: () => { list.scrollTop = list.scrollHeight; } };
}
