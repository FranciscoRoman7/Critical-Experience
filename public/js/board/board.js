// El lienzo: capas de Konva, objetos del tablero, niebla, pings y reglas.
/* global Konva */
import { drawGrid, snapCenter, cellBox, distanceCells, formatDistance } from './grid.js';
import { fileUrl, throttle } from '../util.js';

const SECRET = '#a98bf0'; // tinta secreta: lo que solo ve el DM
const EMBER = '#f4b04a';
const INK = '#141823';

export class Board {
  constructor(container, app) {
    this.app = app;
    this.container = container;
    this.stage = new Konva.Stage({ container, width: container.clientWidth || 800, height: container.clientHeight || 600 });
    this.lBelow = new Konva.Layer();
    this.lTokens = new Konva.Layer();
    this.lFog = new Konva.Layer({ listening: false });
    this.lUI = new Konva.Layer();
    this.groups = {
      map: new Konva.Group(), prop: new Konva.Group(), drawing: new Konva.Group(),
      token: new Konva.Group(), text: new Konva.Group(),
    };
    this.gridShape = new Konva.Shape({ listening: false, perfectDrawEnabled: false, sceneFunc: (ctx) => this.drawGridFn(ctx) });
    this.lBelow.add(this.groups.map, this.gridShape, this.groups.prop, this.groups.drawing);
    this.lTokens.add(this.groups.token, this.groups.text);
    this.stage.add(this.lBelow, this.lTokens, this.lFog, this.lUI);

    this.transformer = new Konva.Transformer({
      rotationSnaps: [0, 45, 90, 135, 180, 225, 270, 315], rotationSnapTolerance: 6,
      anchorSize: 10, anchorCornerRadius: 2, anchorStroke: EMBER, anchorFill: INK,
      borderStroke: EMBER, borderDash: [4, 3], keepRatio: true, ignoreStroke: true,
      enabledAnchors: ['top-left', 'top-right', 'bottom-left', 'bottom-right'],
    });
    this.lUI.add(this.transformer);
    this.turnMarker = new Konva.Circle({ stroke: EMBER, strokeWidth: 4, dash: [10, 6], listening: false, visible: false });
    this.lUI.add(this.turnMarker);

    this.nodes = new Map();
    this.scene = null;
    this.images = new Map();
    this.remoteRulers = new Map();
    this.selectedId = null;
    this.turnItemId = null;

    this.setupViewControls();
    new ResizeObserver(() => this.resize()).observe(container);
  }

