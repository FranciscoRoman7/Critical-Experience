// Formas de los dados de rol (d4 a d100) dibujadas en SVG.
// Sin número: icono del dado (con sus aristas). Con número: la cara que salió, bien legible.
const NS = 'http://www.w3.org/2000/svg';

// outline: silueta; inner: aristas decorativas; cy: centro óptico del número; fit: tamaño de letra para 1, 2 y 3 cifras.
const SHAPES = {
  4: { outline: 'M12 2.2 22.6 20.8H1.4Z', inner: [], cy: 14.6, fit: [9.5, 7.6, 5.6] },
  6: { outline: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z', inner: [], cy: 12.1, fit: [12, 10, 7.4] },
  8: { outline: 'M12 1.4 22.6 12 12 22.6 1.4 12Z', inner: ['M1.4 12h21.2'], cy: 12.1, fit: [10.5, 8.6, 6.2] },
  10: { outline: 'M12 1.4 22.4 10.4 12 22.6 1.6 10.4Z', inner: ['M1.6 10.4 12 15l10.4-4.6', 'M12 1.4V15'], cy: 11.4, fit: [10, 8.2, 6] },
  12: { outline: 'M12 1.6 22.3 9.1 18.4 21.2H5.6L1.7 9.1Z', inner: ['M12 6.4 16.9 10 15 15.8H9L7.1 10Z'], cy: 12.6, fit: [10.5, 8.8, 6.4] },
  20: { outline: 'M12 1.2 21.6 6.6v10.8L12 22.8 2.4 17.4V6.6Z', inner: ['M12 6.2 17.6 15.8H6.4Z', 'M12 1.2v5', 'M21.6 17.4 17.6 15.8', 'M2.4 17.4 6.4 15.8'], cy: 12.2, fit: [11, 9.2, 6.6] },
  100: { outline: 'M12 1.4 22.4 10.4 12 22.6 1.6 10.4Z', inner: ['M1.6 10.4 12 15l10.4-4.6', 'M12 1.4V15'], cy: 11.4, fit: [10, 8.2, 6] },
};

export const DICE_SIDES = [4, 6, 8, 10, 12, 20, 100];

export function dieSvg(sides, text = null, { size = 28 } = {}) {
  const shape = SHAPES[sides] || SHAPES[6];
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('die-shape', `d${sides}`);
  const path = (d, cls) => {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('class', cls);
    svg.append(p);
  };
  path(shape.outline, 'die-outline');
  if (text == null && sides !== 100) {
    for (const d of shape.inner) path(d, 'die-inner');
    return svg;
  }
  if (text == null) text = '%'; // el d100 se distingue del d10 por el signo de porcentaje
  const t = document.createElementNS(NS, 'text');
  const s = String(text);
  t.setAttribute('x', '12');
  t.setAttribute('y', String(shape.cy));
  t.setAttribute('text-anchor', 'middle');
  t.setAttribute('dominant-baseline', 'central');
  t.setAttribute('font-size', String(shape.fit[Math.min(2, s.length - 1)]));
  t.setAttribute('class', 'die-text');
  t.textContent = s;
  svg.append(t);
  return svg;
}
