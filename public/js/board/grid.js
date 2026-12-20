// Matemáticas del grid: celdas, ajuste (snap), distancias y dibujado.
// Tipos: square, hex-pointy (hex con punta arriba), hex-flat (hex con lado arriba),
// iso (isométrico 30°), dimetric (2:1, estilo videojuego) y none.
// Funciones puras: se pueden probar con Node sin navegador.

const SQRT3 = Math.sqrt(3);

export function isHex(g) { return g.type === 'hex-pointy' || g.type === 'hex-flat'; }
export function isIso(g) { return g.type === 'iso' || g.type === 'dimetric'; }
function isoH(g) { return g.type === 'iso' ? g.size / SQRT3 : g.size / 2; }

function hexRound(q, r) {
  let x = q, z = r, y = -x - z;
  let rx = Math.round(x), ry = Math.round(y), rz = Math.round(z);
  const dx = Math.abs(rx - x), dy = Math.abs(ry - y), dz = Math.abs(rz - z);
  if (dx > dy && dx > dz) rx = -ry - rz;
  else if (dy > dz) ry = -rx - rz;
  else rz = -rx - ry;
  return { a: rx + 0, b: rz + 0 }; // "+ 0" convierte -0 en 0
}

// Coordenadas continuas del grid (para iso y hex).
function isoUV(g, x, y) {
  const W2 = g.size / 2, H2 = isoH(g) / 2;
  const X = x - g.offsetX, Y = y - g.offsetY;
  return { u: (X / W2 + Y / H2) / 2, v: (Y / H2 - X / W2) / 2 };
}

function hexFrac(g, x, y) {
  const R = g.size / SQRT3;
  const X = x - g.offsetX, Y = y - g.offsetY;
  if (g.type === 'hex-pointy') return { q: ((SQRT3 / 3) * X - Y / 3) / R, r: ((2 / 3) * Y) / R };
  return { q: ((2 / 3) * X) / R, r: (-X / 3 + (SQRT3 / 3) * Y) / R };
}

export function cellAt(g, x, y) {
  if (isHex(g)) { const { q, r } = hexFrac(g, x, y); return hexRound(q, r); }
  if (isIso(g)) { const { u, v } = isoUV(g, x, y); return { a: Math.floor(u), b: Math.floor(v) }; }
  return { a: Math.floor((x - g.offsetX) / g.size), b: Math.floor((y - g.offsetY) / g.size) };
}

export function cellCenter(g, a, b) {
  if (isHex(g)) {
    const R = g.size / SQRT3;
    if (g.type === 'hex-pointy') return { x: g.offsetX + R * (SQRT3 * a + (SQRT3 / 2) * b), y: g.offsetY + R * 1.5 * b };
    return { x: g.offsetX + R * 1.5 * a, y: g.offsetY + R * ((SQRT3 / 2) * a + SQRT3 * b) };
  }
  if (isIso(g)) {
    const W2 = g.size / 2, H2 = isoH(g) / 2;
    return { x: g.offsetX + (a - b) * W2, y: g.offsetY + (a + b + 1) * H2 };
  }
  return { x: g.offsetX + (a + 0.5) * g.size, y: g.offsetY + (b + 0.5) * g.size };
}

// Ajusta el centro de un objeto de wCells×hCells casillas al grid.
export function snapCenter(g, x, y, wCells = 1, hCells = 1) {
  if (!g || g.type === 'none') return { x, y };
  if (isHex(g) || isIso(g) || wCells < 1 || hCells < 1) {
    const c = cellAt(g, x, y);
    return cellCenter(g, c.a, c.b);
  }
  const s = g.size;
  const snapAxis = (v, o, n) => {
    const tl = v - (n * s) / 2;
    return o + Math.round((tl - o) / s) * s + (n * s) / 2;
  };
  return { x: snapAxis(x, g.offsetX, Math.round(wCells)), y: snapAxis(y, g.offsetY, Math.round(hCells)) };
}

// Ajusta un punto suelto (regla, dibujo) al centro de su casilla.
export function snapPoint(g, x, y) {
  if (!g || g.type === 'none') return { x, y };
  const c = cellAt(g, x, y);
  return cellCenter(g, c.a, c.b);
}

// Distancia en casillas entre dos puntos del mundo.
export function distanceCells(g, p1, p2) {
  if (!g || g.type === 'none' || g.measurement === 'euclidean') {
    if (isIso(g)) {
      const a = isoUV(g, p1.x, p1.y), b = isoUV(g, p2.x, p2.y);
      return Math.hypot(b.u - a.u, b.v - a.v);
    }
    const size = g && g.size ? g.size : 70;
    return Math.hypot(p2.x - p1.x, p2.y - p1.y) / size;
  }
  const c1 = cellAt(g, p1.x, p1.y), c2 = cellAt(g, p2.x, p2.y);
  if (isHex(g)) {
    const dq = c2.a - c1.a, dr = c2.b - c1.b;
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
  }
  const dx = Math.abs(c2.a - c1.a), dy = Math.abs(c2.b - c1.b);
  const max = Math.max(dx, dy), min = Math.min(dx, dy);
  switch (g.measurement) {
    case 'chebyshev': return max;
    case 'manhattan': return dx + dy;
    case 'alternating': return max + Math.floor(min / 2);
    default: return max;
  }
}

