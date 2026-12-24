// Genera public/js/icons.js con los iconos de Lucide que usa la interfaz (licencia ISC).
import fs from 'node:fs';
const names = process.argv.slice(2);
const out = {};
for (const n of names) {
  const svg = fs.readFileSync(`node_modules/lucide-static/icons/${n}.svg`, 'utf8');
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/\s+/g, ' ').trim();
  out[n] = inner;
}
// Iconos propios, dibujados con el mismo trazo que Lucide.
const CUSTOM = {
  // d20: hexágono, cara frontal triangular y tres aristas hacia las esquinas.
  d20: '<path d="M12 2.5 20.5 7.25v9.5L12 21.5 3.5 16.75v-9.5Z" /> <path d="M12 7.6 16.6 15.4H7.4Z" /> <path d="M12 2.5v5.1M20.5 16.75l-3.9-1.35M3.5 16.75l3.9-1.35" />',
};
Object.assign(out, CUSTOM);
// El aviso de licencia de los iconos tiene que acompañar a la copia.
const license = fs.readFileSync('node_modules/lucide-static/LICENSE', 'utf8').trim().split('\n').map((l) => ` * ${l}`.trimEnd()).join('\n');
const body = `/*\n * Iconos incrustados para no depender de internet. Salvo «d20», proceden de Lucide:\n *\n${license}\n */\nexport const ICONS = ${JSON.stringify(out, null, 0)};\n`;
fs.writeFileSync('public/js/icons.js', body);
console.log(Object.keys(out).length, 'iconos');
