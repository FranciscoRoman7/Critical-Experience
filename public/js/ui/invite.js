// Invitar a la mesa: código, enlace público y cómo entran los jugadores.
import { h, icon, modal, toast, fill } from '../util.js';

const isLocalOrigin = (origin) => {
  try {
    const { hostname } = new URL(origin);
    return hostname === 'localhost' || hostname === '::1' || /^127\./.test(hostname) || /^(10|192\.168)\./.test(hostname) || /^172\.(1[6-9]|2\d|3[01])\./.test(hostname);
  } catch { return true; }
};

async function api(app, method, body) {
  const res = await fetch(`/api/c/${encodeURIComponent(app.cid)}/invite`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem(`hoguera:${app.cid}`)}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'No se pudo leer la invitación');
  return data;
}

const copy = (text, what) => navigator.clipboard?.writeText(text).then(() => toast(`${what} copiado`, 'info', 1500), () => toast('No se pudo copiar: selecciónalo y cópialo a mano', 'error'));

export async function openInvite(app) {
  const body = h('div.invite');
  const m = modal({ title: 'Invitar a la mesa', body, actions: [{ label: 'Hecho', primary: true }] });
  let info;
  try { info = await api(app, 'GET'); } catch (err) { fill(body, h('p.form-error', err.message)); return; }

  const render = () => {
    // Si no hay dirección pública guardada pero el DM ya entra por una, se usa esa.
    const base = info.publicUrl || (!isLocalOrigin(location.origin) ? location.origin : '');
    const link = base ? `${base}/c/${info.code}` : `${location.origin}/c/${info.code}`;
    const onlyHere = !base;
    const urlInput = h('input.input', { value: info.publicUrl || (!isLocalOrigin(location.origin) ? location.origin : ''), placeholder: 'https://tuservidor.tailXXXX.ts.net:8443', 'aria-label': 'Dirección pública' });
    const save = async () => {
      try { info = await api(app, 'POST', { publicUrl: urlInput.value }); render(); toast('Dirección pública guardada', 'info', 1500); }
      catch (err) { toast(err.message, 'error'); }
    };
    fill(body,
      h('div.invite-code',
        h('span.invite-label', 'Código de la mesa'),
        h('div.code-row', h('strong.code', info.code), h('button.btn.small', { onclick: () => copy(info.code, 'Código') }, icon('copy', 14), 'Copiar'))),
      h('div.invite-link',
        h('span.invite-label', 'Enlace directo'),
        h('div.inline', h('input.input', { value: link, readonly: true, onfocus: (e) => e.target.select(), 'aria-label': 'Enlace para los jugadores' }),
          h('button.btn.small.primary', { onclick: () => copy(link, 'Enlace') }, icon('link', 14), 'Copiar enlace'))),
      onlyHere
        ? h('p.form-error', 'Este enlace solo funciona en este ordenador. Escribe abajo la dirección https por la que entran tus jugadores (la de Tailscale Funnel) y guárdala.')
        : h('p.hint', 'Tus jugadores abren el enlace y escriben su nombre y la contraseña de jugadores. También pueden entrar en la portada y pegar el código.'),
      h('details.invite-public', onlyHere ? { open: true } : {},
        h('summary', 'Dirección pública del servidor'),
        h('div.inline', urlInput, h('button.btn.small', { onclick: save }, 'Guardar')),
        h('p.hint', 'Es la que te dio Tailscale Funnel al ejecutar abrir-a-internet.bat. Sirve para todas tus campañas.')),
      h('p.hint', '¿No recuerdas la contraseña de jugadores? No se puede ver (se guarda cifrada), pero puedes poner una nueva en Ajustes.'));
  };
  render();
  return m;
}
