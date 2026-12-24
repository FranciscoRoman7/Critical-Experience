// Biblioteca de la campaña (solo DM): mapas, fichas, audio y PDF subidos a tu servidor.
import { h, icon, toast, fileUrl, fmtSize, promptBox, confirmBox, contextMenu, uid, fill, modal, normalize, safeRender } from '../util.js';
import { cellBox, snapCenter } from '../board/grid.js';

export function uploadFiles(app, files, folder = '') {
  const list = [...files];
  if (!list.length) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const f of list) form.append('files', f, f.name);
    form.append('folder', folder);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/c/${encodeURIComponent(app.cid)}/assets`);
    xhr.setRequestHeader('Authorization', `Bearer ${localStorage.getItem(`hoguera:${app.cid}`)}`);
    xhr.setRequestHeader('X-File-Count', String(list.length));
    const bar = h('div.upload-bar', h('span', `Subiendo ${list.length === 1 ? list[0].name : list.length + ' archivos'}…`), h('progress', { max: 100, value: 0 }));
    document.body.append(bar);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) bar.querySelector('progress').value = (e.loaded / e.total) * 100; };
    xhr.onload = () => {
      bar.remove();
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch { /* respuesta vacía */ }
      if (xhr.status >= 300) { toast(data.error || 'No se pudo subir', 'error'); return reject(new Error(data.error)); }
      if (data.rejected) toast(`${data.rejected} archivo(s) ignorados: solo se admiten imágenes, audio y PDF`, 'info', 5000);
      resolve(data.assets || []);
    };
    xhr.onerror = () => { bar.remove(); toast('Se cortó la conexión al subir', 'error'); reject(new Error('red')); };
    xhr.send(form);
  });
}

function naturalSize(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => resolve({ w: 280, h: 280 });
    img.src = url;
  });
}

export async function addImageToBoard(app, asset, layer, at = null) {
  const scene = app.scene();
  if (!scene) return;
  const url = fileUrl(app.cid, asset.file);
  const nat = await naturalSize(url);
  const cb = cellBox(scene.grid);
  let w, hgt;
  if (layer === 'map') { w = nat.w; hgt = nat.h; }
  else if (layer === 'token') { w = cb.w; hgt = cb.w * (nat.h / nat.w); }
  else { const k = Math.min(1, (cb.w * 4) / Math.max(nat.w, nat.h)); w = nat.w * k; hgt = nat.h * k; }
  let pos = at || (() => { const v = app.board.getViewCenter(); return { x: v.cx, y: v.cy }; })();
  if (layer === 'token' && scene.grid.snap) pos = snapCenter(scene.grid, pos.x, pos.y, 1, 1);
  if (layer !== 'token' && scene.grid.type === 'square') {
    // Así un mapa con casillas del mismo tamaño queda cuadrado con el grid desde el principio.
    const s = scene.grid.size;
    const align = (c, size, o) => o + Math.round((c - size / 2 - o) / s) * s + size / 2;
    pos = { x: align(pos.x, w, scene.grid.offsetX), y: align(pos.y, hgt, scene.grid.offsetY) };
  }
  app.addItem({
    id: uid(), kind: 'image', layer, src: asset.file, assetId: asset.id,
    x: pos.x, y: pos.y, w, h: hgt, rotation: 0,
    label: layer === 'token' ? asset.name : '', showLabel: true, ring: null, flipX: false,
    hidden: false, locked: layer === 'map', owner: null,
  });
  if (layer === 'map' && scene.items.filter((i) => i.layer === 'map').length === 1) setTimeout(() => app.board.fitContent(), 150);
}

// ---------- Uso de cada archivo (para saber qué se rompe si lo borras) ----------
export function usageOf(app, a) {
  const uses = (o) => o.assetId === a.id || (a.file && (o.src === a.file || o.file === a.file));
  const scenes = [];
  for (const s of app.s.scenes || []) {
    const items = s.items.filter(uses);
    if (items.length) scenes.push({ scene: s, items, layers: [...new Set(items.map((i) => i.layer))] });
  }
  const handouts = (app.s.handouts || []).filter(uses);
  const L = app.s.audioDm || { playlists: { music: [], ambience: [] }, sfx: [] };
  const lists = [
    L.playlists.music.includes(a.id) && 'Música',
    L.playlists.ambience.includes(a.id) && 'Ambiente',
    L.sfx.includes(a.id) && 'Efectos',
  ].filter(Boolean);
  const items = scenes.reduce((n, x) => n + x.items.length, 0);
  return { scenes, handouts, lists, items, used: !!(scenes.length || handouts.length || lists.length) };
}

const LAYER_NAME = { map: 'mapa', token: 'ficha', prop: 'decorado', drawing: 'dibujo', text: 'texto' };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function usageText(u, cap = true) {
  const parts = [];
  if (u.scenes.length === 1) parts.push(`en «${u.scenes[0].scene.name}»`);
  else if (u.scenes.length) parts.push(`en ${u.scenes.length} escenas`);
  if (u.handouts.length) parts.push(u.handouts.length === 1 ? 'en un documento' : `en ${u.handouts.length} documentos`);
  if (u.lists.length) parts.push(`en ${u.lists.join(' y ')}`);
  if (!parts.length) return cap ? 'Sin usar' : 'sin usar';
  const txt = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} y ${parts.at(-1)}` : parts[0];
  return cap ? txt[0].toUpperCase() + txt.slice(1) : txt;
}

