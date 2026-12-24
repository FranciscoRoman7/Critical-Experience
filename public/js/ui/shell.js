// Estructura de la mesa: barra superior, herramientas, inspector, visor de documentos y barra lateral.
import { $, h, icon, toast, fileUrl, md, fill } from '../util.js';
import { createChatPanel } from './chat.js';
import { createDicePanel } from './dice.js';
import { createScenesPanel } from './scenes.js';
import { createLibraryPanel } from './library.js';
import { createMusicPanel } from './music.js';
import { createHandoutsPanel } from './handouts.js';
import { createNarrativePanel } from './narrative.js';
import { createInitiativePanel } from './initiative.js';
import { createSettingsPanel } from './settings.js';
import { createInspector } from './inspector.js';
import { createCallUI } from './call.js';
import { openInvite } from './invite.js';

const COLORS = ['#f4b04a', '#e9dfc8', '#e06464', '#7fbf8a', '#6fb3e0', '#a98bf0', '#e07a9a', '#141823'];

export function buildShell(app) {
  buildTopbar(app);
  buildToolbar(app);
  buildSidebar(app);
  buildEmptyState(app);
  createInspector(app, $('#inspector'));
  buildViewer(app);
  buildAudioUnlock(app);
}

// ---------- Barra superior ----------
// Tres zonas: quién (campaña) · qué se está jugando (centrado, encima del mapa) · con quién (personas y llamada).
function buildTopbar(app) {
  const bar = $('#topbar');
  const left = h('div.top-left');
  const center = h('div.top-center');
  const people = h('div.presence', { 'aria-label': 'Personas en la mesa' });
  const callControls = h('div.call-controls');
  const utils = h('div.top-utils');
  const invite = h('div.invite-slot');
  const right = h('div.top-right', invite, people, callControls, h('span.top-sep', { 'aria-hidden': 'true' }), utils);

  const render = () => {
    fill(left, h('a.brand-mark', { href: '/', title: 'Volver a tus campañas' }, 'CRITICAL EXPERIENCE'), h('span.campaign-name', { title: app.s.name }, app.s.name));
    const active = app.sceneById(app.s.activeSceneId);
    if (!app.isDM) {
      fill(center, h('div.stage-title', h('span.live-dot', { 'aria-hidden': 'true' }), h('span.stage-name', active?.name || '')));
      return;
    }
    const live = app.viewSceneId === app.s.activeSceneId;
    // Se ve el nombre limpio; el desplegable nativo (invisible encima) marca cuál está en juego.
    const select = h('select', {
      'aria-label': 'Escena que estás viendo',
      onchange: (e) => app.viewScene(e.target.value),
      value: app.viewSceneId,
    }, app.s.scenes.map((s) => h('option', { value: s.id }, s.id === app.s.activeSceneId ? `${s.name} (en juego)` : s.name)));
    const picker = h('label.stage-picker', { title: 'Cambiar la escena que ves (los jugadores no se mueven)' },
      h('span.stage-name', app.scene()?.name || ''), icon('chevron-down', 15), select);
    fill(center, h(`div.stage-title${live ? '' : '.preparing'}`,
      live ? h('span.live-dot', { 'aria-hidden': 'true', title: 'Los jugadores ven esta escena' }) : h('span.prep-dot', { 'aria-hidden': 'true', title: 'Solo tú ves esta escena' }),
      picker,
      live
        ? h('span.stage-note', 'En juego')
        : h('button.btn.primary.small', { onclick: () => app.send('scene:activate', { id: app.viewSceneId }), title: active ? `Ahora están en «${active.name}»` : '' }, icon('send', 14), 'Llevar a los jugadores aquí')));
  };

  const renderUtils = () => {
    const btns = [];
    if (app.isDM) {
      btns.push(h(`button.icon-btn${app.previewPlayer ? '.on' : ''}`, {
        title: app.previewPlayer ? 'Volver a la vista de DM' : 'Ver la escena como un jugador',
        'aria-pressed': String(app.previewPlayer),
        onclick: () => app.togglePreviewPlayer(),
      }, icon(app.previewPlayer ? 'eye-off' : 'eye')));
      btns.push(h('button.icon-btn', {
        title: 'Llevar la vista de los jugadores a la tuya',
        onclick: () => {
          if (app.viewSceneId !== app.s.activeSceneId) return toast('Los jugadores están en otra escena', 'info');
          app.send('view:sync', { sceneId: app.viewSceneId, ...app.board.getViewCenter() });
          toast('Vista sincronizada', 'info', 1500);
        },
      }, icon('scan-eye')));
    }
    const muted = app.audio?.local.muted;
    btns.push(h('button.icon-btn', {
      title: muted ? 'Activar la música de la mesa' : 'Silenciar la música de la mesa en este dispositivo',
      onclick: () => { app.audio.unlock(); app.audio.setLocal({ muted: !app.audio.local.muted }); renderUtils(); },
    }, icon(muted ? 'volume-x' : 'volume-2')));
    btns.push(h('button.icon-btn', { title: 'Pantalla completa', onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()) }, icon('maximize')));
    fill(utils, ...btns);
  };

  fill(bar, left, center, right);
  createCallUI(app, { people, controls: callControls, stage: $('#call-stage') });
  const renderInvite = () => fill(invite, app.isDM
    ? h('button.btn.small.invite-btn', { onclick: () => openInvite(app), title: 'Código y enlace para tus jugadores' }, icon('user-plus', 15), 'Invitar')
    : null);
  app.on('init', () => { render(); renderUtils(); renderInvite(); });
  app.on('scenes', render);
  app.on('viewScene', render);
  app.on('name', render);
  app.on('preview', renderUtils);
}

