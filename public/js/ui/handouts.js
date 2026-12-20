// Documentos: imágenes, PDF y textos que el DM enseña en tiempo real.
import { h, icon, toast, modal, confirmBox, contextMenu, promptBox, fill } from '../util.js';
import { uploadFiles } from './library.js';

const KIND_ICON = { image: 'image', pdf: 'file-text', text: 'scroll-text' };

export function createHandoutsPanel(app) {
  const el = h('section.panel.handouts', { 'aria-label': 'Documentos' });
  const body = h('div');

  function editText(handout) {
    const title = h('input.input', { value: handout?.title || '', placeholder: 'Carta del barón', maxlength: 120 });
    const text = h('textarea.input.tall', { rows: 12, placeholder: 'Puedes usar **negrita**, *cursiva*, listas con guiones y # títulos.', value: handout?.text || '' });
    modal({
      title: handout ? 'Editar documento' : 'Nuevo documento de texto',
      wide: true,
      body: [h('label.field', h('span', 'Título'), title), h('label.field', h('span', 'Contenido'), text)],
      actions: [{ label: 'Cancelar' }, {
        label: 'Guardar', primary: true, onClick: async () => {
          if (!title.value.trim()) { toast('Ponle un título', 'error'); return false; }
          if (handout) app.send('handout:update', { id: handout.id, patch: { title: title.value, text: text.value } });
          else await app.request('handout:create', { title: title.value, text: text.value }).catch((e) => toast(e.message, 'error'));
        },
      }],
    });
  }

  function pickPlayers(handout) {
    const names = app.presence.filter((p) => p.role !== 'dm').map((p) => p.name);
    const known = Object.entries(app.s.players || {}).filter(([, p]) => p.role !== 'dm').map(([n]) => n);
    const all = [...new Set([...names, ...known])];
    if (!all.length) return toast('Todavía no ha entrado ningún jugador', 'info');
    const checks = all.map((n) => h('label.check', h('input', { type: 'checkbox', value: n }), h('span', n, names.includes(n) ? '' : ' (desconectado)')));
    modal({
      title: `Enseñar «${handout.title}» a…`,
      body: h('div.check-list', checks),
      actions: [{ label: 'Cancelar' }, {
        label: 'Enseñar', primary: true, onClick: () => {
          const to = checks.map((c) => c.querySelector('input')).filter((i) => i.checked).map((i) => i.value);
          if (!to.length) { toast('Elige al menos un jugador', 'error'); return false; }
          app.send('handout:show', { id: handout.id, to });
        },
      }],
    });
  }

  function shareLabel(hd) {
    if (hd.sharedWith === 'all') return 'Lo tienen todos';
    if (Array.isArray(hd.sharedWith) && hd.sharedWith.length) return `Lo tiene: ${hd.sharedWith.join(', ')}`;
    return 'Sin compartir';
  }

  function render() {
    const list = app.s.handouts || [];
    const showingId = app.s.showing?.handoutId;
    if (app.isDM) {
      const fileInput = h('input', { type: 'file', multiple: true, accept: 'image/*,application/pdf', hidden: true, onchange: async () => {
        const added = await uploadFiles(app, fileInput.files).catch(() => []);
        for (const a of added) await app.request('handout:create', { assetId: a.id, title: a.name }).catch(() => {});
      } });
      fill(body, 
        h('div.panel-head', h('h2', 'Documentos'),
          h('button.btn.small', { onclick: () => fileInput.click() }, icon('upload', 15), 'Subir'),
          h('button.btn.small.primary', { onclick: () => editText(null) }, icon('plus', 15), 'Texto'), fileInput),
        h('p.hint', 'Al enseñar un documento, se abre en la pantalla de los jugadores y se queda en su lista para volver a leerlo.'),
        list.length ? h('div.handout-list', list.map((hd) => h(`div.handout-row${showingId === hd.id ? '.showing' : ''}${hd.sharedWith === 'all' || hd.sharedWith?.length ? '' : '.unshared'}`,
          h('button.handout-open', { onclick: () => app.openHandout(hd), title: 'Abrir solo para ti' }, icon(KIND_ICON[hd.kind], 17), h('span.handout-title', hd.title), h('span.muted.small', shareLabel(hd))),
          showingId === hd.id
            ? h('button.btn.small', { onclick: () => app.send('handout:hide') }, 'Dejar de enseñar')
            : h('button.btn.small.primary', { onclick: () => app.send('handout:show', { id: hd.id, to: 'all' }), title: 'Abrir en la pantalla de todos los jugadores' }, icon('monitor-play', 15), 'Enseñar'),
          h('button.icon-btn', {
            title: 'Más acciones', 'aria-label': `Acciones de ${hd.title}`,
            onclick: (e) => contextMenu(e.clientX, e.clientY, [
              { label: 'Enseñar solo a…', icon: 'users', onClick: () => pickPlayers(hd) },
              hd.kind === 'text' ? { label: 'Editar', icon: 'pen-line', onClick: () => editText(hd) } : { label: 'Renombrar', icon: 'pen-line', onClick: () => editTitle(hd) },
              { label: 'Dejar de compartir', icon: 'eye-off', onClick: () => app.send('handout:update', { id: hd.id, patch: { sharedWith: [] } }) },
              '-',
              { label: 'Eliminar', icon: 'trash-2', danger: true, onClick: async () => { if (await confirmBox(`¿Eliminar el documento «${hd.title}»? El archivo sigue en la biblioteca.`, { danger: true, okLabel: 'Eliminar' })) app.send('handout:delete', { id: hd.id }); } },
            ]),
          }, icon('settings', 16))))) : h('p.empty', 'Sube un mapa del tesoro, una carta o un PDF, o escribe un texto para tus jugadores.'));
    } else {
      fill(body, 
        h('div.panel-head', h('h2', 'Documentos')),
        list.length
          ? h('div.handout-list', list.map((hd) => h('div.handout-row', h('button.handout-open', { onclick: () => app.openHandout(hd) }, icon(KIND_ICON[hd.kind], 17), h('span.handout-title', hd.title)))))
          : h('p.empty', 'Aquí aparecerán las cartas, mapas y documentos que te enseñe el DM.'));
    }
  }

  async function editTitle(hd) {
    const t = await promptBox('Título del documento', { value: hd.title, okLabel: 'Guardar' });
    if (t?.trim()) app.send('handout:update', { id: hd.id, patch: { title: t.trim() } });
  }

  el.append(body);
  app.on('init', render);
  app.on('handouts', render);
  app.on('showing', render);

  return { id: 'handouts', label: 'Documentos', icon: 'file-text', el };
}
