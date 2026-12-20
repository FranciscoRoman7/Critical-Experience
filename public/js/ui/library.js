// Biblioteca de la campaña (solo DM): mapas, fichas, audio y PDF subidos a tu servidor.
import { h, icon, toast, fileUrl, fmtSize, promptBox, confirmBox, contextMenu, uid, fill } from '../util.js';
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

// En la biblioteca general, los enlaces de YouTube se listan junto al audio.
const typeOf = (a) => (a.type === 'youtube' ? 'audio' : a.type);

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

export function createLibraryPanel(app) {
  const el = h('section.panel.library', { 'aria-label': 'Biblioteca' });
  let filter = 'image';
  let query = '';
  const listBox = h('div.asset-list');
  const fileInput = h('input', { type: 'file', multiple: true, accept: 'image/*,audio/*,application/pdf', hidden: true, onchange: () => { uploadFiles(app, fileInput.files); fileInput.value = ''; } });

  const searchInput = h('input.input', { type: 'search', placeholder: 'Buscar…', 'aria-label': 'Buscar en la biblioteca', oninput: (e) => { query = e.target.value.toLowerCase(); renderList(); } });
  const filterBar = h('div.seg.full');

  function renderFilters() {
    const count = (t) => app.s.assets.filter((a) => typeOf(a) === t).length;
    fill(filterBar, ...[['image', 'Imágenes'], ['audio', 'Audio'], ['pdf', 'PDF']].map(([v, l]) => h(`button${filter === v ? '.on' : ''}`, { onclick: () => { filter = v; renderFilters(); renderList(); } }, `${l} (${count(v)})`)));
  }

  function assetMenu(a, e) {
    const items = [];
    if (a.type === 'image') {
      items.push(
        { label: 'Añadir como ficha', icon: 'user', onClick: () => addImageToBoard(app, a, 'token') },
        { label: 'Añadir como mapa', icon: 'map', onClick: () => addImageToBoard(app, a, 'map') },
        { label: 'Añadir como decorado', icon: 'layers', onClick: () => addImageToBoard(app, a, 'prop') },
        { label: 'Crear documento para enseñar', icon: 'file-text', onClick: () => createHandout(a) },
      );
    }
    if (a.type === 'pdf') items.push({ label: 'Crear documento para enseñar', icon: 'file-text', onClick: () => createHandout(a) });
    if (typeOf(a) === 'audio') {
      const pl = app.s.audioDm.playlists;
      items.push(
        { label: 'Añadir a Música', icon: 'music', onClick: () => app.send('audio:playlist', { channel: 'music', ids: [...new Set([...pl.music, a.id])] }) },
        { label: 'Añadir a Ambiente', icon: 'cloud-fog', onClick: () => app.send('audio:playlist', { channel: 'ambience', ids: [...new Set([...pl.ambience, a.id])] }) },
      );
      if (a.type === 'audio') items.push({ label: 'Añadir a Efectos', icon: 'radio', onClick: () => app.send('audio:sfxlist', { ids: [...new Set([...app.s.audioDm.sfx, a.id])] }) });
    }
    items.push('-',
      { label: 'Renombrar', icon: 'pen-line', onClick: async () => { const n = await promptBox('Nombre', { value: a.name, okLabel: 'Guardar' }); if (n?.trim()) app.send('asset:update', { id: a.id, patch: { name: n.trim() } }); } },
      { label: 'Mover a carpeta', icon: 'folder', onClick: async () => { const f = await promptBox('Carpeta', { value: a.folder || '', placeholder: 'Ej.: Partida 3', okLabel: 'Guardar' }); if (f != null) app.send('asset:update', { id: a.id, patch: { folder: f.trim() } }); } },
      { label: 'Eliminar archivo', icon: 'trash-2', danger: true, onClick: async () => { if (await confirmBox(`¿Eliminar «${a.name}» del servidor? Las fichas o documentos que lo usen se quedarán sin imagen.`, { danger: true, okLabel: 'Eliminar' })) app.send('asset:delete', { id: a.id }); } });
    contextMenu(e.clientX, e.clientY, items);
  }

  async function createHandout(a) {
    try {
      await app.request('handout:create', { assetId: a.id, title: a.name });
      toast(`«${a.name}» está en Documentos, listo para enseñar`, 'info');
    } catch (err) { toast(err.message, 'error'); }
  }

  let previewAudio = null;
  function renderList() {
    const items = app.s.assets.filter((a) => typeOf(a) === filter && (!query || a.name.toLowerCase().includes(query) || (a.folder || '').toLowerCase().includes(query)));
    if (!items.length) {
      fill(listBox, h('p.empty', app.s.assets.length ? 'Nada por aquí con ese filtro.' : 'Sube mapas, fichas, música o PDF arrastrándolos aquí o al tablero.'));
      return;
    }
    const groups = new Map();
    for (const a of items.sort((x, y) => x.name.localeCompare(y.name, 'es'))) {
      const k = a.folder || '';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(a);
    }
    const blocks = [];
    for (const [folder, list] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, 'es'))) {
      if (folder) blocks.push(h('h3.folder', icon('folder', 15), folder));
      if (filter === 'image') {
        blocks.push(h('div.thumb-grid', list.map((a) => h('button.thumb', {
          title: `${a.name} — clic para opciones, arrástrala al tablero`, draggable: true,
          ondragstart: (e) => { e.dataTransfer.setData('application/x-hoguera-asset', a.id); e.dataTransfer.effectAllowed = 'copy'; },
          onclick: (e) => assetMenu(a, e),
        }, h('img', { src: fileUrl(app.cid, a.file), alt: '', loading: 'lazy' }), h('span', a.name)))));
      } else {
        blocks.push(h('div.asset-rows', list.map((a) => h('div.asset-row',
          a.type === 'youtube' ? h('a.icon-btn', { href: a.url, target: '_blank', rel: 'noopener', title: 'Abrir en YouTube', 'aria-label': `Abrir ${a.name} en YouTube` }, icon('external-link', 16))
          : a.type === 'audio' ? h('button.icon-btn', {
            title: 'Escuchar solo tú', 'aria-label': `Escuchar ${a.name}`,
            onclick: () => {
              if (previewAudio && previewAudio.dataset.id === a.id && !previewAudio.paused) { previewAudio.pause(); return; }
              previewAudio?.pause();
              previewAudio = new Audio(fileUrl(app.cid, a.file));
              previewAudio.dataset.id = a.id;
              previewAudio.volume = 0.7;
              previewAudio.play().catch(() => {});
            },
          }, icon('play', 16)) : icon('file-text', 16),
          h('span.asset-name', a.name),
          h('span.muted.small', a.type === 'youtube' ? 'YouTube' : fmtSize(a.size)),
          h('button.icon-btn', { title: 'Opciones', 'aria-label': `Opciones de ${a.name}`, onclick: (e) => assetMenu(a, e) }, icon('settings', 16))))));
      }
    }
    fill(listBox, ...blocks);
  }

  // Arrastrar archivos al panel.
  el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); el.classList.add('drop'); } });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', (e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); el.classList.remove('drop'); uploadFiles(app, e.dataTransfer.files); });

  el.append(
    h('div.panel-head', h('h2', 'Biblioteca'), h('button.btn.small.primary', { onclick: () => fileInput.click() }, icon('upload', 15), 'Subir archivos'), fileInput),
    h('p.hint', 'Imágenes, audio (mp3, ogg, wav…) y PDF. Se guardan en tu servidor; solo los ve quien está en la mesa.'),
    searchInput, filterBar, listBox,
  );

  const render = () => { if (!app.isDM) return; renderFilters(); renderList(); };
  app.on('init', () => { render(); wireBoardDrop(app); });
  app.on('assets', render);
  app.on('audioDm', render);

  return { id: 'library', label: 'Biblioteca', icon: 'image', el, dmOnly: true };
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
