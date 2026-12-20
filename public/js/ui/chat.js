// Chat y dados. Las tiradas se hacen en el servidor.
import { h, icon, md, confirmBox, fill } from '../util.js';
import { initials } from './call.js';

const DICE = [4, 6, 8, 10, 12, 20, 100];

export function createChatPanel(app) {
  const el = h('section.panel.chat-panel', { 'aria-label': 'Chat y dados' });
  const list = h('div.chat-list', { role: 'log', 'aria-live': 'polite' });
  const input = h('textarea.input.chat-input', { rows: 1, placeholder: 'Escribe, o tira con /r 2d6+3', 'aria-label': 'Mensaje' });
  let unread = 0;
  let mod = 0;
  let adv = null; // 'adv' | 'dis' | null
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

  const roll = (sides) => {
    let expr = `1d${sides}${mod > 0 ? '+' + mod : mod < 0 ? mod : ''}`;
    if (sides === 20 && adv) expr += adv === 'adv' ? ' ventaja' : ' desventaja';
    app.send('dice:roll', { expr, private: priv });
  };

  const diceBar = h('div.dice-bar');
  const renderDice = () => {
    fill(diceBar, 
      h('div.dice-row', DICE.map((d) => h(`button.die${d === 20 ? '.d20' : ''}`, { onclick: () => roll(d), title: `Tirar 1d${d}` }, `d${d}`))),
      h('div.dice-row',
        h('label.mod', h('span', 'Mod.'), h('input.input', { type: 'number', value: mod, step: 1, onchange: (e) => { mod = Math.round(Number(e.target.value) || 0); } })),
        h('div.seg', h(`button${adv === 'adv' ? '.on' : ''}`, { onclick: () => { adv = adv === 'adv' ? null : 'adv'; renderDice(); } }, 'Ventaja'), h(`button${adv === 'dis' ? '.on' : ''}`, { onclick: () => { adv = adv === 'dis' ? null : 'dis'; renderDice(); } }, 'Desventaja')),
        h(`label.check${app.isDM ? '.secret' : ''}`, h('input', { type: 'checkbox', checked: priv, onchange: (e) => { priv = e.target.checked; } }), h('span', app.isDM ? 'Oculta' : 'Solo al DM')),
      ),
    );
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
      const parts = r.terms.map((t, i) => {
        const sign = t.sign < 0 ? '−' : i > 0 ? '+' : '';
        if (t.type === 'num') return h('span.term', `${sign}${t.value}`);
        return h('span.term', sign, h('span.dice-faces', t.rolls.map((x) => h(`span.face${x.kept ? '' : '.dropped'}${x.v === t.sides ? '.max' : x.v === 1 ? '.min' : ''}`, String(x.v)))));
      });
      return h(`div.msg.roll${r.crit === 'max' ? '.crit' : r.crit === 'min' ? '.fumble' : ''}${m.private ? '.private' : ''}`,
        h('div.msg-meta', who, h('span.time', time), privTag),
        h('div.roll-body',
          h('div.roll-total', String(r.total)),
          h('div.roll-detail', h('div.roll-notation', r.notation, r.label ? h('span.roll-label', ` · ${r.label}`) : null), h('div.roll-terms', parts),
            r.crit === 'max' ? h('div.crit-note', '¡20 natural!') : r.crit === 'min' ? h('div.crit-note', '1 natural') : null)));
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
