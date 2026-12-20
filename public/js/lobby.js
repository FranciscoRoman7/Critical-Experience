// Página de inicio: entrar con enlace o crear campañas con la contraseña de administrador.
import { h, fmtDate } from './util.js';

const $ = (s) => document.querySelector(s);

$('#join-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const raw = e.target.code.value.trim();
  const match = raw.match(/\/c\/([^/?#\s]+)/);
  const code = match ? match[1] : raw;
  const res = await fetch(`/api/c/${encodeURIComponent(code)}/info`).catch(() => null);
  if (!res?.ok) { $('#join-error').textContent = 'No hay ninguna mesa con ese código en este servidor.'; return; }
  location.href = `/c/${encodeURIComponent(code)}`;
});

async function post(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error del servidor');
  return data;
}

$('#list-btn').addEventListener('click', async () => {
  const form = $('#admin-form');
  $('#admin-error').textContent = '';
  try {
    const { campaigns } = await post('/api/admin/campaigns', { adminPassword: form.adminPassword.value });
    $('#campaign-list').replaceChildren(...(campaigns.length
      ? campaigns.map((c) => h('a', { href: `/c/${c.id}` }, c.name, h('span', `Última actividad: ${fmtDate(c.updatedAt)}`)))
      : [h('p.hint', 'Aún no hay campañas. Crea la primera aquí abajo.')]));
  } catch (err) { $('#admin-error').textContent = err.message; }
});

$('#admin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  $('#admin-error').textContent = '';
  try {
    const data = await post('/api/campaigns', {
      adminPassword: f.adminPassword.value, name: f.name.value,
      playerPassword: f.playerPassword.value, dmPassword: f.dmPassword.value,
    });
    const link = `${location.origin}${data.url}`;
    f.querySelector('fieldset').replaceWith(h('div.created',
      h('strong', 'Campaña creada'),
      h('p.hint', 'Pásales este enlace y la contraseña de jugadores a tu grupo:'),
      h('input.input', { value: link, readonly: true, onfocus: (ev) => ev.target.select() }),
      h('a.btn.primary', { href: data.url }, 'Abrir la mesa como DM')));
  } catch (err) { $('#admin-error').textContent = err.message; }
});
