// Ventana flotante para un panel (dados, iniciativa…): se separa del panel lateral, se arrastra,
// cambia de tamaño, tiene modo compacto y minimizado, y cada jugador la deja donde quiere
// (se recuerda en su navegador). Se mueven los mismos nodos, así no se pierde el estado.
import { h, icon, fill } from '../util.js';

// noun: el nombre con su artículo para los textos («los dados», «la iniciativa»).
export function createFloating({
  app, panelId, el, header, nodes, key, title, noun, headIcon, awayArt, awayText,
  size = { w: 380, h: 560 }, compactTitles = ['Modo compacto', 'Ver todo'], onModeChange,
}) {
  const defaults = { floating: false, x: null, y: null, w: size.w, h: size.h, mode: 'full' };
  const prefs = (() => { try { return { ...defaults, ...JSON.parse(localStorage.getItem(key) || '{}') }; } catch { return { ...defaults }; } })();
  const save = () => { try { localStorage.setItem(key, JSON.stringify(prefs)); } catch { /* sin almacenamiento */ } };
  let floating = false;
  let lastFullMode = prefs.mode === 'min' ? 'full' : prefs.mode;

  const chip = h('span.float-last');
  const badge = h('span.float-badge', { hidden: true });
  const compactBtn = h('button.icon-btn', { type: 'button', onclick: () => setMode(prefs.mode === 'full' ? 'compact' : 'full') });
  const minBtn = h('button.icon-btn', { type: 'button', title: 'Minimizar', 'aria-label': `Minimizar ${noun}`, onclick: () => setMode('min') }, icon('minus', 16));
  const dockBtn = h('button.icon-btn', { type: 'button', title: 'Devolver al panel lateral', 'aria-label': `Devolver ${noun} al panel lateral`, onclick: () => dock(true) }, icon('panel-right-open', 16));
  const winHead = h('div.float-head', { title: 'Arrastra para mover (o usa las flechas)', tabindex: '0', role: 'group', 'aria-label': `Barra de la ventana de ${noun}: flechas para moverla` },
    h('span.float-grip', icon('grip-horizontal', 14)), icon(headIcon, 17), h('strong', title), badge, chip, h('span.spacer'), compactBtn, minBtn, dockBtn);
  const winBody = h('div.float-body');
  // data-own-keys: las teclas pulsadas aquí no activan los atajos del tablero.
  const win = h('section.float-win', { id: `${panelId}-float`, 'aria-label': title, 'data-own-keys': '', hidden: true }, winHead, winBody);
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
    compactBtn.title = prefs.mode === 'full' ? compactTitles[0] : compactTitles[1];
    compactBtn.setAttribute('aria-label', compactBtn.title);
    fill(compactBtn, icon(prefs.mode === 'full' ? 'list-collapse' : 'history', 16));
  }
  function setMode(mode) {
    if (mode !== 'min') lastFullMode = mode;
    prefs.mode = mode;
    applySize();
    place(prefs.x ?? 0, prefs.y ?? 0);
    save();
    onModeChange?.(mode);
  }
  const awayBox = h('div.dice-away',
    awayArt,
    h('p', awayText),
    h('div.dice-away-actions',
      h('button.btn', { type: 'button', onclick: show }, icon('scan-eye', 15), 'Mostrar la ventana'),
      h('button.btn.ghost', { type: 'button', onclick: () => dock(true) }, icon('panel-right-open', 15), 'Devolver aquí')));
  function show() {
    if (prefs.mode === 'min') setMode(lastFullMode);
    win.classList.remove('flash');
    void win.offsetWidth;
    win.classList.add('flash');
  }

  const undockBtn = h('button.icon-btn.undock', { type: 'button', title: `Sacar ${noun} a una ventana que puedes mover`, 'aria-label': `Sacar ${noun} a una ventana`, onclick: undock }, icon('picture-in-picture-2', 16));
  header.append(undockBtn);

  function undock() {
    if (floating) return;
    floating = true;
    prefs.floating = true;
    winBody.append(...nodes);
    fill(el, header, awayBox);
    undockBtn.hidden = true;
    win.hidden = false;
    applySize();
    const r = win.getBoundingClientRect();
    place(prefs.x ?? 72, prefs.y ?? innerHeight - r.height - 24);
    save();
    onModeChange?.(prefs.mode);
  }
  function dock(open) {
    if (!floating) return;
    floating = false;
    prefs.floating = false;
    win.hidden = true;
    fill(el, header, ...nodes);
    undockBtn.hidden = false;
    save();
    if (open) app.openPanel(panelId);
    onModeChange?.('docked');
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
      save();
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
    if (d) { e.preventDefault(); place((prefs.x ?? 0) + d[0], (prefs.y ?? 0) + d[1]); save(); }
    else if ((e.key === 'Enter' || e.key === ' ') && prefs.mode === 'min') { e.preventDefault(); setMode(lastFullMode); }
  });
  // El tamaño elegido con la esquina se recuerda (solo en modo completo).
  let sizeTimer = null;
  new ResizeObserver(() => {
    if (!floating || prefs.mode !== 'full' || win.classList.contains('dragging')) return;
    clearTimeout(sizeTimer);
    sizeTimer = setTimeout(() => { prefs.w = Math.round(win.offsetWidth); prefs.h = Math.round(win.offsetHeight); save(); }, 200);
  }).observe(win);
  window.addEventListener('resize', () => { if (floating) place(prefs.x ?? 0, prefs.y ?? 0); });

  let restored = false;
  return {
    win, undock, dock, show,
    // Al arrancar, vuelve a sacarla si así la dejó el jugador.
    restore() { if (!restored) { restored = true; if (prefs.floating) undock(); } },
    isFloating: () => floating,
    mode: () => prefs.mode,
    // ¿Se ve el contenido ahora mismo? (ventana abierta o panel lateral abierto)
    visible: () => (floating ? prefs.mode !== 'min' : app.isPanelOpen(panelId)),
    setChip(text, tip = '') { chip.textContent = text; chip.title = tip; },
    setBadge(n) { badge.hidden = !n; badge.textContent = n ? String(Math.min(n, 99)) : ''; },
  };
}
