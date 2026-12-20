// Genera public/js/icons.js con los iconos de Lucide que usa la interfaz (licencia ISC).
import fs from 'node:fs';
const names = process.argv.slice(2);
const out = {};
for (const n of names) {
  const svg = fs.readFileSync(`node_modules/lucide-static/icons/${n}.svg`, 'utf8');
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/\s+/g, ' ').trim();
  out[n] = inner;
}
const body = `// Iconos de Lucide (https://lucide.dev, licencia ISC), incrustados para no depender de internet.\nexport const ICONS = ${JSON.stringify(out, null, 0)};\n`;
fs.writeFileSync('public/js/icons.js', body);
console.log(Object.keys(out).length, 'iconos');