export function formatDistance(g, cells) {
  const scale = g && g.scale ? g.scale : 5;
  const unit = g && g.unit ? g.unit : 'ft';
  const value = cells * scale;
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} ${unit}`;
}

// Tamaño de una casilla en píxeles del mundo (ancho, alto) para dimensionar fichas.
export function cellBox(g) {
  if (!g || g.type === 'none') return { w: g?.size || 70, h: g?.size || 70 };
  if (isHex(g)) return { w: g.size, h: g.size };
  if (isIso(g)) return { w: g.size, h: g.size }; // las fichas en iso son "de pie"
  return { w: g.size, h: g.size };
}

// Dibuja el grid visible. ctx es un CanvasRenderingContext2D ya transformado al mundo.
export function drawGrid(ctx, g, bounds, scale) {
  if (!g || g.type === 'none') return;
  if (g.size * scale < 6) return; // demasiado alejado: no se dibuja para no saturar
  const { minX, minY, maxX, maxY } = bounds;
  ctx.save();
  ctx.strokeStyle = g.color;
  ctx.globalAlpha = g.opacity;
  ctx.lineWidth = g.lineWidth / scale;
  if (g.style === 'dashed') ctx.setLineDash([8 / scale, 6 / scale]);
  if (g.style === 'dotted') { ctx.setLineDash([0.01, 7 / scale]); ctx.lineCap = 'round'; ctx.lineWidth = (g.lineWidth * 2.2) / scale; }
  ctx.beginPath();

  if (g.type === 'square') {
    const s = g.size;
    const x0 = g.offsetX + Math.floor((minX - g.offsetX) / s) * s;
    const y0 = g.offsetY + Math.floor((minY - g.offsetY) / s) * s;
    for (let x = x0; x <= maxX; x += s) { ctx.moveTo(x, minY); ctx.lineTo(x, maxY); }
    for (let y = y0; y <= maxY; y += s) { ctx.moveTo(minX, y); ctx.lineTo(maxX, y); }
  } else if (isHex(g)) {
    const R = g.size / SQRT3;
    const pointy = g.type === 'hex-pointy';
    const corners = [];
    for (let i = 0; i < 6; i++) {
      const ang = ((60 * i - (pointy ? 30 : 0)) * Math.PI) / 180;
      corners.push([R * Math.cos(ang), R * Math.sin(ang)]);
    }
    const drawHex = (cx, cy) => {
      ctx.moveTo(cx + corners[0][0], cy + corners[0][1]);
      for (let i = 1; i < 6; i++) ctx.lineTo(cx + corners[i][0], cy + corners[i][1]);
      ctx.closePath();
    };
    if (pointy) {
      const rMin = Math.floor((minY - g.offsetY) / (1.5 * R)) - 1;
      const rMax = Math.ceil((maxY - g.offsetY) / (1.5 * R)) + 1;
      for (let r = rMin; r <= rMax; r++) {
        const qMin = Math.floor((minX - g.offsetX) / (SQRT3 * R) - r / 2) - 1;
        const qMax = Math.ceil((maxX - g.offsetX) / (SQRT3 * R) - r / 2) + 1;
        for (let q = qMin; q <= qMax; q++) { const c = cellCenter(g, q, r); drawHex(c.x, c.y); }
      }
    } else {
      const qMin = Math.floor((minX - g.offsetX) / (1.5 * R)) - 1;
      const qMax = Math.ceil((maxX - g.offsetX) / (1.5 * R)) + 1;
      for (let q = qMin; q <= qMax; q++) {
        const rMin = Math.floor((minY - g.offsetY) / (SQRT3 * R) - q / 2) - 1;
        const rMax = Math.ceil((maxY - g.offsetY) / (SQRT3 * R) - q / 2) + 1;
        for (let r = rMin; r <= rMax; r++) { const c = cellCenter(g, q, r); drawHex(c.x, c.y); }
      }
    }
  } else if (isIso(g)) {
    const W2 = g.size / 2, H2 = isoH(g) / 2;
    const pts = [isoUV(g, minX, minY), isoUV(g, maxX, minY), isoUV(g, minX, maxY), isoUV(g, maxX, maxY)];
    const uMin = Math.floor(Math.min(...pts.map((p) => p.u))) - 1, uMax = Math.ceil(Math.max(...pts.map((p) => p.u))) + 1;
    const vMin = Math.floor(Math.min(...pts.map((p) => p.v))) - 1, vMax = Math.ceil(Math.max(...pts.map((p) => p.v))) + 1;
    const P = (u, v) => [g.offsetX + (u - v) * W2, g.offsetY + (u + v) * H2];
    for (let u = uMin; u <= uMax; u++) { const a = P(u, vMin), b = P(u, vMax); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    for (let v = vMin; v <= vMax; v++) { const a = P(uMin, v), b = P(uMax, v); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
  }
  ctx.stroke();
  ctx.restore();
}

export const GRID_LABELS = {
  none: 'Sin grid',
  square: 'Cuadrado',
  'hex-pointy': 'Hexágono (punta arriba)',
  'hex-flat': 'Hexágono (lado arriba)',
  iso: 'Isométrico',
  dimetric: 'Dimétrico (2:1)',
};

export const MEASUREMENT_LABELS = {
  alternating: 'Alterna 5/10 (D&D opcional)',
  chebyshev: 'Diagonal = 1 casilla (D&D 5e)',
  manhattan: 'Sin diagonales',
  euclidean: 'Distancia real',
};
