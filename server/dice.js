// Tiradas de dados en el servidor (nadie puede trucarlas desde el navegador).
// Admite: 1d20+5, 2d6+1d4-1, 4d6dl1, 4d6kh3, 2d20kl1, d%, "d20 ventaja", "1d20+3 desventaja # Sigilo".
// Con ventaja o desventaja se tira la expresión completa dos veces y se guardan las dos.
import crypto from 'node:crypto';

const MAX_DICE = 100;
const MAX_TERMS = 20;

export function rollDice(input, rng = (sides) => crypto.randomInt(1, sides + 1)) {
  if (typeof input !== 'string') throw new Error('Tirada vacía');
  const [exprPart, ...labelParts] = input.split('#');
  const label = labelParts.join('#').trim().slice(0, 80);
  let text = exprPart.toLowerCase();

  // Ventaja / desventaja: se tira la expresión entera dos veces y se queda la más alta o la más baja.
  let mode = null;
  if (/\b(adv|ventaja|vent)\b/.test(text)) mode = 'adv';
  if (/\b(dis|desventaja|desv)\b/.test(text)) mode = 'dis';
  text = text.replace(/\b(adv|ventaja|vent|dis|desventaja|desv)\b/g, '');

  const s = text.replace(/\s+/g, '');
  if (!s) throw new Error('Escribe una tirada, por ejemplo 1d20+5');

  const first = rollOnce(s, rng);
  if (!mode) return { notation: first.notation, label, total: first.total, terms: first.terms, crit: first.crit };
  const second = rollOnce(s, rng);
  const better = mode === 'adv' ? second.total > first.total : second.total < first.total;
  const chosen = better ? 1 : 0;
  const pick = [first, second][chosen];
  return {
    notation: first.notation, label, mode,
    total: pick.total, terms: pick.terms, crit: pick.crit,
    rolls: [first, second].map((r) => ({ total: r.total, terms: r.terms, crit: r.crit })),
    chosen,
  };
}

function rollOnce(s, rng) {
  const terms = [];
  let pos = 0;
  let dice = 0;
  while (pos < s.length) {
    let sign = 1;
    if (s[pos] === '+') pos++;
    else if (s[pos] === '-') { sign = -1; pos++; }
    else if (terms.length > 0) throw new Error(`No entiendo "${s.slice(pos)}"`);

    const rest = s.slice(pos);
    const m = /^(\d*)d(\d+|%)(kh|kl|dh|dl|k|d)?(\d*)/.exec(rest);
    const flat = /^(\d+)/.exec(rest);
    if (m) {
      const count = m[1] ? parseInt(m[1], 10) : 1;
      const sides = m[2] === '%' ? 100 : parseInt(m[2], 10);
      let op = m[3] || null;
      const opN = m[4] ? parseInt(m[4], 10) : (op ? 1 : null);
      if (op === 'k') op = 'kh';
      if (op === 'd') op = 'dl';
      if (count < 1 || count > MAX_DICE) throw new Error(`Máximo ${MAX_DICE} dados por grupo`);
      if (sides < 2 || sides > 1000) throw new Error('Los dados van de d2 a d1000');
      dice += count;
      if (dice > MAX_DICE * 2) throw new Error('Demasiados dados en una sola tirada');
      const rolls = Array.from({ length: count }, () => ({ v: rng(sides), kept: true }));
      if (op) {
        const order = rolls.map((r, i) => ({ v: r.v, i })).sort((a, b) => a.v - b.v);
        const n = Math.min(opN, count);
        let dropIdx = [];
        if (op === 'kh') dropIdx = order.slice(0, count - n).map((o) => o.i);
        if (op === 'kl') dropIdx = order.slice(n).map((o) => o.i);
        if (op === 'dl') dropIdx = order.slice(0, n).map((o) => o.i);
        if (op === 'dh') dropIdx = order.slice(count - n).map((o) => o.i);
        for (const i of dropIdx) rolls[i].kept = false;
      }
      const value = rolls.filter((r) => r.kept).reduce((a, r) => a + r.v, 0);
      terms.push({ type: 'dice', sign, count, sides, op, opN, rolls, value });
      pos += m[0].length;
    } else if (flat) {
      terms.push({ type: 'num', sign, value: parseInt(flat[1], 10) });
      pos += flat[0].length;
    } else {
      throw new Error(`No entiendo "${rest}"`);
    }
    if (terms.length > MAX_TERMS) throw new Error('Demasiados términos');
  }

  const total = terms.reduce((a, t) => a + t.sign * t.value, 0);
  const notation = terms
    .map((t, i) => {
      const sign = t.sign < 0 ? '-' : i > 0 ? '+' : '';
      if (t.type === 'num') return `${sign}${t.value}`;
      return `${sign}${t.count}d${t.sides}${t.op ? t.op + t.opN : ''}`;
    })
    .join('');

  // Crítico / pifia: un único d20 que cuenta para el total.
  let crit = null;
  const d20 = terms.filter((t) => t.type === 'dice' && t.sides === 20);
  if (d20.length === 1) {
    const kept = d20[0].rolls.filter((r) => r.kept);
    if (kept.length === 1) crit = kept[0].v === 20 ? 'max' : kept[0].v === 1 ? 'min' : null;
  }
  return { notation, total, terms, crit };
}