function kindLabel(a) {
  if (a.type === 'youtube') return 'Vídeo de YouTube';
  const ext = (a.file?.split('.').pop() || '').toUpperCase();
  if (a.type === 'image') return `Imagen ${ext}`;
  if (a.type === 'audio') return `Audio ${ext}`;
  return 'PDF';
}

export function createLibraryPanel(app) {
  const el = h('section.panel.library', { 'aria-label': 'Biblioteca' });
  let filter = 'all';
  let query = '';
  let folder = '*';            // '*' todas · '' sin carpeta · nombre
  let sort = 'name';
  let selecting = false;
  const selected = new Set();
  let previewAudio = null;

  const typeOf = (a) => (a.type === 'youtube' ? 'audio' : a.type);
  const folders = () => [...new Set(app.s.assets.map((a) => a.folder || '').filter(Boolean))].sort((x, y) => x.localeCompare(y, 'es'));

  // ---------- Controles fijos (no se repintan, así no pierdes el foco al escribir) ----------
  const fileInput = h('input', { type: 'file', multiple: true, accept: 'image/*,audio/*,application/pdf', hidden: true, onchange: () => { upload(fileInput.files); fileInput.value = ''; } });
  const searchInput = h('input.input', { type: 'search', placeholder: 'Buscar por nombre o carpeta…', 'aria-label': 'Buscar en la biblioteca', oninput: (e) => { query = e.target.value; renderList(); } });
  const filterBar = h('div.seg.full.lib-filters');
  const folderSelect = h('select.input', { 'aria-label': 'Carpeta', onchange: (e) => { folder = e.target.value; renderList(); } });
  const sortSelect = h('select.input', { 'aria-label': 'Ordenar', onchange: (e) => { sort = e.target.value; renderList(); } },
    h('option', { value: 'name' }, 'Por nombre'), h('option', { value: 'recent' }, 'Recientes'), h('option', { value: 'size' }, 'Más pesados'));
  const selectBtn = h('button.btn.small.ghost.select-btn', { type: 'button', 'aria-pressed': 'false', onclick: () => setSelecting(!selecting) });
  const summary = h('p.lib-summary');
  const listBox = h('div.asset-list');
  const bulkBar = h('div.bulk-bar', { hidden: true });

  function upload(files) {
    const target = folder !== '*' ? folder : '';
    return uploadFiles(app, files, target).then((added) => {
      if (added.length && target) toast(`${plural(added.length, 'archivo subido', 'archivos subidos')} a «${target}»`);
      return added;
    }).catch(() => []);
  }

  function setSelecting(on) {
    selecting = on;
    if (!on) selected.clear();
    renderList();
  }

  // ---------- Acciones ----------
  async function createHandout(a) {
    try {
      await app.request('handout:create', { assetId: a.id, title: a.name });
      toast(`«${a.name}» está en Documentos, listo para enseñar`);
    } catch (err) { toast(err.message, 'error'); }
  }

  function preview(a) {
    if (a.type === 'youtube') return window.open(a.url, '_blank', 'noopener');
    if (a.type === 'audio') return toggleAudio(a);
    app.openHandout({ title: a.name, kind: a.type === 'pdf' ? 'pdf' : 'image', file: a.file });
  }

  function toggleAudio(a) {
    if (previewAudio && previewAudio.dataset.id === a.id && !previewAudio.paused) { previewAudio.pause(); renderList(); return; }
    previewAudio?.pause();
    previewAudio = new Audio(fileUrl(app.cid, a.file));
    previewAudio.dataset.id = a.id;
    previewAudio.volume = 0.7;
    previewAudio.addEventListener('ended', renderList);
    previewAudio.play().catch(() => {});
    renderList();
  }

  async function rename(a) {
    const n = await promptBox('Nombre', { value: a.name, okLabel: 'Guardar' });
    if (n?.trim() && n.trim() !== a.name) app.send('asset:update', { id: a.id, patch: { name: n.trim() } });
  }

  async function moveAssets(list) {
    const current = list.length === 1 ? list[0].folder || '' : '';
    const target = await chooseFolder(folders(), current, list.length);
    if (target === null) return false;
    try {
      await app.request('asset:move', { ids: list.map((a) => a.id), folder: target });
      toast(target ? `${list.length === 1 ? `«${list[0].name}»` : plural(list.length, 'archivo', 'archivos')} en «${target}»` : 'Sin carpeta');
      return true;
    } catch (err) { toast(err.message, 'error'); return false; }
  }

  async function deleteAssets(list) {
    const uses = list.map((a) => usageOf(app, a));
    const items = uses.reduce((n, u) => n + u.items, 0);
    const sceneNames = [...new Set(uses.flatMap((u) => u.scenes.map((x) => x.scene.name)))];
    const handouts = uses.reduce((n, u) => n + u.handouts.length, 0);
    const lists = uses.some((u) => u.lists.length);
    const also = [];
    if (items) also.push(`${plural(items, 'objeto', 'objetos')} del tablero (${sceneNames.map((n) => `«${n}»`).join(', ')})`);
    if (handouts) also.push(plural(handouts, 'documento', 'documentos'));
    if (lists) also.push('sus entradas en las listas de música');
    const what = list.length === 1 ? `«${list[0].name}»` : plural(list.length, 'archivo', 'archivos');
    const from = list.every((a) => a.type === 'youtube') ? 'de la biblioteca' : 'del servidor';
    const single = also.length === 1 && ((items === 1 && !handouts && !lists) || (handouts === 1 && !items && !lists));
    const alsoText = also.length > 1 ? `${also.slice(0, -1).join(', ')} y ${also.at(-1)}` : also[0];
    const text = `¿Eliminar ${what} ${from}?${also.length ? ` También se ${single ? 'quitará' : 'quitarán'} ${alsoText}.` : ''} No se puede deshacer.`;
    if (!(await confirmBox(text, { danger: true, okLabel: 'Eliminar', title: list.length === 1 ? 'Eliminar archivo' : 'Eliminar archivos' }))) return false;
    try {
      await app.request('asset:delete', { ids: list.map((a) => a.id) });
      for (const a of list) selected.delete(a.id);
      toast(list.length === 1 ? `«${list[0].name}» eliminado` : `${plural(list.length, 'archivo eliminado', 'archivos eliminados')}`);
      return true;
    } catch (err) { toast(err.message, 'error'); return false; }
  }

  function quickActions(a) {
    const out = [];
    if (a.type === 'image') out.push(
      { label: 'Añadir como mapa', icon: 'map', onClick: () => addImageToBoard(app, a, 'map') },
      { label: 'Añadir como ficha', icon: 'user', onClick: () => addImageToBoard(app, a, 'token') },
      { label: 'Añadir como decorado', icon: 'layers', onClick: () => addImageToBoard(app, a, 'prop') },
      { label: 'Crear documento para enseñar', icon: 'file-text', onClick: () => createHandout(a) });
    if (a.type === 'pdf') out.push({ label: 'Crear documento para enseñar', icon: 'file-text', onClick: () => createHandout(a) });
    if (typeOf(a) === 'audio') {
      const pl = app.s.audioDm.playlists;
      out.push(
        { label: 'Añadir a Música', icon: 'music', onClick: () => app.send('audio:playlist', { channel: 'music', ids: [...new Set([...pl.music, a.id])] }) },
        { label: 'Añadir a Ambiente', icon: 'cloud-fog', onClick: () => app.send('audio:playlist', { channel: 'ambience', ids: [...new Set([...pl.ambience, a.id])] }) });
      if (a.type === 'audio') out.push({ label: 'Añadir a Efectos', icon: 'radio', onClick: () => app.send('audio:sfxlist', { ids: [...new Set([...app.s.audioDm.sfx, a.id])] }) });
    }
    return out;
  }

  function assetMenu(a, e) {
    contextMenu(e.clientX, e.clientY, [
      { label: 'Ver y gestionar', icon: 'scan-eye', onClick: () => openDetail(a) },
      '-',
      ...quickActions(a),
      '-',
      { label: 'Renombrar', icon: 'pen-line', onClick: () => rename(a) },
      { label: 'Mover a carpeta', icon: 'folder', onClick: () => moveAssets([a]) },
      { label: a.type === 'youtube' ? 'Quitar de la biblioteca' : 'Eliminar archivo', icon: 'trash-2', danger: true, onClick: () => deleteAssets([a]) },
    ]);
  }

  // ---------- Ficha de un archivo: vista previa, datos, dónde se usa ----------
  function openDetail(a) {
    const u = usageOf(app, a);
    const nameInput = h('input.input', { value: a.name, 'aria-label': 'Nombre', maxlength: 120 });
    const listId = `folders-${a.id}`;
    const folderInput = h('input.input', { value: a.folder || '', list: listId, placeholder: 'Sin carpeta', 'aria-label': 'Carpeta', maxlength: 60 });
    const dims = h('span');
    const meta = h('p.detail-meta', kindLabel(a), a.size ? `, ${fmtSize(a.size)}` : '', dims, a.createdAt ? `. Añadido el ${new Date(a.createdAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}.` : '');

    let prev;
    if (a.type === 'image') {
      const img = h('img', { src: fileUrl(app.cid, a.file), alt: '' });
      img.addEventListener('load', () => { dims.textContent = `, ${img.naturalWidth} × ${img.naturalHeight} px`; });
      prev = h('button.detail-preview', { type: 'button', title: 'Ver a pantalla completa', onclick: () => { m.close(); preview(a); } }, img);
    } else if (a.type === 'pdf') {
      prev = h('div.detail-preview.pdf', h('iframe', { src: fileUrl(app.cid, a.file), title: a.name }));
    } else if (a.type === 'audio') {
      prev = h('div.detail-preview.audio', h('audio', { src: fileUrl(app.cid, a.file), controls: true, preload: 'none' }));
    } else {
      prev = h('div.detail-preview.audio', h('a.btn', { href: a.url, target: '_blank', rel: 'noopener' }, icon('external-link', 15), 'Abrir en YouTube'));
    }

    const useRows = [
      ...u.scenes.map((x) => h('li', icon('map', 14),
        h('span', `«${x.scene.name}»: ${x.items.length === 1 ? LAYER_NAME[x.items[0].layer] || 'objeto' : `${x.items.length} objetos (${x.layers.map((l) => LAYER_NAME[l] || l).join(', ')})`}`),
        h('button.btn.small.ghost', { type: 'button', onclick: () => { m.close(); app.viewScene(x.scene.id); } }, 'Ir a la escena'))),
      ...u.handouts.map((d) => h('li', icon('file-text', 14), h('span', `Documento «${d.title}»`))),
      ...(u.lists.length ? [h('li', icon('music', 14), h('span', `Listas de ${u.lists.join(' y ')}`))] : []),
    ];

    const quick = quickActions(a);
    const m = modal({
      title: a.name,
      wide: true,
      className: 'asset-detail',
      body: [
        h('div.detail-grid',
          prev,
          h('div.detail-side',
            h('label.field', h('span', 'Nombre'), nameInput),
            h('label.field', h('span', 'Carpeta'), folderInput, h('datalist', { id: listId }, folders().map((f) => h('option', { value: f })))),
            meta)),
        h('section.detail-uses',
          h('h3', 'Dónde se usa'),
          useRows.length ? h('ul', useRows) : h('p.muted', 'No se usa en ninguna escena, documento ni lista. Puedes borrarlo sin romper nada.')),
        quick.length ? h('div.detail-quick', quick.map((q) => h('button.btn.small', { type: 'button', onclick: () => { m.close(); q.onClick(); } }, icon(q.icon, 15), q.label))) : null,
      ],
      actions: [
        { label: a.type === 'youtube' ? 'Quitar de la biblioteca' : 'Eliminar', danger: true, onClick: async () => ((await deleteAssets([a])) ? undefined : false) },
        { label: 'Cancelar' },
        { label: 'Guardar', primary: true, onClick: () => {
          const patch = {};
          const n = nameInput.value.trim();
          const f = folderInput.value.trim();
          if (n && n !== a.name) patch.name = n;
          if (f !== (a.folder || '')) patch.folder = f;
          if (Object.keys(patch).length) app.send('asset:update', { id: a.id, patch });
        } },
      ],
    });
    m.dialog.querySelector('.modal-actions .danger')?.classList.add('push-left');
    setTimeout(() => nameInput.focus(), 40);
  }

  // ---------- Pintado ----------
  function renderControls() {
    const count = (t) => app.s.assets.filter((a) => t === 'all' || typeOf(a) === t).length;
    fill(filterBar, ...[['all', 'Todo'], ['image', 'Imágenes'], ['pdf', 'PDF'], ['audio', 'Audio']].map(([v, l]) => h(`button${filter === v ? '.on' : ''}`, {
      type: 'button', 'aria-pressed': String(filter === v), onclick: () => { filter = v; renderControls(); renderList(); },
    }, `${l} (${count(v)})`)));
    const fs = folders();
    if (folder !== '*' && folder !== '' && !fs.includes(folder)) folder = '*';
    if (document.activeElement !== folderSelect) {
      fill(folderSelect, h('option', { value: '*' }, 'Todas las carpetas'), h('option', { value: '' }, 'Sin carpeta'), fs.map((f) => h('option', { value: f }, f)));
      folderSelect.value = folder;
    }
  }

  function visible() {
    const q = normalize(query.trim());
    const list = app.s.assets
      .filter((a) => filter === 'all' || typeOf(a) === filter)
      .filter((a) => folder === '*' || (a.folder || '') === folder)
      .filter((a) => !q || normalize(`${a.name} ${a.folder || ''}`).includes(q));
    const cmp = {
      name: (x, y) => x.name.localeCompare(y.name, 'es'),
      recent: (x, y) => (y.createdAt || 0) - (x.createdAt || 0),
      size: (x, y) => (y.size || 0) - (x.size || 0),
    }[sort];
    return list.sort(cmp);
  }

  function card(a) {
    const u = usageOf(app, a);
    const isSel = selected.has(a.id);
    const click = (e) => {
      if (selecting) { isSel ? selected.delete(a.id) : selected.add(a.id); renderList(); return; }
      assetMenu(a, e);
    };
    if (a.type === 'image') {
      return h(`button.thumb${isSel ? '.selected' : ''}${selecting ? '.selecting' : ''}`, {
        type: 'button', 'aria-pressed': selecting ? String(isSel) : null,
        title: selecting ? a.name : `${a.name}: clic para opciones, arrástrala al tablero`, draggable: !selecting,
        ondragstart: (e) => { e.dataTransfer.setData('application/x-hoguera-asset', a.id); e.dataTransfer.effectAllowed = 'copy'; },
        onclick: click,
      },
      selecting ? h('span.check', isSel ? icon('check', 13) : null) : null,
      h('img', { src: fileUrl(app.cid, a.file), alt: '', loading: 'lazy' }),
      h('span.thumb-name', a.name),
      h(`span.thumb-use${u.used ? '' : '.unused'}`, usageText(u)));
    }
    const playing = previewAudio?.dataset.id === a.id && !previewAudio.paused;
    const lead = selecting
      ? h(`button.check-btn${isSel ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(isSel), 'aria-label': `Seleccionar ${a.name}`, onclick: click }, isSel ? icon('check', 13) : null)
      : a.type === 'pdf'
        ? h('button.icon-btn', { type: 'button', title: 'Ver', 'aria-label': `Ver ${a.name}`, onclick: () => preview(a) }, icon('file-text', 16))
        : a.type === 'youtube'
          ? h('a.icon-btn', { href: a.url, target: '_blank', rel: 'noopener', title: 'Abrir en YouTube', 'aria-label': `Abrir ${a.name} en YouTube` }, icon('external-link', 16))
          : h('button.icon-btn', { type: 'button', title: playing ? 'Parar' : 'Escuchar solo tú', 'aria-label': `Escuchar ${a.name}`, onclick: () => toggleAudio(a) }, icon(playing ? 'pause' : 'play', 16));
    return h(`div.asset-row${isSel ? '.selected' : ''}`,
      lead,
      h('button.asset-main', { type: 'button', onclick: (e) => (selecting ? click(e) : openDetail(a)), title: selecting ? a.name : 'Ver y gestionar' },
        h('span.asset-name', a.name),
        h('span.asset-meta', a.type === 'youtube' ? 'YouTube' : fmtSize(a.size), ', ', h(`span${u.used ? '' : '.unused'}`, usageText(u, false)))),
      selecting ? null : h('button.icon-btn', { type: 'button', title: 'Opciones', 'aria-label': `Opciones de ${a.name}`, onclick: (e) => assetMenu(a, e) }, icon('ellipsis', 16)));
  }

  function folderHead(name, list) {
    return h('div.folder-head',
      h('h3.folder', icon('folder', 15), name || 'Sin carpeta', h('span.muted', String(list.length))),
      name ? h('button.icon-btn', { type: 'button', title: 'Opciones de la carpeta', 'aria-label': `Opciones de la carpeta ${name}`, onclick: (e) => contextMenu(e.clientX, e.clientY, [
        { label: 'Renombrar carpeta', icon: 'pen-line', onClick: async () => {
          const n = await promptBox('Nuevo nombre de la carpeta', { value: name, okLabel: 'Renombrar' });
          if (!n?.trim() || n.trim() === name) return;
          const all = app.s.assets.filter((a) => (a.folder || '') === name);
          await app.request('asset:move', { ids: all.map((a) => a.id), folder: n.trim() }).catch((err) => toast(err.message, 'error'));
          if (folder === name) folder = n.trim();
        } },
        { label: 'Seleccionar todo lo de aquí', icon: 'check', onClick: () => { selecting = true; list.forEach((a) => selected.add(a.id)); renderList(); } },
        { label: 'Deshacer carpeta', icon: 'folder', onClick: async () => {
          const all = app.s.assets.filter((a) => (a.folder || '') === name);
          if (!(await confirmBox(`Los ${plural(all.length, 'archivo', 'archivos')} de «${name}» quedarán sin carpeta. No se borra nada.`, { okLabel: 'Deshacer carpeta', title: 'Deshacer carpeta' }))) return;
          await app.request('asset:move', { ids: all.map((a) => a.id), folder: '' }).catch((err) => toast(err.message, 'error'));
          if (folder === name) folder = '*';
        } },
      ]) }, icon('ellipsis', 16)) : null);
  }

  function renderList() {
    const items = visible();
    for (const id of [...selected]) if (!app.assetById(id)) selected.delete(id);
    selectBtn.setAttribute('aria-pressed', String(selecting));
    selectBtn.classList.toggle('on', selecting);
    fill(selectBtn, icon(selecting ? 'x' : 'check', 15), selecting ? 'Terminar' : 'Seleccionar');

    const total = app.s.assets.reduce((n, a) => n + (a.size || 0), 0);
    const shownSize = items.reduce((n, a) => n + (a.size || 0), 0);
    summary.textContent = app.s.assets.length
      ? (items.length === app.s.assets.length
        ? `${plural(items.length, 'archivo', 'archivos')}, ${fmtSize(total)} en tu servidor`
        : `Mostrando ${items.length} de ${app.s.assets.length} (${fmtSize(shownSize)})`)
      : '';

    if (!items.length) {
      fill(listBox, h('p.empty', app.s.assets.length ? 'Nada coincide con la búsqueda o los filtros.' : 'Sube mapas, fichas, música o PDF con el botón o arrastrándolos aquí o al tablero.'));
    } else {
      // Agrupado por carpeta cuando se ven todas; dentro, imágenes en cuadrícula y lo demás en filas.
      const groups = new Map();
      for (const a of items) {
        const k = folder === '*' ? a.folder || '' : folder;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(a);
      }
      const keys = [...groups.keys()].sort((x, y) => (x === '' ? 1 : y === '' ? -1 : x.localeCompare(y, 'es')));
      const blocks = [];
      for (const k of keys) {
        const list = groups.get(k);
        if (folder === '*' && (k || keys.length > 1)) blocks.push(folderHead(k, list));
        const images = list.filter((a) => a.type === 'image');
        const rest = list.filter((a) => a.type !== 'image');
        if (images.length) blocks.push(h('div.thumb-grid', images.map(card)));
        if (rest.length) blocks.push(h('div.asset-rows', rest.map(card)));
      }
      fill(listBox, ...blocks);
    }

    bulkBar.hidden = !selecting;
    if (selecting) {
      const sel = app.s.assets.filter((a) => selected.has(a.id));
      const allShown = items.length && items.every((a) => selected.has(a.id));
      fill(bulkBar,
        h('span.bulk-count', sel.length ? plural(sel.length, 'seleccionado', 'seleccionados') : 'Toca los archivos para elegirlos'),
        h('button.btn.small.ghost', { type: 'button', onclick: () => { items.forEach((a) => (allShown ? selected.delete(a.id) : selected.add(a.id))); renderList(); } }, allShown ? 'Ninguno' : 'Todos'),
        h('button.btn.small', { type: 'button', disabled: !sel.length, onclick: async () => { if (await moveAssets(sel)) setSelecting(false); } }, icon('folder', 15), 'Mover'),
        h('button.btn.small.danger', { type: 'button', disabled: !sel.length, onclick: async () => { if (await deleteAssets(sel)) setSelecting(false); } }, icon('trash-2', 15), 'Eliminar'));
    }
  }

  // Arrastrar archivos al panel: se suben a la carpeta que estés viendo.
  el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); el.classList.add('drop'); } });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', (e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); el.classList.remove('drop'); upload(e.dataTransfer.files); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && selecting) { e.stopPropagation(); setSelecting(false); } });

  el.append(
    h('div.panel-head', h('h2', 'Biblioteca'), selectBtn, h('button.btn.small.primary', { type: 'button', onclick: () => fileInput.click() }, icon('upload', 15), 'Subir'), fileInput),
    searchInput, filterBar,
    h('div.lib-tools', folderSelect, sortSelect),
    summary, listBox, bulkBar,
  );

  // Se repinta al cambiar archivos, escenas o documentos (el uso cambia), sin hacerlo de más.
  let dirty = false;
  let timer = null;
  const render = () => { if (!app.isDM) return; dirty = false; renderControls(); renderList(); };
  const safe = safeRender(el, render);
  const later = () => {
    if (el.hidden) { dirty = true; return; }
    clearTimeout(timer);
    timer = setTimeout(safe, 150);
  };
  app.on('init', () => { render(); wireBoardDrop(app); });
  for (const ev of ['assets', 'audioDm', 'handouts', 'scenes', 'items']) app.on(ev, later);

  return { id: 'library', label: 'Biblioteca', icon: 'image', el, dmOnly: true, onShow: () => { if (dirty) render(); } };
}

// Elegir carpeta: las que ya existen a un clic, o una nueva.
function chooseFolder(existing, current, count) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const input = h('input.input', { value: current, placeholder: 'Nombre de la carpeta', 'aria-label': 'Carpeta', maxlength: 60 });
    const m = modal({
      title: count > 1 ? `Mover ${count} archivos` : 'Mover a carpeta',
      body: [
        existing.length ? h('div.folder-chips',
          h('button.chip', { type: 'button', onclick: () => { finish(''); m.close(); } }, 'Sin carpeta'),
          existing.map((f) => h(`button.chip${f === current ? '.on' : ''}`, { type: 'button', onclick: () => { finish(f); m.close(); } }, icon('folder', 12), f))) : null,
        h('label.field', h('span', existing.length ? 'O escribe una nueva' : 'Carpeta'), input),
      ],
      actions: [{ label: 'Cancelar' }, { label: 'Mover', primary: true, onClick: () => finish(input.value.trim()) }],
      onClose: () => finish(null),
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(input.value.trim()); m.close(); } });
    setTimeout(() => input.focus(), 40);
  });
}

// Soltar archivos o miniaturas directamente sobre el tablero.
let boardDropWired = false;
function wireBoardDrop(app) {
  if (boardDropWired || !app.isDM) return;
  boardDropWired = true;
  const target = document.querySelector('#board-wrap');
  target.addEventListener('dragover', (e) => {
    if (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('application/x-hoguera-asset')) { e.preventDefault(); target.classList.add('drop'); }
  });
  target.addEventListener('dragleave', () => target.classList.remove('drop'));
  target.addEventListener('drop', async (e) => {
    e.preventDefault();
    target.classList.remove('drop');
    app.board.stage.setPointersPositions(e);
    const pos = app.board.pointer();
    const assetId = e.dataTransfer.getData('application/x-hoguera-asset');
    if (assetId) {
      const a = app.assetById(assetId);
      if (a) addImageToBoard(app, a, 'token', pos);
      return;
    }
    const files = [...e.dataTransfer.files];
    if (!files.length) return;
    const assets = await uploadFiles(app, files).catch(() => []);
    let i = 0;
    for (const a of assets) {
      if (a.type !== 'image') continue;
      const nat = await naturalSize(fileUrl(app.cid, a.file));
      const isMap = Math.max(nat.w, nat.h) > 900;
      const offset = (i++) * (app.scene().grid.size || 70);
      addImageToBoard(app, a, isMap ? 'map' : 'token', { x: pos.x + offset, y: pos.y });
    }
  });
}