// ---------- Herramientas ----------
function buildToolbar(app) {
  const bar = $('#toolbar');
  const opts = $('#tool-options');
  // Grupos: moverse y señalar · medir y anotar · herramientas del DM (tinta secreta).
  const GROUPS = [
    { tools: [{ id: 'select', label: 'Seleccionar y mover', key: 'V', icon: 'mouse-pointer-2' }, { id: 'ping', label: 'Señalar', key: 'P', icon: 'crosshair' }] },
    { tools: [{ id: 'ruler', label: 'Medir', key: 'R', icon: 'ruler' }, { id: 'draw', label: 'Dibujar', key: 'D', icon: 'pencil' }] },
    { dm: true, label: 'Solo DM', tools: [{ id: 'fog', label: 'Niebla de guerra', key: 'F', icon: 'cloud-fog' }, { id: 'text', label: 'Texto en el mapa', key: 'T', icon: 'type' }] },
  ];

  const toolBtn = (t) => h(`button.tool${app.tool === t.id ? '.on' : ''}`, {
    title: `${t.label} (${t.key})`, 'aria-label': t.label, 'aria-pressed': String(app.tool === t.id),
    onclick: () => app.setTool(t.id),
  }, icon(t.icon, 20), h('kbd.tool-key', t.key));

  const render = () => {
    fill(bar,
      ...GROUPS.filter((g) => !g.dm || app.isDM).map((g) => h(`div.tool-group${g.dm ? '.secret' : ''}`, { role: 'group', 'aria-label': g.label || undefined }, g.tools.map(toolBtn))),
      h('div.spacer'),
      h('button.tool', { title: 'Encuadrar el mapa', 'aria-label': 'Encuadrar el mapa', onclick: () => app.board.fitContent() }, icon('maximize', 20)),
    );
    renderOptions();
  };

  // Las opciones aparecen como una pestaña que sale de la herramienta activa.
  const positionOptions = () => {
    const btn = bar.querySelector('.tool.on');
    if (!btn || opts.hidden) return;
    const wrap = $('#board-wrap').getBoundingClientRect();
    const r = btn.getBoundingClientRect();
    const top = r.top - wrap.top + r.height / 2 - opts.offsetHeight / 2;
    opts.style.top = `${Math.max(8, Math.min(top, wrap.height - opts.offsetHeight - 8))}px`;
    opts.style.setProperty('--notch', `${Math.max(12, r.top - wrap.top + r.height / 2 - Math.max(8, top))}px`);
  };
  window.addEventListener('resize', positionOptions);

  const seg = (items, current, onPick) => h('div.seg', { role: 'group' }, items.map(([value, label, ic]) => h(`button${current === value ? '.on' : ''}`, {
    title: label, 'aria-pressed': String(current === value), onclick: () => onPick(value),
  }, ic ? icon(ic, 16) : null, ic ? h('span.sr', label) : label)));

  const toggle = (label, checked, onChange, extraClass = '') => h(`label.check${extraClass}`, h('input', { type: 'checkbox', checked, onchange: (e) => onChange(e.target.checked) }), h('span', label));

  function renderOptions() {
    const t = app.tool;
    const o = app.toolOpts;
    let content = null;
    if (t === 'ruler') {
      content = [h('span.opt-label', 'Forma'), seg([['line', 'Línea'], ['circle', 'Círculo'], ['cone', 'Cono']], o.ruler.shape, (v) => { o.ruler.shape = v; renderOptions(); })];
    } else if (t === 'draw') {
      const d = o.draw;
      content = [
        seg([['path', 'Trazo libre', 'spline'], ['line', 'Línea', 'slash'], ['arrow', 'Flecha', 'move-right'], ['rect', 'Rectángulo', 'square'], ['ellipse', 'Elipse', 'circle']], d.erase ? null : d.shape, (v) => { d.shape = v; d.erase = false; app.board.refreshInteractivity(); renderOptions(); }),
        h('div.swatches', COLORS.map((c) => h(`button.swatch${d.color === c ? '.on' : ''}`, { style: { '--c': c }, title: c, 'aria-label': `Color ${c}`, onclick: () => { d.color = c; d.erase = false; app.board.refreshInteractivity(); renderOptions(); } }))),
        seg([[3, 'Fino'], [6, 'Medio'], [14, 'Grueso']], d.width, (v) => { d.width = v; renderOptions(); }),
        toggle('Relleno', d.fill, (v) => { d.fill = v; }),
        h(`button.btn.small${d.erase ? '.on' : ''}`, { onclick: () => { d.erase = !d.erase; app.board.refreshInteractivity(); renderOptions(); } }, icon('eraser', 15), d.erase ? 'Borrando: toca un trazo' : 'Borrar trazos'),
        h('button.btn.small.ghost', { onclick: () => app.send('drawings:clear', { sceneId: app.viewSceneId, scope: 'mine' }) }, 'Borrar los míos'),
        app.isDM ? h('button.btn.small.ghost.danger', { onclick: () => app.send('drawings:clear', { sceneId: app.viewSceneId, scope: 'all' }) }, 'Borrar todos') : null,
      ];
    } else if (t === 'fog') {
      const f = o.fog;
      const fog = app.scene()?.fog;
      content = [
        seg([['reveal', 'Revelar'], ['hide', 'Ocultar']], f.mode, (v) => { f.mode = v; f.erase = false; renderOptions(); }),
        seg([['rect', 'Rectángulo', 'square'], ['ellipse', 'Elipse', 'circle'], ['poly', 'Polígono (doble clic o Intro para cerrar)', 'pentagon'], ['brush', 'Pincel', 'brush']], f.erase ? null : f.shape, (v) => { f.shape = v; f.erase = false; app.tools.cancel(); renderOptions(); }),
        f.shape === 'brush' ? seg([[0.5, '½ casilla'], [1, '1 casilla'], [3, '3 casillas']], f.brush, (v) => { f.brush = v; renderOptions(); }) : null,
        h(`button.btn.small${f.erase ? '.on' : ''}`, { onclick: () => { f.erase = !f.erase; renderOptions(); } }, icon('eraser', 15), f.erase ? 'Toca una forma para quitarla' : 'Quitar forma'),
        toggle('Ajustar al grid', f.snap, (v) => { f.snap = v; }),
        h('span.opt-sep'),
        toggle('Cubrir todo', !!fog?.fillAll, (v) => app.send('fog:update', { sceneId: app.viewSceneId, patch: { fillAll: v } })),
        toggle('Niebla activa', !!fog?.enabled, (v) => app.send('fog:update', { sceneId: app.viewSceneId, patch: { enabled: v } })),
        h('button.btn.small.ghost', {
          title: 'Quitar la última forma',
          onclick: () => { const last = fog?.shapes.at(-1); if (last) { fog.shapes.pop(); app.board.renderFog(); app.send('fog:remove', { sceneId: app.viewSceneId, ids: [last.id] }); } },
        }, icon('undo-2', 15), 'Deshacer'),
        h('button.btn.small.ghost.danger', { onclick: () => app.send('fog:update', { sceneId: app.viewSceneId, patch: { clear: true } }) }, 'Vaciar'),
      ];
    } else if (t === 'text') {
      content = [h('span.opt-label', 'Haz clic donde quieras el texto'), toggle('Nota solo para el DM', o.text.hidden, (v) => { o.text.hidden = v; }, '.secret')];
    } else if (t === 'ping') {
      content = [h('span.opt-label', 'Haz clic para señalar un punto a todos. Con la herramienta de selección, doble clic en el vacío hace lo mismo.')];
    }
    opts.hidden = !content;
    opts.classList.toggle('secret', t === 'fog' || t === 'text');
    fill(opts, ...(content || []).flat().filter(Boolean));
    requestAnimationFrame(positionOptions);
  }

  app.on('tool', render);
  app.on('init', render);
  app.on('fog', () => app.tool === 'fog' && renderOptions());
  app.on('viewScene', () => app.tool === 'fog' && renderOptions());
}

