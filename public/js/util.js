// Utilidades de interfaz: creación de nodos, markdown seguro, diálogos y avisos.
import { ICONS } from './icons.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));

// h('button.btn.primary', { onclick }, 'Texto', icon('plus'))
export function h(tag, attrs, ...children) {
  const [name, ...classes] = tag.split('.');
  const node = document.createElement(name || 'div');
  if (classes.length) node.className = classes.join(' ');
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    children.unshift(attrs);
    attrs = null;
  }
  let deferredValue;
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className += (node.className ? ' ' : '') + v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [prop, val] of Object.entries(v)) {
        if (prop.startsWith('--')) node.style.setProperty(prop, val);
        else node.style[prop] = val;
      }
    }
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'value') deferredValue = v;
    else if (k in node && typeof v !== 'string') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  append(node, children);
  if (deferredValue !== undefined) node.value = deferredValue; // tras añadir <option>s
  return node;
}

// Como replaceChildren, pero ignorando null/false/undefined (replaceChildren escribiría "null").
export function fill(node, ...children) {
  node.replaceChildren();
  append(node, children);
  return node;
}

function append(node, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function icon(name, size = 18) {
  const span = document.createElement('span');
  span.className = 'ico';
  span.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  return span;
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Markdown mínimo y seguro: primero se escapa todo el HTML, después se aplica formato.
export function md(text) {
  const inline = (s) => escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/(^|\W)_([^_\n]+)_(?=\W|$)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let list = null;
  let para = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`); list = null; } };
  for (const line of lines) {
    let m;
    if (!line.trim()) { flushPara(); flushList(); continue; }
    if ((m = /^(#{1,4})\s+(.*)$/.exec(line))) { flushPara(); flushList(); const n = m[1].length + 1; out.push(`<h${n}>${inline(m[2])}</h${n}>`); continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flushPara(); flushList(); out.push('<hr>'); continue; }
    if ((m = /^>\s?(.*)$/.exec(line))) { flushPara(); flushList(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); continue; }
    if ((m = /^\s*[-*•]\s+(.*)$/.exec(line))) { flushPara(); if (!list || list.tag !== 'ul') { flushList(); list = { tag: 'ul', items: [] }; } list.items.push(m[1]); continue; }
    if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) { flushPara(); if (!list || list.tag !== 'ol') { flushList(); list = { tag: 'ol', items: [] }; } list.items.push(m[1]); continue; }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return out.join('');
}

export function debounce(fn, ms) {
  let t;
  const d = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  d.flush = (...args) => { clearTimeout(t); fn(...args); };
  return d;
}

export function throttle(fn, ms) {
  let last = 0, timer = null, lastArgs = null;
  return (...args) => {
    lastArgs = args;
    const now = performance.now();
    if (now - last >= ms) { last = now; fn(...args); }
    else if (!timer) {
      timer = setTimeout(() => { timer = null; last = performance.now(); fn(...lastArgs); }, ms - (now - last));
    }
  };
}

export function fmtTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtDate(ts) {
  return new Date(ts).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function fmtSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ---------- Avisos ----------
export function toast(text, type = 'info', ms = 3500) {
  let box = $('#toasts');
  if (!box) { box = h('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.append(box); }
  const t = h(`div.toast.${type}`, { role: type === 'error' ? 'alert' : 'status' }, text);
  box.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
}

// ---------- Diálogos ----------
export function modal({ title, body, actions = [], wide = false, onClose, className = '' }) {
  const prev = document.activeElement;
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); onClose?.(); prev?.focus?.(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const footer = actions.length ? h('div.modal-actions', actions.map((a) => h(`button.btn${a.primary ? '.primary' : ''}${a.danger ? '.danger' : ''}`, {
    type: a.submit ? 'submit' : 'button',
    onclick: async (e) => { if (a.submit) return; const r = await a.onClick?.(e); if (r !== false) close(); },
  }, a.label))) : null;
  const dialog = h(`div.modal${wide ? '.wide' : ''}${className ? '.' + className : ''}`, { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div.modal-head', h('h2', title), h('button.icon-btn', { onclick: close, title: 'Cerrar', 'aria-label': 'Cerrar' }, icon('x'))),
    h('div.modal-body', body),
    footer);
  const overlay = h('div.overlay', { onmousedown: (e) => { if (e.target === overlay) close(); } }, dialog);
  document.body.append(overlay);
  document.addEventListener('keydown', onKey);
  setTimeout(() => (dialog.querySelector('[autofocus], input, textarea, select, .btn.primary') || dialog).focus(), 30);
  return { close, dialog };
}

export function confirmBox(text, { okLabel = 'Aceptar', danger = false, title = 'Confirmar' } = {}) {
  return new Promise((resolve) => {
    let result = false;
    modal({
      title,
      body: h('p', text),
      actions: [
        { label: 'Cancelar', onClick: () => { result = false; } },
        { label: okLabel, primary: !danger, danger, onClick: () => { result = true; } },
      ],
      onClose: () => resolve(result),
    });
  });
}

export function promptBox(title, { value = '', multiline = false, placeholder = '', okLabel = 'Aceptar', label = '' } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const input = multiline
      ? h('textarea.input', { rows: 6, placeholder, value })
      : h('input.input', { type: 'text', placeholder, value });
    input.value = value;
    const submit = () => { result = input.value; m.close(); };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
    });
    const m = modal({
      title,
      body: h('label.field', label ? h('span', label) : null, input),
      actions: [{ label: 'Cancelar' }, { label: okLabel, primary: true, onClick: () => { result = input.value; } }],
      onClose: () => resolve(result),
    });
  });
}

// Menú contextual sencillo.
export function contextMenu(x, y, items) {
  document.querySelector('.ctx-menu')?.remove();
  const menu = h('div.ctx-menu', { role: 'menu', style: { left: `${x}px`, top: `${y}px` } },
    items.filter(Boolean).map((it) => it === '-' ? h('hr') : h(`button${it.danger ? '.danger' : ''}`, {
      role: 'menuitem',
      onclick: () => { menu.remove(); it.onClick(); },
    }, it.icon ? icon(it.icon, 16) : null, h('span', it.label), it.hint ? h('kbd', it.hint) : null)));
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  if (r.right > innerWidth) menu.style.left = `${innerWidth - r.width - 8}px`;
  if (r.bottom > innerHeight) menu.style.top = `${innerHeight - r.height - 8}px`;
  const off = (e) => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('pointerdown', off, true); } };
  setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
}

export function fileUrl(cid, file) {
  return file ? `/files/${encodeURIComponent(cid)}/${encodeURIComponent(file)}` : null;
}

// Quita tildes y mayúsculas para buscar ("ciénaga" encuentra "cienaga").
export function normalize(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

// Desplegable con buscador: escribe para filtrar, flechas para moverte, Intro para elegir.
// items: [{ id, label, hint?, icon? }]
export function searchPicker({ items, placeholder = 'Buscar…', onPick, emptyText = 'Nada coincide con la búsqueda', label }) {
  const listId = `picker-${Math.random().toString(36).slice(2, 8)}`;
  const input = h('input.input', {
    type: 'search', placeholder, role: 'combobox', 'aria-expanded': 'false', 'aria-controls': listId,
    'aria-autocomplete': 'list', 'aria-label': label || placeholder, autocomplete: 'off',
  });
  const list = h('ul.picker-list', { id: listId, role: 'listbox', hidden: true });
  let shown = [];
  let active = 0;

  const open = () => { list.hidden = false; input.setAttribute('aria-expanded', 'true'); render(); };
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); };
  const pick = (item) => { if (!item) return; input.value = ''; close(); input.blur(); onPick(item); };

  function render() {
    const q = normalize(input.value.trim());
    shown = items.filter((i) => !q || normalize(`${i.label} ${i.hint || ''}`).includes(q)).slice(0, 80);
    active = Math.min(active, Math.max(0, shown.length - 1));
    fill(list, ...(shown.length
      ? shown.map((item, i) => h(`li.picker-item${i === active ? '.active' : ''}`, {
        role: 'option', 'aria-selected': String(i === active),
        onmousedown: (e) => { e.preventDefault(); pick(item); },
        onmousemove: () => { if (active !== i) { active = i; render(); } },
      }, item.icon ? icon(item.icon, 14) : null, h('span.picker-label', item.label), item.hint ? h('span.picker-hint', item.hint) : null))
      : [h('li.picker-empty', items.length ? emptyText : 'La biblioteca no tiene nada que añadir')]));
    list.children[active]?.scrollIntoView?.({ block: 'nearest' });
  }

  input.addEventListener('focus', open);
  input.addEventListener('input', () => { active = 0; open(); });
  input.addEventListener('blur', () => setTimeout(close, 120));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) open(); else { active = Math.min(shown.length - 1, active + 1); render(); } }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); render(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(shown[active]); }
    else if (e.key === 'Escape') { if (!list.hidden) { e.stopPropagation(); close(); } }
  });
  return h('div.picker', input, list);
}

// Repintar un panel mientras alguien tiene pulsado un botón suyo se come el clic
// (el botón desaparece entre pulsar y soltar). Esto espera a que se suelte.
export function safeRender(el, fn) {
  let pressed = false;
  let pending = false;
  el.addEventListener('pointerdown', () => { pressed = true; }, true);
  const release = () => {
    if (!pressed) return;
    pressed = false;
    if (pending) { pending = false; setTimeout(fn, 0); }
  };
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
  return () => { if (pressed) { pending = true; return; } fn(); };
}
