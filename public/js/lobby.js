// Portada: preparar el servidor, entrar con tu cuenta y ver tus campañas.
import { h, icon, fill, modal, toast, fileUrl } from './util.js';

const root = document.getElementById('root');
const params = new URLSearchParams(location.search);
const next = /^\/c\/[\w-]+$/.test(params.get('next') || '') ? params.get('next') : null;

async function api(method, url, body) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error del servidor');
  return data;
}

function ago(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 90) return 'hace un momento';
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  if (s < 172800) return 'ayer';
  return new Date(ts).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}

function codeFrom(raw) {
  const m = String(raw).trim().match(/\/c\/([^/?#\s]+)/);
  return m ? m[1] : String(raw).trim();
}

// ---------- Unirse con enlace o código ----------
function joinBox(compact = false) {
  const input = h('input.input', { placeholder: 'Pega el enlace o el código de la mesa', 'aria-label': 'Enlace o código de la mesa' });
  const err = h('p.form-error', { role: 'alert' });
  const form = h('form.join-row', {
    onsubmit: async (e) => {
      e.preventDefault();
      const code = codeFrom(input.value);
      if (!code) return;
      const ok = await fetch(`/api/c/${encodeURIComponent(code)}/info`).then((r) => r.ok).catch(() => false);
      if (!ok) { err.textContent = 'No hay ninguna mesa con ese código en este servidor.'; return; }
      location.href = `/c/${encodeURIComponent(code)}`;
    },
  }, input, h('button.btn', { type: 'submit' }, 'Ir a la mesa'));
  return h(`div.join-box${compact ? '.compact' : ''}`, compact ? null : h('h3', '¿Te han invitado a una mesa?'), form, err);
}

// ---------- Pantallas sin sesión ----------
function hero(sub) {
  return h('header.hero', h('h1.wordmark', { 'aria-label': 'CRITICAL EXPERIENCE' }, h('span', 'CRITICAL'), h('span', 'EXPERIENCE')), h('p', sub));
}

function field(label, attrs, hint) {
  return h('label.field', h('span', label), h('input.input', attrs), hint ? h('small', hint) : null);
}

function setupScreen() {
  const err = h('p.form-error', { role: 'alert' });
  const form = h('form.auth-card', {
    onsubmit: async (e) => {
      e.preventDefault();
      const f = e.target;
      err.textContent = '';
      try {
        await api('POST', '/api/setup', { adminPassword: f.adminPassword.value, username: f.username.value, name: f.elements.namedItem('name')?.value, password: f.password.value });
        boot();
      } catch (ex) { err.textContent = ex.message; }
    },
  },
  h('h2', 'Prepara tu servidor'),
  h('p.lead', 'Crea tu cuenta de administrador. Las campañas que ya existan pasarán a ser tuyas.'),
  field('Contraseña de administrador', { name: 'adminPassword', type: 'password', required: true, autocomplete: 'off' }, 'Sale en la ventana del servidor al arrancar y en data\\admin-password.txt. Solo se pide esta vez.'),
  h('div.two', field('Usuario', { name: 'username', required: true, autocomplete: 'username', placeholder: 'fran' }), field('Nombre en la mesa', { name: 'name', autocomplete: 'nickname', placeholder: 'Fran' })),
  field('Contraseña de tu cuenta', { name: 'password', type: 'password', required: true, minlength: 6, autocomplete: 'new-password' }),
  err,
  h('button.btn.primary.big', { type: 'submit' }, 'Crear mi cuenta'));
  fill(root, h('main.lobby-split', hero('La mesa de rol de tu grupo, en tu propio servidor.'), form));
  form.querySelector('input').focus();
}

function authScreen(state, mode = 'login') {
  const err = h('p.form-error', { role: 'alert' });
  const canRegister = state.openRegistration;
  if (!canRegister) mode = 'login';
  const tabs = canRegister ? h('div.seg.full.auth-tabs', { role: 'tablist' },
    h(`button${mode === 'login' ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(mode === 'login'), onclick: () => authScreen(state, 'login') }, 'Iniciar sesión'),
    h(`button${mode === 'register' ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(mode === 'register'), onclick: () => authScreen(state, 'register') }, 'Crear cuenta')) : null;
  const fields = mode === 'login'
    ? [field('Usuario', { name: 'username', required: true, autocomplete: 'username' }), field('Contraseña', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' })]
    : [h('div.two', field('Usuario', { name: 'username', required: true, autocomplete: 'username', placeholder: 'ana' }), field('Nombre en la mesa', { name: 'name', autocomplete: 'nickname', placeholder: 'Ana' })),
      field('Contraseña', { name: 'password', type: 'password', required: true, minlength: 6, autocomplete: 'new-password' }, 'Mínimo 6 caracteres.')];
  const form = h('form.auth-card', {
    onsubmit: async (e) => {
      e.preventDefault();
      const f = e.target;
      err.textContent = '';
      try {
        await api('POST', mode === 'login' ? '/api/login' : '/api/register', { username: f.username.value, name: f.elements.namedItem('name')?.value, password: f.password.value });
        if (next) location.href = next; else boot();
      } catch (ex) { err.textContent = ex.message; }
    },
  },
  tabs,
  next ? h('p.lead', 'Inicia sesión para entrar en la mesa a la que te han invitado.') : null,
  ...fields,
  err,
  h('button.btn.primary.big', { type: 'submit' }, mode === 'login' ? 'Entrar' : 'Crear cuenta y entrar'),
  next ? h('a.small-link', { href: next }, 'Entrar sin cuenta, solo con la contraseña de la mesa') : null);
  fill(root, h('main.lobby-split',
    h('div.left', hero('La mesa de rol de tu grupo, en tu propio servidor.'), joinBox()),
    form));
  form.querySelector('input').focus();
}

// ---------- Panel con sesión ----------
async function dashboard(state) {
  const user = state.user;
  const grid = h('div.campaign-grid', h('p.muted', 'Cargando tus campañas…'));
  const head = h('header.dash-bar',
    h('a.brand-mark', { href: '/' }, 'CRITICAL EXPERIENCE'),
    h('div.spacer'),
    h('button.user-chip', { onclick: () => accountDialog(state), title: 'Tu cuenta' }, h('span.avatar.small', { style: { '--c': '#f4b04a' } }, initials(user.name)), user.name),
    h('button.btn.small.ghost', { onclick: async () => { await api('POST', '/api/logout'); boot(); } }, icon('log-out', 14), 'Salir'));

  fill(root, head, h('main.dash',
    h('div.dash-title', h('h1', 'Tus campañas'), user.canCreate ? h('button.btn.primary', { onclick: newCampaign }, icon('plus', 16), 'Nueva campaña') : null),
    grid,
    joinBox(true),
    user.admin ? serverSettings(state) : null));

  try {
    const { campaigns } = await api('GET', '/api/my/campaigns');
    if (!campaigns.length) {
      fill(grid, h('div.empty-card',
        h('p.empty-title', 'Todavía no tienes campañas'),
        h('p.muted', user.canCreate ? 'Crea la primera y pasa el enlace a tu grupo.' : 'Cuando entres en una mesa con tu cuenta, aparecerá aquí.'),
        user.canCreate ? h('button.btn.primary', { onclick: newCampaign }, icon('plus', 16), 'Nueva campaña') : null));
      return;
    }
    fill(grid, ...campaigns.map(card));
  } catch (err) { fill(grid, h('p.form-error', err.message)); }
}

function initials(name) { return String(name).split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase(); }

function card(c) {
  const cover = c.cover ? h('img', { src: fileUrl(c.id, c.cover), alt: '', loading: 'lazy' }) : h('span.cover-initials', initials(c.name));
  return h('a.campaign-card', { href: `/c/${c.id}` },
    h('div.cover', { style: { background: c.bg || '#2b3140' } }, cover),
    h('div.card-body',
      h('div.card-top', h('strong.card-name', c.name), h(`span.role-badge.${c.role}`, c.role === 'dm' ? 'Diriges' : 'Juegas')),
      h('span.muted.small', [c.scene ? `${c.scene} · ` : '', `activa ${ago(c.updatedAt)}`].join('')),
      h('span.enter', 'Entrar', icon('chevron-right', 15))));
}

function newCampaign() {
  const name = h('input.input', { placeholder: 'Crónicas de Reveria', maxlength: 100, autofocus: true });
  const pass = h('input.input', { placeholder: 'La que pasarás a tus jugadores', minlength: 3 });
  modal({
    title: 'Nueva campaña',
    body: [
      h('label.field', h('span', 'Nombre'), name),
      h('label.field', h('span', 'Contraseña para jugadores'), pass, h('small', 'Tú entras siempre con tu cuenta. Tus jugadores usan esta contraseña la primera vez; si tienen cuenta, después ya les aparece en su lista.')),
    ],
    actions: [{ label: 'Cancelar' }, {
      label: 'Crear y entrar', primary: true, onClick: async () => {
        try {
          const res = await api('POST', '/api/my/campaigns', { name: name.value, playerPassword: pass.value });
          location.href = res.url;
        } catch (err) { toast(err.message, 'error'); return false; }
      },
    }],
  });
}

function accountDialog(state) {
  const name = h('input.input', { value: state.user.name, maxlength: 30 });
  const current = h('input.input', { type: 'password', autocomplete: 'current-password' });
  const fresh = h('input.input', { type: 'password', autocomplete: 'new-password', minlength: 6 });
  modal({
    title: 'Tu cuenta',
    body: [
      h('p.muted', `Usuario: ${state.user.username}`),
      h('label.field', h('span', 'Nombre en la mesa'), name, h('small', 'Se usa en las campañas en las que entres a partir de ahora.')),
      h('details', h('summary', 'Cambiar contraseña'),
        h('label.field', h('span', 'Contraseña actual'), current),
        h('label.field', h('span', 'Contraseña nueva'), fresh)),
    ],
    actions: [{ label: 'Cancelar' }, {
      label: 'Guardar', primary: true, onClick: async () => {
        try {
          await api('POST', '/api/me', { name: name.value, ...(fresh.value ? { password: fresh.value, currentPassword: current.value } : {}) });
          toast('Cuenta actualizada', 'info');
          boot();
        } catch (err) { toast(err.message, 'error'); return false; }
      },
    }],
  });
}

function serverSettings(state) {
  const s = state.settings || {};
  const toggle = (key, label, hint) => h('label.check.setting', h('input', {
    type: 'checkbox', checked: !!s[key],
    onchange: async (e) => { try { state.settings = (await api('POST', '/api/admin/settings', { [key]: e.target.checked })).settings; toast('Ajuste guardado', 'info', 1400); } catch (err) { toast(err.message, 'error'); } },
  }), h('span', h('strong', label), h('small', hint)));
  return h('details.server-settings',
    h('summary', icon('settings', 15), 'Ajustes del servidor'),
    toggle('openRegistration', 'Permitir crear cuentas nuevas', 'Tus jugadores pueden registrarse para tener sus campañas a mano. Ciérralo si no quieres cuentas nuevas.'),
    toggle('anyoneCanCreate', 'Cualquier cuenta puede crear campañas', 'Útil si en tu grupo dirige más de una persona.'));
}

// ---------- Arranque ----------
async function boot() {
  try {
    const state = await api('GET', '/api/me');
    if (state.setup) return setupScreen();
    if (!state.user) return authScreen(state, params.get('modo') === 'registro' ? 'register' : 'login');
    if (next) { location.href = next; return; }
    dashboard(state);
  } catch {
    fill(root, h('main.lobby-split', hero('No se puede conectar con el servidor. Comprueba que está encendido.')));
  }
}

boot();