  // ---------- Vista: zoom, desplazamiento, ajuste ----------
  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.stage.size({ width: w, height: h });
    this.stage.batchDraw();
  }

  get scale() { return this.stage.scaleX(); }

  viewBounds() {
    const s = this.scale;
    return { minX: -this.stage.x() / s, minY: -this.stage.y() / s, maxX: (this.stage.width() - this.stage.x()) / s, maxY: (this.stage.height() - this.stage.y()) / s };
  }

  drawGridFn(ctx) {
    if (!this.scene) return;
    drawGrid(ctx._context, this.scene.grid, this.viewBounds(), this.scale);
  }

  pointer() { return this.stage.getRelativePointerPosition() || { x: 0, y: 0 }; }

  setupViewControls() {
    const stage = this.stage;
    stage.on('wheel', (e) => {
      e.evt.preventDefault();
      const old = this.scale;
      const p = stage.getPointerPosition();
      if (!p) return;
      const k = e.evt.ctrlKey ? 0.01 : 0.0015;
      const next = Math.min(8, Math.max(0.04, old * Math.exp(-e.evt.deltaY * k)));
      const mp = { x: (p.x - stage.x()) / old, y: (p.y - stage.y()) / old };
      stage.scale({ x: next, y: next });
      stage.position({ x: p.x - mp.x * next, y: p.y - mp.y * next });
      this.onView();
    });
    stage.on('dragmove', (e) => { if (e.target === stage) this.onView(); });

    // Desplazar con botón central o con la barra espaciadora pulsada.
    this.spaceDown = false;
    let panning = null;
    stage.on('pointerdown', (e) => {
      if (e.evt.button === 1 || (this.spaceDown && e.evt.button === 0)) {
        e.evt.preventDefault();
        e.cancelBubble = true;
        panning = { x: e.evt.clientX, y: e.evt.clientY, sx: stage.x(), sy: stage.y() };
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (!panning) return;
      stage.position({ x: panning.sx + e.clientX - panning.x, y: panning.sy + e.clientY - panning.y });
      this.onView();
    });
    window.addEventListener('pointerup', () => { panning = null; });
    this.isPanning = () => !!panning;

    // Pellizco con dos dedos (tabletas y móviles).
    let pinch = null;
    const content = stage.content;
    content.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 2) return;
      e.preventDefault();
      const [a, b] = e.touches;
      const rect = content.getBoundingClientRect();
      const center = { x: (a.clientX + b.clientX) / 2 - rect.left, y: (a.clientY + b.clientY) / 2 - rect.top };
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (!pinch) { pinch = { dist, center, scale: this.scale, pos: stage.position(), draggable: stage.draggable() }; stage.draggable(false); stage.stopDrag(); return; }
      const next = Math.min(8, Math.max(0.04, pinch.scale * (dist / pinch.dist)));
      const world = { x: (pinch.center.x - pinch.pos.x) / pinch.scale, y: (pinch.center.y - pinch.pos.y) / pinch.scale };
      stage.scale({ x: next, y: next });
      stage.position({ x: center.x - world.x * next, y: center.y - world.y * next });
      this.onView();
    }, { passive: false });
    content.addEventListener('touchend', () => { if (pinch) { stage.draggable(pinch.draggable); pinch = null; } });
  }

  onView() {
    this.stage.batchDraw();
    this.app.emit('view');
  }

  getViewCenter() {
    const s = this.scale;
    return { cx: (this.stage.width() / 2 - this.stage.x()) / s, cy: (this.stage.height() / 2 - this.stage.y()) / s, scale: s };
  }

  centerOn({ cx, cy, scale }, animate = true) {
    this.resize();
    const s = scale || this.scale;
    const target = { x: this.stage.width() / 2 - cx * s, y: this.stage.height() / 2 - cy * s, scaleX: s, scaleY: s };
    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.stage.setAttrs(target);
      this.onView();
      return;
    }
    new Konva.Tween({ node: this.stage, duration: 0.45, easing: Konva.Easings.EaseInOut, ...target, onUpdate: () => this.app.emit('view'), onFinish: () => this.onView() }).play();
  }

  fitContent() {
    this.resize();
    const items = this.scene?.items.filter((i) => this.isRendered(i)) || [];
    const maps = items.filter((i) => i.layer === 'map');
    const list = maps.length ? maps : items;
    if (!list.length) { this.centerOn({ cx: 0, cy: 0, scale: 1 }); return; }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const i of list) {
      const n = this.nodes.get(i.id);
      if (!n) continue;
      const r = n.getClientRect({ relativeTo: this.stage });
      minX = Math.min(minX, r.x); minY = Math.min(minY, r.y);
      maxX = Math.max(maxX, r.x + r.width); maxY = Math.max(maxY, r.y + r.height);
    }
    if (!Number.isFinite(minX)) return;
    const pad = 40;
    const scale = Math.min(4, Math.max(0.05, Math.min((this.stage.width() - pad * 2) / (maxX - minX || 1), (this.stage.height() - pad * 2) / (maxY - minY || 1))));
    this.centerOn({ cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, scale });
  }

  // ---------- Escena ----------
  loadScene(scene, { keepView = false } = {}) {
    this.scene = scene;
    this.clearItems();
    this.container.style.background = scene?.bg || '#2b3140';
    if (!scene) { this.stage.batchDraw(); return; }
    for (const item of scene.items) this.addItem(item);
    this.renderFog();
    this.clearRulers();
    if (!keepView) requestAnimationFrame(() => requestAnimationFrame(() => this.fitContent()));
    this.stage.batchDraw();
  }

  refreshSceneLook() {
    if (!this.scene) return;
    this.container.style.background = this.scene.bg;
    this.lBelow.batchDraw();
  }

  clearItems() {
    this.transformer.nodes([]);
    for (const n of this.nodes.values()) n.destroy();
    this.nodes.clear();
  }

  // ¿Se dibuja este objeto en esta pantalla?
  isRendered(item) {
    if (!item.hidden) return true;
    return this.app.isDM && !this.app.previewPlayer;
  }

  rerenderAll() {
    if (!this.scene) return;
    const keepSel = this.selectedId;
    this.clearItems();
    for (const item of this.scene.items) this.addItem(item);
    this.renderFog();
    this.setSelection(keepSel);
  }

  // ---------- Objetos ----------
  loadImage(url, onLoad) {
    let entry = this.images.get(url);
    if (!entry) {
      const img = new window.Image();
      entry = { img, waiters: [] };
      img.onload = () => { for (const w of entry.waiters.splice(0)) w(img); };
      img.onerror = () => { entry.failed = true; };
      img.src = url;
      this.images.set(url, entry);
    }
    if (entry.img.complete && entry.img.naturalWidth) onLoad(entry.img, true);
    else entry.waiters.push(onLoad);
    return entry.img;
  }

  layerOfItem(item) { return ['token', 'text'].includes(item.layer) ? this.lTokens : this.lBelow; }

  addItem(item) {
    if (this.nodes.has(item.id)) this.removeNode(item.id);
    if (!this.isRendered(item)) return;
    const node = this.buildNode(item);
    if (!node) return;
    (this.groups[item.layer] || this.groups.token).add(node);
    this.nodes.set(item.id, node);
    this.wireNode(node, item);
    this.layerOfItem(item).batchDraw();
    if (item.id === this.turnItemId) this.updateTurnMarker();
  }

  buildNode(item) {
    if (item.kind === 'image') return this.buildImage(item);
    if (item.kind === 'drawing') return this.buildDrawing(item);
    if (item.kind === 'text') return this.buildText(item);
    return null;
  }

  buildImage(item) {
    const g = new Konva.Group({ x: item.x, y: item.y, rotation: item.rotation, offsetX: item.w / 2, offsetY: item.h / 2 });
    const img = new Konva.Image({ width: item.w, height: item.h, perfectDrawEnabled: false });
    if (item.flipX) { img.scaleX(-1); img.x(item.w); }
    const placeholder = new Konva.Rect({ width: item.w, height: item.h, fill: 'rgba(233,223,200,0.08)', stroke: 'rgba(233,223,200,0.25)', strokeWidth: 2, dash: [8, 6] });
    g.add(placeholder, img);
    const url = fileUrl(this.app.cid, item.src);
    this.loadImage(url, (el, sync) => {
      img.image(el);
      placeholder.destroy();
      if (!sync) this.layerOfItem(item).batchDraw();
    });
    if (item.layer === 'token' && item.ring) {
      const sw = Math.max(3, Math.min(item.w, item.h) * 0.06);
      g.add(new Konva.Circle({ x: item.w / 2, y: item.h / 2, radius: Math.min(item.w, item.h) / 2 - sw / 2, stroke: item.ring, strokeWidth: sw, listening: false }));
    }
    if (item.label && item.showLabel !== false && item.layer === 'token') {
      const fontSize = Math.max(11, Math.min(item.w * 0.2, 28));
      const label = new Konva.Label({ x: item.w / 2, y: item.h + 3, listening: false });
      label.add(new Konva.Tag({ fill: 'rgba(20,24,35,0.86)', cornerRadius: 3 }));
      label.add(new Konva.Text({ text: item.label, fontSize, fontFamily: 'Alegreya Sans, sans-serif', fill: '#e9dfc8', padding: 3 }));
      label.offsetX(label.width() / 2);
      g.add(label);
    }
    if (item.hidden) this.markHidden(g, item.w, item.h);
    return g;
  }

  buildDrawing(item) {
    const g = new Konva.Group({ x: item.x, y: item.y, opacity: item.opacity ?? 1 });
    const p = item.points || [];
    const common = { stroke: item.stroke, strokeWidth: item.strokeWidth, lineCap: 'round', lineJoin: 'round', hitStrokeWidth: Math.max(14, item.strokeWidth + 10), perfectDrawEnabled: false };
    let shape;
    if (item.shape === 'path') shape = new Konva.Line({ ...common, points: p, tension: 0.35 });
    else if (item.shape === 'line') shape = new Konva.Line({ ...common, points: p.slice(0, 4) });
    else if (item.shape === 'arrow') shape = new Konva.Arrow({ ...common, points: p.slice(0, 4), fill: item.stroke, pointerLength: item.strokeWidth * 3 + 6, pointerWidth: item.strokeWidth * 3 + 6 });
    else if (item.shape === 'rect') {
      const [x1, y1, x2, y2] = p;
      shape = new Konva.Rect({ ...common, x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1), fill: item.fill || undefined, fillEnabled: !!item.fill, lineCap: 'butt' });
    } else if (item.shape === 'ellipse') {
      const [x1, y1, x2, y2] = p;
      shape = new Konva.Ellipse({ ...common, x: (x1 + x2) / 2, y: (y1 + y2) / 2, radiusX: Math.abs(x2 - x1) / 2, radiusY: Math.abs(y2 - y1) / 2, fill: item.fill || undefined, fillEnabled: !!item.fill });
    }
    if (!shape) return null;
    g.add(shape);
    if (item.hidden) g.opacity(0.5);
    return g;
  }

  buildText(item) {
    const g = new Konva.Group({ x: item.x, y: item.y, rotation: item.rotation });
    const text = new Konva.Text({
      text: item.text, fontSize: item.fontSize, fill: item.color, fontFamily: 'Alegreya, Georgia, serif',
      padding: item.bg || item.hidden ? item.fontSize * 0.35 : 0, align: item.align || 'left', lineHeight: 1.25,
    });
    const bgColor = item.hidden ? 'rgba(169,139,240,0.16)' : item.bg;
    if (bgColor) g.add(new Konva.Rect({ width: text.width(), height: text.height(), fill: bgColor, cornerRadius: 4, stroke: item.hidden ? SECRET : undefined, strokeWidth: item.hidden ? 1.5 : 0, dash: item.hidden ? [6, 4] : undefined }));
    g.add(text);
    return g;
  }

  markHidden(g, w, h) {
    g.opacity(0.55);
    g.add(new Konva.Rect({ x: -3, y: -3, width: w + 6, height: h + 6, stroke: SECRET, strokeWidth: 2, dash: [8, 5], cornerRadius: 4, listening: false, strokeScaleEnabled: false }));
  }

  wireNode(node, item) {
    node.setAttr('itemId', item.id);
    node.draggable(this.app.tool === 'select' && this.app.canMove(item));
    const sendLive = throttle((x, y) => this.app.moveItem(item.id, { x, y }, true), 70);
    node.on('dragstart', () => {
      if (this.app.tool !== 'select') { node.stopDrag(); return; }
      this.app.select(item.id);
    });
    node.on('dragmove', () => { sendLive(node.x(), node.y()); if (item.id === this.turnItemId) this.updateTurnMarker(); });
    node.on('dragend', (e) => {
      let { x, y } = node.position();
      const grid = this.scene?.grid;
      if (item.kind === 'image' && item.layer === 'token' && grid?.snap && !e.evt?.altKey) {
        const cb = cellBox(grid);
        const snapped = snapCenter(grid, x, y, Math.max(0.5, Math.round((item.w / cb.w) * 2) / 2), Math.max(0.5, Math.round((item.h / cb.h) * 2) / 2));
        x = snapped.x; y = snapped.y;
        node.position({ x, y });
        this.layerOfItem(item).batchDraw();
      }
      setTimeout(() => this.app.moveItem(item.id, { x, y }, false), 80);
      if (item.id === this.turnItemId) this.updateTurnMarker();
    });
    node.on('click tap', (e) => {
      if (this.app.tool !== 'select' || e.evt.button === 2) return;
      e.cancelBubble = true;
      this.app.select(item.id);
    });
    node.on('dblclick dbltap', (e) => {
      if (this.app.tool !== 'select') return;
      e.cancelBubble = true;
      this.app.emit('item:dblclick', item);
    });
    node.on('contextmenu', (e) => {
      e.evt.preventDefault();
      e.cancelBubble = true;
      this.app.select(item.id);
      this.app.emit('item:contextmenu', { item, x: e.evt.clientX, y: e.evt.clientY });
    });
    node.on('transformend', () => {
      const sx = Math.abs(node.scaleX()), sy = Math.abs(node.scaleY());
      node.scale({ x: 1, y: 1 });
      const patch = { x: node.x(), y: node.y(), rotation: Math.round(node.rotation() * 10) / 10 };
      if (item.kind === 'image') { patch.w = Math.max(4, item.w * sx); patch.h = Math.max(4, item.h * sy); }
      if (item.kind === 'text') patch.fontSize = Math.max(6, Math.round(item.fontSize * sy));
      this.app.updateItem(item.id, patch);
    });
  }

  updateItem(item, patch, live) {
    const node = this.nodes.get(item.id);
    const onlyMove = patch && Object.keys(patch).every((k) => k === 'x' || k === 'y');
    if (node && onlyMove) {
      if (node.isDragging()) return;
      if (live) node.position({ x: item.x, y: item.y });
      else node.to({ x: item.x, y: item.y, duration: 0.12 });
      this.layerOfItem(item).batchDraw();
      if (item.id === this.turnItemId) setTimeout(() => this.updateTurnMarker(), 130);
      return;
    }
    // Cualquier otro cambio: se reconstruye el nodo manteniendo su posición en el orden.
    const parent = node?.getParent();
    const index = node ? node.zIndex() : null;
    const targetGroup = this.groups[item.layer] || this.groups.token;
    this.removeNode(item.id);
    if (!this.isRendered(item)) { this.lBelow.batchDraw(); this.lTokens.batchDraw(); return; }
    const fresh = this.buildNode(item);
    if (!fresh) return;
    targetGroup.add(fresh);
    if (parent === targetGroup && index !== null) fresh.zIndex(Math.min(index, targetGroup.children.length - 1));
    this.nodes.set(item.id, fresh);
    this.wireNode(fresh, item);
    if (this.selectedId === item.id) this.setSelection(item.id);
    this.lBelow.batchDraw();
    this.lTokens.batchDraw();
    if (item.id === this.turnItemId) this.updateTurnMarker();
  }

  removeNode(id) {
    const n = this.nodes.get(id);
    if (!n) return;
    if (this.transformer.nodes().includes(n)) this.transformer.nodes([]);
    n.destroy();
    this.nodes.delete(id);
  }

  removeItems(ids) {
    for (const id of ids) this.removeNode(id);
    if (ids.includes(this.selectedId)) this.selectedId = null;
    this.lBelow.batchDraw();
    this.lTokens.batchDraw();
    this.lUI.batchDraw();
    this.updateTurnMarker();
  }

  applyOrder(order) {
    for (const id of order) this.nodes.get(id)?.moveToTop();
    this.lBelow.batchDraw();
    this.lTokens.batchDraw();
  }

  refreshInteractivity() {
    const select = this.app.tool === 'select';
    this.stage.draggable(select);
    for (const item of this.scene?.items || []) {
      const n = this.nodes.get(item.id);
      if (n) n.draggable(select && this.app.canMove(item));
    }
    const erasing = this.app.tool === 'draw' && this.app.toolOpts.draw.erase;
    this.lTokens.listening(select);
    this.lBelow.listening(select || erasing);
    this.stage.container().dataset.tool = this.app.tool;
  }

  // ---------- Selección ----------
  setSelection(id) {
    this.selectedId = id;
    const node = id ? this.nodes.get(id) : null;
    const item = id ? this.scene?.items.find((i) => i.id === id) : null;
    if (!node || !item) { this.transformer.nodes([]); this.lUI.batchDraw(); return; }
    const canTransform = this.app.isDM && !item.locked && item.kind !== 'drawing';
    this.transformer.setAttrs({
      resizeEnabled: canTransform,
      rotateEnabled: canTransform,
      keepRatio: item.kind !== 'text',
      borderStroke: item.hidden ? SECRET : EMBER,
      anchorStroke: item.hidden ? SECRET : EMBER,
    });
    this.transformer.nodes([node]);
    this.lUI.batchDraw();
  }

  // ---------- Iniciativa: marca del turno ----------
  setTurnItem(itemId) {
    this.turnItemId = itemId;
    this.updateTurnMarker();
  }

  updateTurnMarker() {
    const item = this.turnItemId && this.scene?.items.find((i) => i.id === this.turnItemId);
    const node = item && this.nodes.get(item.id);
    if (!node) { this.turnMarker.visible(false); this.lUI.batchDraw(); return; }
    const r = Math.max(item.w, item.h) / 2 + 10;
    this.turnMarker.setAttrs({ x: node.x(), y: node.y(), radius: r, strokeWidth: Math.max(3, r * 0.07), visible: true });
    this.lUI.batchDraw();
  }

  // ---------- Niebla ----------
  renderFog() {
    const L = this.lFog;
    L.destroyChildren();
    const fog = this.scene?.fog;
    if (!fog || !fog.enabled) { L.visible(false); L.batchDraw(); return; }
    L.visible(true);
    if (fog.fillAll) L.add(new Konva.Rect({ x: -2e5, y: -2e5, width: 4e5, height: 4e5, fill: fog.color, listening: false }));
    for (const s of fog.shapes) { const n = this.fogNode(s, fog.color); if (n) L.add(n); }
    this.applyFogOpacity();
    L.batchDraw();
  }

  applyFogOpacity() {
    const dmView = this.app.isDM && !this.app.previewPlayer;
    const canvas = this.lFog.getNativeCanvasElement();
    canvas.style.opacity = dmView ? String(this.app.s?.settings?.dmFogOpacity ?? 0.45) : '1';
  }

  fogNode(s, color) {
    const op = s.mode === 'reveal' ? 'destination-out' : 'source-over';
    const base = { listening: false, globalCompositeOperation: op, perfectDrawEnabled: false };
    if (s.type === 'rect') return new Konva.Rect({ ...base, x: Math.min(s.x, s.x + s.w), y: Math.min(s.y, s.y + s.h), width: Math.abs(s.w), height: Math.abs(s.h), fill: color });
    if (s.type === 'ellipse') return new Konva.Ellipse({ ...base, x: s.x + s.w / 2, y: s.y + s.h / 2, radiusX: Math.abs(s.w / 2), radiusY: Math.abs(s.h / 2), fill: color });
    if (s.type === 'poly') return new Konva.Line({ ...base, points: s.points, closed: true, fill: color });
    if (s.type === 'stroke') return new Konva.Line({ ...base, points: s.points, stroke: color, strokeWidth: s.strokeWidth, lineCap: 'round', lineJoin: 'round' });
    return null;
  }

  addFog(shape) { const n = this.fogNode(shape, this.scene.fog.color); if (n) { this.lFog.add(n); this.lFog.batchDraw(); } }

  // Busca la forma de niebla bajo un punto (de arriba abajo), para poder borrarla.
  fogShapeAt(x, y) {
    const shapes = this.scene?.fog.shapes || [];
    for (let i = shapes.length - 1; i >= 0; i--) {
      const s = shapes[i];
      if (s.type === 'rect' && x >= Math.min(s.x, s.x + s.w) && x <= Math.max(s.x, s.x + s.w) && y >= Math.min(s.y, s.y + s.h) && y <= Math.max(s.y, s.y + s.h)) return s;
      if (s.type === 'ellipse') {
        const rx = Math.abs(s.w / 2), ry = Math.abs(s.h / 2);
        const cx = s.x + s.w / 2, cy = s.y + s.h / 2;
        if (rx && ry && ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) return s;
      }
      if (s.type === 'poly' && pointInPoly(x, y, s.points)) return s;
      if (s.type === 'stroke' && distToPolyline(x, y, s.points) <= s.strokeWidth / 2) return s;
    }
    return null;
  }

  // ---------- Pings ----------
  ping(x, y, color = EMBER, name = '') {
    const s = this.scale;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (let i = 0; i < 2; i++) {
      const ring = new Konva.Circle({ x, y, radius: 8 / s, stroke: color, strokeWidth: 4 / s, listening: false, opacity: 1 });
      this.lUI.add(ring);
      const tween = new Konva.Tween({ node: ring, duration: reduce ? 1.2 : 1.1, radius: 70 / s, opacity: 0, easing: Konva.Easings.EaseOut, onFinish: () => ring.destroy() });
      setTimeout(() => tween.play(), i * 280);
    }
    if (name) {
      const label = new Konva.Text({ x: x + 12 / s, y: y - 26 / s, text: name, fontSize: 14 / s, fontFamily: 'Alegreya Sans, sans-serif', fill: color, listening: false });
      this.lUI.add(label);
      setTimeout(() => new Konva.Tween({ node: label, duration: 0.4, opacity: 0, onFinish: () => label.destroy() }).play(), 1300);
    }
    this.lUI.batchDraw();
  }

  // ---------- Reglas (propias y de otros) ----------
  rulerGroup(data, color) {
    const s = this.scale;
    const g = new Konva.Group({ listening: false });
    const [x1, y1, x2, y2] = data.points;
    const len = Math.hypot(x2 - x1, y2 - y1);
    const fill = color + '33';
    if (data.shape === 'circle') g.add(new Konva.Circle({ x: x1, y: y1, radius: len, fill, stroke: color, strokeWidth: 2 / s }));
    if (data.shape === 'cone') {
      const ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
      g.add(new Konva.Wedge({ x: x1, y: y1, radius: len, angle: 53.13, rotation: ang - 26.565, fill, stroke: color, strokeWidth: 2 / s }));
    }
    g.add(new Konva.Line({ points: [x1, y1, x2, y2], stroke: color, strokeWidth: 3 / s, dash: [10 / s, 6 / s], lineCap: 'round' }));
    g.add(new Konva.Circle({ x: x1, y: y1, radius: 5 / s, fill: color }));
    g.add(new Konva.Circle({ x: x2, y: y2, radius: 5 / s, fill: color }));
    const label = new Konva.Label({ x: x2 + 12 / s, y: y2 - 12 / s });
    label.add(new Konva.Tag({ fill: 'rgba(20,24,35,0.92)', cornerRadius: 4 / s, stroke: color, strokeWidth: 1 / s }));
    label.add(new Konva.Text({ text: data.text, fontSize: 16 / s, padding: 6 / s, fill: '#e9dfc8', fontFamily: 'Alegreya Sans, sans-serif', fontStyle: '500' }));
    g.add(label);
    return g;
  }

  measure(shape, p1, p2) {
    const grid = this.scene?.grid;
    const cells = distanceCells(grid, p1, p2);
    const text = formatDistance(grid, cells);
    return shape === 'circle' ? `radio ${text}` : text;
  }

  setRuler(key, data, color) {
    this.remoteRulers.get(key)?.destroy();
    this.remoteRulers.delete(key);
    if (data && data.points?.length >= 4) {
      const g = this.rulerGroup(data, color || EMBER);
      this.lUI.add(g);
      this.remoteRulers.set(key, g);
    }
    this.lUI.batchDraw();
  }

  clearRulers() {
    for (const g of this.remoteRulers.values()) g.destroy();
    this.remoteRulers.clear();
    this.lUI.batchDraw();
  }

  // ---------- Previsualizaciones temporales de herramientas ----------
  setPreview(node) {
    this.preview?.destroy();
    this.preview = node;
    if (node) this.lUI.add(node);
    this.lUI.batchDraw();
  }

  itemIdAtPointer() {
    const pos = this.stage.getPointerPosition();
    if (!pos) return null;
    let shape = this.stage.getIntersection(pos);
    while (shape && !shape.getAttr('itemId')) shape = shape.getParent();
    return shape ? shape.getAttr('itemId') : null;
  }
}

function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToPolyline(x, y, pts) {
  let best = Infinity;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const [ax, ay, bx, by] = [pts[i], pts[i + 1], pts[i + 2], pts[i + 3]];
    const dx = bx - ax, dy = by - ay;
    const t = dx || dy ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))) : 0;
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  if (pts.length === 2) best = Math.hypot(x - pts[0], y - pts[1]);
  return best;
}