// ---------- Barra lateral ----------
function buildSidebar(app) {
  const side = $('#sidebar');
  const tabs = h('div.tabs', { role: 'tablist', 'aria-label': 'Paneles' });
  const panelHost = h('div.panel-host');
  const panels = [
    createChatPanel(app),
    createDicePanel(app),
    createMusicPanel(app),
    createHandoutsPanel(app),
    createInitiativePanel(app),
    createScenesPanel(app),
    createLibraryPanel(app),
    createNarrativePanel(app),
    createSettingsPanel(app),
  ];
  let current = localStorage.getItem('hoguera:panel') || 'chat';
  let wide = localStorage.getItem('hoguera:wide') === '1';

  const visible = () => panels.filter((p) => !p.dmOnly || app.isDM);

  const render = () => {
    if (!visible().some((p) => p.id === current)) current = 'chat';
    const tab = (p) => h(`button.tab${p.id === current ? '.on' : ''}${p.dmOnly ? '.secret' : ''}`, {
        role: 'tab', 'aria-selected': String(p.id === current), title: p.label, 'aria-label': p.label,
        onclick: () => {
          // Pulsar la pestaña abierta pliega el panel para ganar espacio de mapa.
          if (current === p.id && !side.classList.contains('collapsed')) side.classList.add('collapsed');
          else side.classList.remove('collapsed');
          current = p.id;
          localStorage.setItem('hoguera:panel', current);
          render();
        },
      }, icon(p.icon, 19), p.badge?.() ? h('span.badge', p.badge()) : null);
    const shared = visible().filter((p) => !p.dmOnly && p.id !== 'settings');
    const secret = visible().filter((p) => p.dmOnly);
    const settings = visible().find((p) => p.id === 'settings');
    fill(tabs,
      h('div.tab-group', shared.map(tab)),
      secret.length ? h('div.tab-group.secret', { 'aria-label': 'Solo DM' }, secret.map(tab)) : null,
      h('div.spacer'),
      settings ? tab(settings) : null,
      h('button.tab', { title: wide ? 'Estrechar panel' : 'Ensanchar panel', onclick: () => { wide = !wide; localStorage.setItem('hoguera:wide', wide ? '1' : '0'); side.classList.toggle('wide', wide); render(); } }, icon(wide ? 'panel-right-close' : 'panel-right-open', 19)),
    );
    for (const p of panels) p.el.hidden = p.id !== current;
    const p = panels.find((x) => x.id === current);
    p?.onShow?.();
  };

  for (const p of panels) panelHost.append(p.el);
  side.classList.toggle('wide', wide);
  fill(side, tabs, panelHost);
  app.on('init', render);
  app.on('tabs', render);
  app.openPanel = (id) => { current = id; side.classList.remove('collapsed'); render(); };
  app.isPanelOpen = (id) => current === id && !side.classList.contains('collapsed') && !document.hidden;
}

