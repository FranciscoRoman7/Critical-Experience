// Detalles con vida para las pantallas de fuera del tablero:
// dados que flotan al fondo y un d20 grande que se tira al tocarlo.
import { dieSvg } from './dice-icons.js';

const NS = 'http://www.w3.org/2000/svg';
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ---------- Dados flotando al fondo (con un poco de paralaje al mover el ratón) ----------
export function diceBackdrop(count = 14) {
  const layer = document.createElement('div');
  layer.className = 'dice-backdrop';
  layer.setAttribute('aria-hidden', 'true');
  const sides = [4, 6, 8, 10, 12, 20, 20, 20];
  for (let i = 0; i < count; i++) {
    const wrap = document.createElement('span');
    wrap.className = `float-die${i % 5 === 0 ? ' warm' : ''}`;
    const size = 34 + Math.round(Math.random() * 74);
    const dur = 42 + Math.random() * 40;
    wrap.style.setProperty('--x', `${(i / count) * 100 + (Math.random() * 6 - 3)}vw`);
    wrap.style.setProperty('--dur', `${dur.toFixed(1)}s`);
    wrap.style.setProperty('--delay', `${(-Math.random() * dur).toFixed(1)}s`);
    wrap.style.setProperty('--spin', `${Math.random() < 0.5 ? -1 : 1}`);
    wrap.style.setProperty('--depth', (0.4 + (size / 108) * 0.9).toFixed(2));
    wrap.append(dieSvg(sides[i % sides.length], null, { size }));
    layer.append(wrap);
  }
  if (!reduced()) {
    let raf = 0;
    window.addEventListener('pointermove', (e) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        layer.style.setProperty('--px', ((e.clientX / innerWidth) - 0.5).toFixed(3));
        layer.style.setProperty('--py', ((e.clientY / innerHeight) - 0.5).toFixed(3));
      });
    }, { passive: true });
  }
  return layer;
}

// ---------- El d20 de la portada ----------
// Caras en proyección: hexágono exterior, cara frontal triangular y nueve caras alrededor.
const P = { A: [50, 4], B: [90, 27], C: [90, 73], D: [50, 96], E: [10, 73], F: [10, 27], T1: [50, 26], T2: [73.5, 66], T3: [26.5, 66] };
const FACES = [
  ['A', 'B', 'T1', 0.30], ['A', 'T1', 'F', 0.22], ['B', 'C', 'T2', 0.12], ['B', 'T2', 'T1', 0.42],
  ['C', 'D', 'T2', 0.06], ['D', 'T3', 'T2', 0.18], ['D', 'E', 'T3', 0.04], ['E', 'F', 'T3', 0.10], ['F', 'T1', 'T3', 0.34],
];

function d20Svg() {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('d20-art');
  const poly = (keys, cls, light) => {
    const p = document.createElementNS(NS, 'polygon');
    p.setAttribute('points', keys.map((k) => P[k].join(',')).join(' '));
    p.setAttribute('class', cls);
    if (light != null) p.style.setProperty('--light', light);
    svg.append(p);
  };
  for (const [a, b, c, light] of FACES) poly([a, b, c], 'd20-face', light);
  poly(['T1', 'T2', 'T3'], 'd20-front');
  poly(['A', 'B', 'C', 'D', 'E', 'F'], 'd20-rim');
  const t = document.createElementNS(NS, 'text');
  t.setAttribute('x', '50');
  t.setAttribute('y', '53');
  t.setAttribute('text-anchor', 'middle');
  t.setAttribute('dominant-baseline', 'central');
  t.setAttribute('class', 'd20-num');
  t.textContent = '20';
  svg.append(t);
  return { svg, num: t };
}

// onResult(n) se llama al caer el dado. Devuelve el botón con roll().
export function d20Roller({ onResult, auto = true } = {}) {
  const { svg, num } = d20Svg();
  const sparks = document.createElement('span');
  sparks.className = 'd20-sparks';
  for (let i = 0; i < 12; i++) {
    const s = document.createElement('i');
    s.style.setProperty('--a', `${i * 30 + Math.random() * 14}deg`);
    s.style.setProperty('--r', `${70 + Math.random() * 40}px`);
    sparks.append(s);
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'd20-roller';
  btn.title = 'Toca para tirar';
  btn.setAttribute('aria-label', 'Tirar el d20');
  btn.append(sparks, svg);

  let timer = null;
  function roll() {
    if (btn.classList.contains('rolling')) return;
    const result = 1 + Math.floor(Math.random() * 20);
    btn.classList.remove('crit', 'fumble', 'landed');
    if (reduced()) { land(result); return; }
    void btn.offsetWidth; // reinicia la animación
    btn.classList.add('rolling');
    let ticks = 0;
    clearInterval(timer);
    timer = setInterval(() => {
      ticks++;
      num.textContent = String(1 + Math.floor(Math.random() * 20));
      if (ticks >= 13) { clearInterval(timer); land(result); }
    }, 62);
  }
  function land(result) {
    btn.classList.remove('rolling');
    num.textContent = String(result);
    void btn.offsetWidth;
    btn.classList.add('landed');
    if (result === 20) btn.classList.add('crit');
    if (result === 1) btn.classList.add('fumble');
    btn.setAttribute('aria-label', `Tirar el d20. Ha salido un ${result}`);
    onResult?.(result);
  }
  btn.addEventListener('click', roll);
  btn.roll = roll;
  if (auto) setTimeout(roll, 380);
  return btn;
}

// Un d20 pequeño que gira mientras se espera (botones ocupados).
export function spinnerDie(size = 16) {
  const s = dieSvg(20, null, { size });
  s.classList.add('spin-die');
  return s;
}
