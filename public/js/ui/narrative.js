// Narrativa privada del DM: partidas → actos → esquema de eventos y descripciones para leer.
// Nunca se envía a los jugadores: el servidor solo la manda a quien entra como DM.
import { h, icon, md, uid, debounce, promptBox, confirmBox, toast, fill } from '../util.js';

export function createNarrativePanel(app) {
  const el = h('section.panel.narrative', { 'aria-label': 'Narrativa del DM' });
  let sessionId = localStorage.getItem(`hoguera:${app.cid}:session`) || null;
  let tab = 'acts';
  let editing = false;
  const collapsed = new Set(JSON.parse(localStorage.getItem(`hoguera:${app.cid}:collapsed`) || '[]'));

  const N = () => app.s.narrative;
  const save = debounce(() => app.send('narrative:set', { narrative: N() }), 700);
  const session = () => N().sessions.find((s) => s.id === sessionId) || N().sessions[0] || null;

  const persistCollapsed = () => localStorage.setItem(`hoguera:${app.cid}:collapsed`, JSON.stringify([...collapsed]));

  // ---------- Partidas ----------
  async function newSession() {
    const title = await promptBox('Nueva partida', { placeholder: `Partida ${N().sessions.length + 1}`, okLabel: 'Crear' });
    if (title == null) return;
    const act = (n) => ({ id: uid(), title: `Acto ${n}`, outline: '', blocks: [] });
    const s = { id: uid(), title: title.trim() || `Partida ${N().sessions.length + 1}`, acts: [act('I'), act('II'), act('III')], dmGuide: '', createdAt: Date.now() };
    N().sessions.push(s);
    sessionId = s.id;
    localStorage.setItem(`hoguera:${app.cid}:session`, s.id);
    editing = true;
    save.flush();
    render();
  }

  async function renameSession(s) {
    const t = await promptBox('Nombre de la partida', { value: s.title, okLabel: 'Guardar' });
    if (!t?.trim()) return;
    s.title = t.trim();
    save.flush();
    render();
  }

  async function deleteSession(s) {
    if (!(await confirmBox(`¿Eliminar «${s.title}» con todos sus actos y descripciones?`, { danger: true, okLabel: 'Eliminar' }))) return;
    N().sessions = N().sessions.filter((x) => x !== s);
    sessionId = N().sessions[0]?.id || null;
    save.flush();
    render();
  }

  // ---------- Campos editables ----------
  const field = (obj, key, { multiline = false, placeholder = '', rows = 3, cls = '' } = {}) => {
    const input = multiline
      ? h(`textarea.input${cls}`, { rows, placeholder, value: obj[key] || '' })
      : h(`input.input${cls}`, { placeholder, value: obj[key] || '' });
    input.addEventListener('input', () => { obj[key] = input.value; save(); });
    if (multiline) {
      const grow = () => { input.style.height = ''; input.style.height = Math.max(input.scrollHeight, rows * 22) + 'px'; };
      input.addEventListener('input', grow);
      requestAnimationFrame(grow);
    }
    return input;
  };

  // ---------- Descripción (bloque para leer en voz alta) ----------
  function blockView(act, b, i) {
    const scene = b.sceneId ? app.sceneById(b.sceneId) : null;
    const handout = b.handoutId ? app.s.handouts.find((x) => x.id === b.handoutId) : null;
    if (editing) {
      const sceneSel = h('select.input', { 'aria-label': 'Escena vinculada', value: b.sceneId || '', onchange: (e) => { b.sceneId = e.target.value || null; save(); } },
        h('option', { value: '' }, 'Sin escena'), app.s.scenes.map((s) => h('option', { value: s.id }, s.name)));
      const handoutSel = h('select.input', { 'aria-label': 'Documento vinculado', value: b.handoutId || '', onchange: (e) => { b.handoutId = e.target.value || null; save(); } },
        h('option', { value: '' }, 'Sin documento'), app.s.handouts.map((x) => h('option', { value: x.id }, x.title)));
      const move = (d) => { const j = i + d; if (j < 0 || j >= act.blocks.length) return; [act.blocks[i], act.blocks[j]] = [act.blocks[j], act.blocks[i]]; save(); render(); };
      return h('div.block.editing',
        h('div.block-tools',
          h('button.icon-btn', { title: 'Subir', 'aria-label': 'Subir', onclick: () => move(-1) }, icon('arrow-up', 15)),
          h('button.icon-btn', { title: 'Bajar', 'aria-label': 'Bajar', onclick: () => move(1) }, icon('arrow-down', 15)),
          h('button.icon-btn.danger', { title: 'Eliminar descripción', 'aria-label': 'Eliminar descripción', onclick: async () => { if (await confirmBox('¿Eliminar esta descripción?', { danger: true, okLabel: 'Eliminar' })) { act.blocks.splice(i, 1); save(); render(); } } }, icon('trash-2', 15))),
        h('label.field', h('span', 'Título'), field(b, 'title', { placeholder: 'Llegada al salón de banquetes' })),
        h('label.field', h('span', 'Cuándo leerla'), field(b, 'when', { placeholder: 'Cuando crucen la puerta del salón' })),
        h('label.field', h('span', 'Texto para leer en voz alta'), field(b, 'text', { multiline: true, rows: 5, cls: '.serif', placeholder: 'Entras en una sala alargada…' })),
        h('div.insp-grid', h('label.field', h('span', 'Escena'), sceneSel), h('label.field', h('span', 'Documento'), handoutSel)));
    }
    return h(`div.block${b.done ? '.done' : ''}`,
      h('div.block-head',
        h('label.check.done-check', { title: 'Marcar como leída' }, h('input', { type: 'checkbox', checked: b.done, onchange: (e) => { b.done = e.target.checked; save(); render(); } }), h('span.sr', 'Leída')),
        h('strong', b.title || 'Sin título')),
      b.when ? h('p.when', icon('pointer', 13), b.when) : null,
      b.text ? h('div.prose.read-aloud', { html: md(b.text) }) : h('p.muted.small', 'Sin texto todavía.'),
      h('div.block-actions',
        b.text ? h('button.btn.small.primary', {
          title: 'Aparece en la pantalla de los jugadores y queda en el chat',
          onclick: () => { app.send('narrate', { title: b.title, text: b.text, to: 'all' }); b.done = true; save(); render(); toast('Descripción enviada a los jugadores', 'info', 1800); },
        }, icon('megaphone', 14), 'Enseñar a los jugadores') : null,
        scene ? h('button.btn.small', { onclick: () => app.viewScene(scene.id), title: 'Abrir la escena para ti' }, icon('map', 14), scene.name) : null,
        scene && scene.id !== app.s.activeSceneId ? h('button.btn.small', { onclick: () => app.send('scene:activate', { id: scene.id }), title: 'Llevar a los jugadores a esta escena' }, icon('send', 14), 'Llevar a jugadores') : null,
        handout ? h('button.btn.small', { onclick: () => app.send('handout:show', { id: handout.id, to: 'all' }) }, icon('monitor-play', 14), handout.title) : null));
  }

  // ---------- Acto ----------
  function actView(s, act, ai) {
    const isCollapsed = collapsed.has(act.id);
    const done = act.blocks.filter((b) => b.done).length;
    const head = h('div.act-head',
      h('button.icon-btn', { 'aria-expanded': String(!isCollapsed), title: isCollapsed ? 'Desplegar' : 'Plegar', onclick: () => { isCollapsed ? collapsed.delete(act.id) : collapsed.add(act.id); persistCollapsed(); render(); } }, icon(isCollapsed ? 'chevron-right' : 'chevrons-down', 16)),
      editing ? field(act, 'title', { cls: '.act-title-input' }) : h('h3', act.title),
      act.blocks.length ? h('span.progress', `${done}/${act.blocks.length} leídas`) : null,
      editing ? h('button.icon-btn.danger', { title: 'Eliminar acto', 'aria-label': 'Eliminar acto', onclick: async () => { if (await confirmBox(`¿Eliminar «${act.title}» y sus descripciones?`, { danger: true, okLabel: 'Eliminar' })) { s.acts.splice(ai, 1); save(); render(); } } }, icon('trash-2', 15)) : null);
    if (isCollapsed) return h('div.act.collapsed', head);
    return h('div.act', head,
      h('div.outline',
        h('h4', 'Esquema de eventos'),
        editing
          ? field(act, 'outline', { multiline: true, rows: 4, placeholder: '- Llegan a la mansión\n- El mayordomo los registra\n- Empieza la cena' })
          : (act.outline ? h('div.prose', { html: md(act.outline) }) : h('p.muted.small', 'Sin esquema. Pulsa «Editar» para escribirlo.'))),
      h('h4', 'Descripciones'),
      act.blocks.map((b, i) => blockView(act, b, i)),
      h('button.btn.small.ghost.add-block', { onclick: () => { act.blocks.push({ id: uid(), title: '', when: '', text: '', sceneId: null, handoutId: null, done: false }); editing = true; save(); render(); } }, icon('plus', 14), 'Añadir descripción'));
  }

  // ---------- Panel ----------
  function render() {
    if (!app.isDM || !N()) return;
    const s = session();
    if (s) sessionId = s.id;
    const sessionSel = h('select.input', { 'aria-label': 'Partida', value: s?.id || '', onchange: (e) => { sessionId = e.target.value; localStorage.setItem(`hoguera:${app.cid}:session`, sessionId); render(); } },
      N().sessions.map((x) => h('option', { value: x.id }, x.title)));

    const tabs = h('div.seg.full', [['acts', 'Actos'], ['guide', 'Guía del DM'], ['notes', 'Campaña']].map(([v, l]) => h(`button${tab === v ? '.on' : ''}`, { onclick: () => { tab = v; render(); } }, l)));

    let content;
    if (tab === 'acts') {
      content = s ? [
        ...s.acts.map((a, i) => actView(s, a, i)),
        editing ? h('button.btn.small.ghost', { onclick: () => { s.acts.push({ id: uid(), title: `Acto ${s.acts.length + 1}`, outline: '', blocks: [] }); save(); render(); } }, icon('plus', 14), 'Añadir acto') : null,
      ] : [h('p.empty', 'Crea tu primera partida para empezar a preparar la narrativa.')];
    } else if (tab === 'guide') {
      content = s ? [
        h('p.hint', 'Mecánicas para consultar de un vistazo: combates, tiradas, tienda, PNJ clave.'),
        editing ? field(s, 'dmGuide', { multiline: true, rows: 14, placeholder: '## Combate final\n- Espectro: CA 12, 45 PG…' }) : (s.dmGuide ? h('div.prose', { html: md(s.dmGuide) }) : h('p.muted.small', 'Vacía. Pulsa «Editar» para escribirla.')),
      ] : [];
    } else {
      content = [
        h('p.hint', 'Lore, PNJ recurrentes, hilos abiertos… todo lo que sirve para más de una partida.'),
        editing ? field(N(), 'general', { multiline: true, rows: 16 }) : (N().general ? h('div.prose', { html: md(N().general) }) : h('p.muted.small', 'Vacías. Pulsa «Editar» para escribirlas.')),
      ];
    }

    fill(el, 
      h('div.panel-head', h('h2', 'Narrativa'), h('span.secret-badge', icon('eye-off', 13), 'Solo tú lo ves'),
        h(`button.btn.small${editing ? '.on' : ''}`, { onclick: () => { editing = !editing; save.flush(); render(); } }, icon(editing ? 'check' : 'pen-line', 14), editing ? 'Listo' : 'Editar')),
      h('div.session-row', sessionSel,
        h('button.icon-btn', { title: 'Nueva partida', 'aria-label': 'Nueva partida', onclick: newSession }, icon('plus', 17)),
        s ? h('button.icon-btn', { title: 'Renombrar partida', 'aria-label': 'Renombrar partida', onclick: () => renameSession(s) }, icon('pen-line', 16)) : null,
        s ? h('button.icon-btn.danger', { title: 'Eliminar partida', 'aria-label': 'Eliminar partida', onclick: () => deleteSession(s) }, icon('trash-2', 16)) : null),
      tabs,
      h('div.narrative-body', content));
  }

  app.on('init', render);
  app.on('narrative', () => { if (!el.contains(document.activeElement)) render(); });
  app.on('scenes', () => { if (!el.contains(document.activeElement)) render(); });
  app.on('handouts', () => { if (!el.contains(document.activeElement)) render(); });

  return { id: 'narrative', label: 'Narrativa (solo DM)', icon: 'book-open', el, dmOnly: true, onShow: render };
}