// ---------- Escena vacía: indica el siguiente paso ----------
function buildEmptyState(app) {
  const box = $('#board-empty');
  const render = () => {
    const scene = app.scene();
    const visible = scene ? scene.items.filter((i) => !i.hidden || (app.isDM && !app.previewPlayer)) : [];
    box.hidden = visible.length > 0;
    if (!box.hidden) {
      fill(box, app.isDM && !app.previewPlayer
        ? [h('p.empty-title', 'Escena vacía'), h('p.empty-text', 'Suelta aquí un mapa o elige uno de la biblioteca.'), h('button.btn.primary', { onclick: () => app.openPanel('library') }, icon('image', 16), 'Abrir la biblioteca')]
        : [h('p.empty-title', 'El DM está preparando la escena'), h('p.empty-text', 'En cuanto ponga el mapa, aparecerá aquí.')]);
    }
  };
  for (const evt of ['init', 'items', 'viewScene', 'scenes', 'preview']) app.on(evt, render);
}

// ---------- Visor de documentos (lo que el DM enseña) ----------
function buildViewer(app) {
  const host = $('#viewer');
  let openedByShowing = false;

  const close = () => { fill(host); host.hidden = true; openedByShowing = false; };

  function contentFor(handout, page = 1) {
    const url = fileUrl(app.cid, handout.file);
    if (handout.kind === 'image') return zoomableImage(url, handout.title);
    if (handout.kind === 'pdf') return h('iframe.pdf-frame', { src: `${url}#page=${page}`, title: handout.title });
    return h('div.handout-text.prose', { html: md(handout.text) });
  }

  app.openHandout = (handout, page) => {
    openedByShowing = false;
    host.hidden = false;
    fill(host, h('div.viewer-card', { role: 'dialog', 'aria-label': handout.title },
      h('div.viewer-head', h('h2', handout.title), h('button.icon-btn', { onclick: close, title: 'Cerrar', 'aria-label': 'Cerrar' }, icon('x'))),
      h(`div.viewer-body.${handout.kind}`, contentFor(handout, page))));
  };

  // Banner del DM: qué está enseñando ahora mismo.
  const banner = h('div.showing-banner', { hidden: true });
  document.body.append(banner);

  app.on('showing', (s) => {
    if (app.isDM) {
      banner.hidden = !s;
      if (!s) return;
      const h0 = s.handoutId ? app.s.handouts.find((x) => x.id === s.handoutId) : null;
      const who = s.to === 'all' ? 'todos' : s.to.join(', ');
      fill(banner, 
        icon('monitor-play', 16),
        h('span', `Enseñando a ${who}: `, h('strong', h0?.title || s.title || 'texto')),
        h0?.kind === 'pdf' ? h('span.page-ctl', h('button.icon-btn', { title: 'Página anterior', onclick: () => app.send('handout:page', { page: Math.max(1, (s.page || 1) - 1) }) }, icon('chevron-left', 16)), h('span', `pág. ${s.page || 1}`), h('button.icon-btn', { title: 'Página siguiente', onclick: () => app.send('handout:page', { page: (s.page || 1) + 1 }) }, icon('chevron-right', 16))) : null,
        h('button.btn.small', { onclick: () => app.send('handout:hide') }, 'Dejar de enseñar'),
      );
      return;
    }
    if (!s) { if (openedByShowing) close(); return; }
    host.hidden = false;
    openedByShowing = true;
    if (s.handout) {
      fill(host, h('div.viewer-card', { role: 'dialog', 'aria-label': s.handout.title },
        h('div.viewer-head', h('h2', s.handout.title), h('span.muted.small', 'Te lo enseña el DM'), h('button.icon-btn', { onclick: close, title: 'Cerrar', 'aria-label': 'Cerrar' }, icon('x'))),
        h(`div.viewer-body.${s.handout.kind}`, contentFor(s.handout, s.page))));
    } else {
      fill(host, h('div.viewer-card.narration', { role: 'dialog', 'aria-label': s.title || 'Narración' },
        h('div.viewer-head', h('h2', s.title || ''), h('button.icon-btn', { onclick: close, title: 'Cerrar', 'aria-label': 'Cerrar' }, icon('x'))),
        h('div.viewer-body.text', h('div.handout-text.prose.read-aloud', { html: md(s.text) }))));
    }
  });
  host.hidden = true;
}

