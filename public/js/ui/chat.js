// Chat de la mesa: mensajes y narraciones del DM. Las tiradas van al panel de Dados.
import { h, icon, confirmBox } from '../util.js';
import { createLog } from './messages.js';

const isMessage = (m) => m.kind !== 'roll';

export function createChatPanel(app) {
  const el = h('section.panel.chat-panel', { 'aria-label': 'Chat' });
  const log = createLog(app, { filter: isMessage, emptyText: 'Aún no hay mensajes. Saluda a la mesa.' });
  const input = h('textarea.input.chat-input', { rows: 1, placeholder: 'Escribe a la mesa…', 'aria-label': 'Mensaje', title: 'También puedes tirar desde aquí: /r 1d20+3' });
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

  // Mensaje privado: el DM escribe solo para sí (oculto); un jugador, solo para el DM.
  const privBtn = h('button.icon-btn.priv-toggle', { type: 'button', 'aria-pressed': 'false' });
  const renderPriv = () => {
    const label = app.isDM ? (priv ? 'Mensaje oculto: solo lo ves tú' : 'Ocultar el mensaje') : (priv ? 'Solo lo verá el DM' : 'Enviar solo al DM');
    privBtn.title = label;
    privBtn.setAttribute('aria-label', label);
    privBtn.setAttribute('aria-pressed', String(priv));
    privBtn.classList.toggle('on', priv);
    privBtn.replaceChildren(icon(priv ? 'eye-off' : 'eye', 18));
    input.placeholder = priv ? (app.isDM ? 'Mensaje oculto para ti' : 'Mensaje solo para el DM') : 'Escribe a la mesa…';
  };
  privBtn.addEventListener('click', () => { priv = !priv; renderPriv(); input.focus(); });

  const header = h('div.panel-head', h('h2', 'Chat'));
  el.append(header, log.list, h('div.chat-compose', privBtn, input, h('button.icon-btn.send', { title: 'Enviar', 'aria-label': 'Enviar', onclick: send }, icon('send'))));

  app.on('init', () => {
    if (app.isDM && !header.querySelector('.clear')) {
      header.append(h('button.icon-btn.clear', { title: 'Vaciar el chat', 'aria-label': 'Vaciar el chat', onclick: async () => { if (await confirmBox('¿Vaciar el chat para todos? Los mensajes se borran; las tiradas se quedan en Dados.', { danger: true, okLabel: 'Vaciar' })) app.send('chat:clear', { scope: 'messages' }); } }, icon('trash-2', 16)));
    }
    renderPriv();
    log.renderAll();
  });
  app.on('chat', (m) => {
    if (!log.add(m)) return;
    if (!app.isPanelOpen('chat')) { unread++; app.emit('tabs'); }
  });
  app.on('chat:cleared', () => log.renderAll());

  return {
    id: 'chat', label: 'Chat', icon: 'message-square', el,
    badge: () => (unread ? String(Math.min(unread, 99)) : null),
    onShow: () => { if (unread) { unread = 0; setTimeout(() => app.emit('tabs'), 0); } log.toBottom(); },
  };
}
