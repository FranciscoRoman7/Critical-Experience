// Herramientas del tablero: seleccionar, regla, dibujo, niebla, texto y ping.
/* global Konva */
import { snapPoint } from './grid.js';
import { uid, throttle, promptBox, toast } from '../util.js';

export function attachTools(app, board) {
  const stage = board.stage;
  let active = null; // gesto en curso

  const world = () => board.pointer();
  const scene = () => board.scene;
  const isPrimary = (e) => (e.evt.button ?? 0) === 0 && !board.spaceDown;

  const sendRuler = throttle((data) => app.send('ruler', { sceneId: scene()?.id, ruler: data }), 60);

  stage.on('pointerdown', (e) => {
    if (!scene() || !isPrimary(e) || board.isPanning()) return;
    const tool = app.tool;
    const p = world();
    if (tool === 'select') {
      if (e.target === stage || !e.target.getParent() || e.target.getLayer() === board.lFog) app.select(null);
      return;
    }
    if (tool === 'ping') { doPing(p); return; }
    if (tool === 'ruler') return startRuler(p);
    if (tool === 'draw') return app.toolOpts.draw.erase ? eraseAt() : startDraw(p);
    if (tool === 'fog' && app.isDM) return fogDown(p, e);
    if (tool === 'text' && app.isDM) return placeText(p);
  });

  stage.on('pointermove', () => {
    if (!active) return;
    active.move(world());
  });

  const finish = () => {
    if (!active) return;
    const a = active;
    if (a.kind !== 'poly') active = null;
    a.up?.(world());
  };
  stage.on('pointerup pointercancel', finish);
  window.addEventListener('pointerup', () => { if (active && active.kind !== 'poly') finish(); });

  stage.on('dblclick dbltap', () => { if (active?.kind === 'poly') active.close(); });

  // Doble clic en vacío con la herramienta de selección: ping rápido.
  stage.on('dblclick', (e) => {
    if (app.tool === 'select' && e.target === stage) doPing(world());
  });

  // ---------- Ping ----------
  function doPing(p) {
    if (!app.isDM && !app.s.settings.permissions.ping) return toast('El DM ha desactivado los pings', 'info');
    board.ping(p.x, p.y, app.me.color, '');
    app.send('ping', { sceneId: scene().id, x: p.x, y: p.y });
  }

  // ---------- Regla ----------
  function startRuler(p0) {
    if (!app.isDM && !app.s.settings.permissions.ruler) return toast('El DM ha desactivado la regla', 'info');
    const grid = scene().grid;
    const snap = (p) => (grid.snap && grid.measurement !== 'euclidean' ? snapPoint(grid, p.x, p.y) : p);
    const start = snap(p0);
    const shape = app.toolOpts.ruler.shape;
    const build = (end) => ({ shape, points: [start.x, start.y, end.x, end.y], text: board.measure(shape, start, end) });
    active = {
      kind: 'ruler',
      move(p) {
        const data = build(snap(p));
        board.setRuler('me', data, app.me.color);
        sendRuler(data);
      },
      up() {
        setTimeout(() => {
          board.setRuler('me', null);
          app.send('ruler', { sceneId: scene()?.id, ruler: null });
        }, 1400);
      },
    };
    active.move(p0);
  }

  // ---------- Dibujo ----------
  function drawingStyle() {
    const o = app.toolOpts.draw;
    return { stroke: o.color, strokeWidth: o.width, fill: o.fill && (o.shape === 'rect' || o.shape === 'ellipse') ? o.color + '40' : null };
  }

  function startDraw(p0) {
    if (!app.isDM && !app.s.settings.permissions.draw) return toast('El DM ha desactivado el dibujo para jugadores', 'info');
    const o = app.toolOpts.draw;
    const style = drawingStyle();
    const points = [p0.x, p0.y];
    const minStep = 2 / board.scale;
    const preview = (pts) => {
      const item = { kind: 'drawing', shape: o.shape, points: pts, x: 0, y: 0, ...style, opacity: 1 };
      const node = board.buildDrawing(item);
      node.listening(false);
      board.setPreview(node);
    };
    active = {
      kind: 'draw',
      move(p) {
        if (o.shape === 'path') {
          const lx = points[points.length - 2], ly = points[points.length - 1];
          if (Math.hypot(p.x - lx, p.y - ly) < minStep) return;
          points.push(p.x, p.y);
          preview(points);
        } else {
          preview([points[0], points[1], p.x, p.y]);
        }
      },
      up(p) {
        board.setPreview(null);
        const pts = o.shape === 'path' ? points : [points[0], points[1], p.x, p.y];
        const tiny = o.shape === 'path' ? pts.length < 4 : Math.hypot(pts[2] - pts[0], pts[3] - pts[1]) < 4 / board.scale;
        if (tiny) return;
        app.addItem({
          id: uid(), kind: 'drawing', layer: 'drawing', shape: o.shape, points: pts.map((v) => Math.round(v * 10) / 10),
          x: 0, y: 0, ...style, opacity: 1, owner: app.me.name, hidden: false, locked: false,
        });
      },
    };
  }

  function eraseAt() {
    const id = board.itemIdAtPointer();
    const item = id && scene().items.find((i) => i.id === id);
    if (!item || item.kind !== 'drawing') return;
    if (!app.isDM && item.owner !== app.me.name) return toast('Solo puedes borrar tus propios dibujos', 'info');
    app.removeItems([id]);
  }

  // ---------- Niebla ----------
  function fogPreviewStyle(mode) {
    return mode === 'reveal'
      ? { stroke: '#f4b04a', strokeWidth: 2 / board.scale, dash: [8 / board.scale, 5 / board.scale], fill: 'rgba(244,176,74,0.08)' }
      : { fill: 'rgba(14,17,24,0.6)', stroke: '#a98bf0', strokeWidth: 1.5 / board.scale };
  }

  function commitFog(shape) {
    const s = { id: uid(), mode: app.toolOpts.fog.mode, ...shape };
    scene().fog.shapes.push(s);
    board.renderFog();
    app.send('fog:add', { sceneId: scene().id, shape: s });
    app.emit('fog');
  }

  function fogDown(p0) {
    const o = app.toolOpts.fog;
    if (o.erase) {
      const s = board.fogShapeAt(p0.x, p0.y);
      if (!s) return toast('Ahí no hay ninguna forma de niebla', 'info', 1800);
      scene().fog.shapes = scene().fog.shapes.filter((x) => x !== s);
      board.renderFog();
      app.send('fog:remove', { sceneId: scene().id, ids: [s.id] });
      return;
    }
    const style = fogPreviewStyle(o.mode);
    const grid = scene().grid;
    const snap = (p) => (o.snap && grid.type === 'square' ? { x: grid.offsetX + Math.round((p.x - grid.offsetX) / grid.size) * grid.size, y: grid.offsetY + Math.round((p.y - grid.offsetY) / grid.size) * grid.size } : p);

    if (o.shape === 'rect' || o.shape === 'ellipse') {
      const a = snap(p0);
      active = {
        kind: 'fog',
        move(p) {
          const b = snap(p);
          const node = o.shape === 'rect'
            ? new Konva.Rect({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y), ...style, listening: false })
            : new Konva.Ellipse({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, radiusX: Math.abs(b.x - a.x) / 2, radiusY: Math.abs(b.y - a.y) / 2, ...style, listening: false });
          board.setPreview(node);
        },
        up(p) {
          board.setPreview(null);
          const b = snap(p);
          if (Math.abs(b.x - a.x) < 3 || Math.abs(b.y - a.y) < 3) return;
          commitFog({ type: o.shape, x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y });
        },
      };
      return;
    }

    if (o.shape === 'brush') {
      const width = o.brush * (grid.size || 70);
      const pts = [p0.x, p0.y];
      const draw = () => board.setPreview(new Konva.Line({ points: pts.length === 2 ? [...pts, pts[0] + 0.1, pts[1]] : pts, stroke: o.mode === 'reveal' ? 'rgba(244,176,74,0.35)' : 'rgba(14,17,24,0.6)', strokeWidth: width, lineCap: 'round', lineJoin: 'round', listening: false }));
      draw();
      active = {
        kind: 'fog',
        move(p) {
          const lx = pts[pts.length - 2], ly = pts[pts.length - 1];
          if (Math.hypot(p.x - lx, p.y - ly) < width / 8) return;
          pts.push(p.x, p.y);
          draw();
        },
        up() {
          board.setPreview(null);
          if (pts.length === 2) pts.push(pts[0] + 0.1, pts[1]);
          commitFog({ type: 'stroke', points: pts.map((v) => Math.round(v * 10) / 10), strokeWidth: width });
        },
      };
      return;
    }

    // Polígono: clic para añadir vértices; doble clic, Intro o clic en el primer punto para cerrar.
    if (o.shape === 'poly') {
      if (active?.kind === 'poly') { active.add(snap(p0)); return; }
      const pts = [];
      const draw = (cursor) => {
        const all = cursor ? [...pts, cursor.x, cursor.y] : pts;
        const g = new Konva.Group({ listening: false });
        g.add(new Konva.Line({ points: all, closed: pts.length >= 4, ...style }));
        if (pts.length) g.add(new Konva.Circle({ x: pts[0], y: pts[1], radius: 6 / board.scale, fill: '#a98bf0' }));
        board.setPreview(g);
      };
      active = {
        kind: 'poly',
        add(p) {
          if (pts.length >= 6 && Math.hypot(p.x - pts[0], p.y - pts[1]) < 10 / board.scale) return this.close();
          pts.push(p.x, p.y);
          draw();
        },
        move(p) { draw(snap(p)); },
        up() {},
        close() {
          board.setPreview(null);
          active = null;
          if (pts.length >= 6) commitFog({ type: 'poly', points: pts.map((v) => Math.round(v * 10) / 10) });
        },
        cancel() { board.setPreview(null); active = null; },
      };
      active.add(snap(p0));
    }
  }

  // ---------- Texto (solo DM) ----------
  async function placeText(p) {
    const text = await promptBox('Texto en el mapa', { multiline: true, placeholder: 'Nombre de una sala, una nota…', okLabel: 'Colocar', label: 'Ctrl+Intro para colocar' });
    if (!text || !text.trim()) return;
    app.addItem({
      id: uid(), kind: 'text', layer: 'text', text: text.trim(), x: p.x, y: p.y,
      fontSize: Math.round((scene().grid.size || 70) * 0.4), color: '#e9dfc8', bg: null,
      hidden: app.toolOpts.text.hidden, locked: false, rotation: 0,
    });
  }

  return {
    cancel() {
      if (active?.cancel) active.cancel();
      board.setPreview(null);
      active = null;
    },
    closePoly() { if (active?.kind === 'poly') active.close(); },
  };
}