function zoomableImage(url, alt) {
  const img = h('img', { src: url, alt, draggable: false });
  const wrap = h('div.zoom-wrap', img);
  let scale = 1, x = 0, y = 0, drag = null;
  const apply = () => { img.style.transform = `translate(${x}px, ${y}px) scale(${scale})`; };
  wrap.addEventListener('wheel', (e) => { e.preventDefault(); scale = Math.min(8, Math.max(0.5, scale * Math.exp(-e.deltaY * 0.0015))); apply(); }, { passive: false });
  wrap.addEventListener('pointerdown', (e) => { drag = { sx: e.clientX - x, sy: e.clientY - y }; wrap.setPointerCapture(e.pointerId); });
  wrap.addEventListener('pointermove', (e) => { if (!drag) return; x = e.clientX - drag.sx; y = e.clientY - drag.sy; apply(); });
  wrap.addEventListener('pointerup', () => { drag = null; });
  wrap.addEventListener('dblclick', () => { scale = 1; x = 0; y = 0; apply(); });
  return wrap;
}

// ---------- Desbloqueo de audio ----------
function buildAudioUnlock(app) {
  const pill = h('button.audio-pill', { hidden: true, onclick: () => { app.audio.unlock(); pill.hidden = true; } }, icon('volume-2', 16), 'Activar sonido de la mesa');
  document.body.append(pill);
  const anyPlaying = () => Object.values(app.s?.audio?.channels || {}).some((c) => c.playing);
  const check = () => { pill.hidden = app.audio?.unlocked || !anyPlaying(); };
  app.on('audio', check);
  app.on('init', check);
  app.on('audio:unlocked', check);
  const once = () => {
    if (!app.audio) return;
    app.audio.unlock();
    document.removeEventListener('pointerdown', once, true);
    document.removeEventListener('keydown', once, true);
  };
  document.addEventListener('pointerdown', once, true);
  document.addEventListener('keydown', once, true);
}
