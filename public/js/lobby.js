// Portada: preparar el servidor, entrar con tu cuenta y ver tus campañas.
import { h, icon, fill, modal, toast, fileUrl } from './util.js';
import { diceBackdrop, d20Roller, spinnerDie } from './ui/flair.js';
import { dieSvg } from './ui/dice-icons.js';
import { watchUpdates } from './ui/update.js';

const root = document.getElementById('root');
document.body.prepend(diceBackdrop());
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Botón ocupado con un d20 girando, y sacudida de la tarjeta si algo falla.
function busy(btn, text) {
  btn.dataset.label = btn.textContent;
  btn.disabled = true;
  fill(btn, spinnerDie(18), text);
}
function unbusy(btn) {
  btn.disabled = false;
  fill(btn, btn.dataset.label || '');
}
function shake(el) {
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
}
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
  const go = h('button.btn', { type: 'submit' }, 'Ir a la mesa', icon('chevron-right', 15));
  const form = h('form.join-row', {
    onsubmit: async (e) => {
      e.preventDefault();
      const code = codeFrom(input.value);
      if (!code) { input.focus(); return; }
      busy(go, 'Buscando…');
      const ok = await fetch(`/api/c/${encodeURIComponent(code)}/info`).then((r) => r.ok).catch(() => false);
      if (!ok) { unbusy(go); err.textContent = 'No hay ninguna mesa con ese código en este servidor.'; shake(form); return; }
      location.href = `/c/${encodeURIComponent(code)}`;
    },
  }, input, go);
  return h(`section.join-box${compact ? '.compact' : ''}`,
    h('h3', icon('link', 16), compact ? '¿Te han invitado a otra mesa?' : '¿Te han invitado a una mesa?'),
    form, err);
}

// ---------- Pantallas sin sesión ----------
// El d20 de la portada: se tira al cargar y cada vez que lo tocas. Con un 1, el lema tiembla.
function hero(message) {
  const tagline = h('p.tagline', '¡No la pifies!');
  const caption = h('span.roll-caption', 'Toca el dado');
  const die = d20Roller({
    onResult: (n) => {
      caption.textContent = n === 20 ? '¡Crítico!' : n === 1 ? 'Pifia…' : `Has sacado un ${n}`;
      caption.className = `roll-caption${n === 20 ? ' crit' : n === 1 ? ' fumble' : ''}`;
      if (n === 1) shake(tagline);
    },
  });
  return h('header.hero',
    h('div.hero-die', die, caption),
    h('h1.wordmark', { 'aria-label': 'CRITICAL EXPERIENCE' }, h('span', 'CRITICAL'), h('span', 'EXPERIENCE')),
    tagline,
    message ? h('p.hero-message', message) : null);
}

function field(label, attrs, hint) {
  const input = h('input.input', attrs);
  let control = input;
  if (attrs.type === 'password') {
    const eye = h('button.pw-eye', {
      type: 'button', title: 'Mostrar contraseña', 'aria-label': 'Mostrar contraseña',
      onclick: () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        eye.title = show ? 'Ocultar contraseña' : 'Mostrar contraseña';
        eye.setAttribute('aria-label', eye.title);
        fill(eye, icon(show ? 'eye-off' : 'eye', 16));
        input.focus();
      },
    }, icon('eye', 16));
    control = h('span.pw-wrap', input, eye);
  }
  return h('label.field', h('span', label), control, hint ? h('small', hint) : null);
}

function setupScreen() {
  const err = h('p.form-error', { role: 'alert' });
  const submit = h('button.btn.primary.big.submit', { type: 'submit' }, 'Crear mi cuenta');
  const form = h('form.auth-card', {
    onsubmit: async (e) => {
      e.preventDefault();
      const f = e.target;
      err.textContent = '';
      busy(submit, 'Preparando…');
      try {
        await api('POST', '/api/setup', { adminPassword: f.adminPassword.value, username: f.username.value, name: f.elements.namedItem('name')?.value, password: f.password.value });
        form.classList.add('success');
        await wait(420);
        boot();
      } catch (ex) { unbusy(submit); err.textContent = ex.message; shake(form); }
    },
  },
  h('h2', 'Prepara tu servidor'),
  h('p.lead', 'Crea tu cuenta de administrador. Las campañas que ya existan pasarán a ser tuyas.'),
  field('Contraseña de administrador', { name: 'adminPassword', type: 'password', required: true, autocomplete: 'off' }, 'Sale en la ventana del servidor al arrancar y en data\\admin-password.txt. Solo se pide esta vez.'),
  h('div.two', field('Usuario', { name: 'username', required: true, autocomplete: 'username', placeholder: 'fran' }), field('Nombre en la mesa', { name: 'name', autocomplete: 'nickname', placeholder: 'Fran' })),
  field('Contraseña de tu cuenta', { name: 'password', type: 'password', required: true, minlength: 6, autocomplete: 'new-password' }),
  err,
  submit);
  fill(root, h('main.lobby-split', h('div.left', hero()), form));
  form.querySelector('input').focus();
}

const AUTH_COPY = {
  login: { title: 'De vuelta a la mesa', lead: 'Entra con tu cuenta y tendrás tus campañas a un clic.', submit: 'Entrar', busy: 'Entrando…' },
  register: { title: 'Tu primera tirada', lead: 'Crea una cuenta para no tener que recordar contraseñas de mesa.', submit: 'Crear cuenta y entrar', busy: 'Creando tu cuenta…' },
};

function authScreen(state, initialMode = 'login') {
  let mode = state.openRegistration ? initialMode : 'login';
  const err = h('p.form-error', { role: 'alert' });
  const title = h('h2');
  const lead = h('p.lead');
  const fields = h('div.auth-fields');
  const submit = h('button.btn.primary.big.submit', { type: 'submit' });

  const tabBtn = (m, label) => h('button', { type: 'button', role: 'tab', 'data-m': m, 'aria-selected': String(m === mode), onclick: () => setMode(m) }, label);
  const tabs = state.openRegistration
    ? h('div.auth-tabs', { role: 'tablist', 'data-mode': mode }, h('span.tab-ink', { 'aria-hidden': 'true' }), tabBtn('login', 'Iniciar sesión'), tabBtn('register', 'Crear cuenta'))
    : null;

  function renderFields(animate) {
    const copy = AUTH_COPY[mode];
    title.textContent = copy.title;
    lead.textContent = next ? 'Inicia sesión para entrar en la mesa a la que te han invitado.' : copy.lead;
    fill(fields, ...(mode === 'login'
      ? [field('Usuario', { name: 'username', required: true, autocomplete: 'username' }), field('Contraseña', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' })]
      : [h('div.two', field('Usuario', { name: 'username', required: true, autocomplete: 'username', placeholder: 'ana' }), field('Nombre en la mesa', { name: 'name', autocomplete: 'nickname', placeholder: 'Ana' })),
        field('Contraseña', { name: 'password', type: 'password', required: true, minlength: 6, autocomplete: 'new-password' }, 'Mínimo 6 caracteres.')]));
    fill(submit, copy.submit);
    if (animate) {
      for (const n of [title, lead, fields]) { n.classList.remove('swap'); void n.offsetWidth; n.classList.add('swap'); }
    }
    fields.querySelector('input')?.focus();
  }

  function setMode(m) {
    if (m === mode) return;
    mode = m;
    err.textContent = '';
    tabs.dataset.mode = m;
    tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.m === m)));
    renderFields(true);
  }

  const form = h('form.auth-card', {
    onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      busy(submit, AUTH_COPY[mode].busy);
      try {
        await api('POST', mode === 'login' ? '/api/login' : '/api/register', {
          username: form.elements.namedItem('username').value,
          name: form.elements.namedItem('name')?.value,
          password: form.elements.namedItem('password').value,
        });
        form.classList.add('success');
        await wait(420);
        if (next) location.href = next; else boot();
      } catch (ex) { unbusy(submit); err.textContent = ex.message; shake(form); }
    },
  },
  tabs, title, lead, fields, err, submit,
  next ? h('a.small-link', { href: next }, 'Entrar sin cuenta, solo con la contraseña de la mesa') : null);

  renderFields(false);
  fill(root, h('main.lobby-split', h('div.left', hero(), joinBox()), form));
  fields.querySelector('input')?.focus();
}

// ---------- Panel con sesión ----------
let updates = null;
async function dashboard(state) {
  const user = state.user;
  if (user.admin && !updates) updates = watchUpdates({ canManage: async () => true });
  const grid = h('div.campaign-grid', { 'aria-busy': 'true' }, [0, 1, 2].map(() => h('div.card-skeleton')));
  const sub = h('p.dash-sub');
  const head = h('header.dash-bar',
    h('a.brand', { href: '/', title: 'CRITICAL EXPERIENCE' }, dieSvg(20, null, { size: 24 }), h('span.brand-mark', 'CRITICAL EXPERIENCE')),
    h('span.brand-tagline', '¡No la pifies!'),
    h('div.spacer'),
    h('button.user-chip', { onclick: () => accountDialog(state), title: 'Tu cuenta' }, h('span.avatar.small', { style: { '--c': '#f4b04a' } }, initials(user.name)), user.name),
    h('button.btn.small.ghost', { onclick: async () => { await api('POST', '/api/logout'); boot(); } }, icon('log-out', 14), 'Salir'));

  fill(root, head, h('main.dash',
    h('section.dash-hero', h('h1', 'Campañas'), sub),
    grid,
    h('div.dash-lower', joinBox(true), user.admin ? serverSettings(state) : null)));

  try {
    const { campaigns } = await api('GET', '/api/my/campaigns');
    campaigns.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    grid.removeAttribute('aria-busy');
    const tiles = campaigns.map((c, i) => card(c, i, i === 0 && campaigns.length > 1));
    const directs = campaigns.filter((c) => c.role === 'dm').length;
    sub.textContent = campaigns.length
      ? [directs ? `${directs} que diriges` : '', campaigns.length - directs ? `${campaigns.length - directs} en las que juegas` : ''].filter(Boolean).join(' y ')
      : '';
    if (user.canCreate) tiles.push(newTile(tiles.length, !campaigns.length));
    if (!campaigns.length) {
      sub.textContent = user.canCreate ? 'Todavía no tienes campañas.' : 'Cuando entres en una mesa con tu cuenta, aparecerá aquí.';
      if (!user.canCreate) tiles.push(h('div.empty-card', dieSvg(20, null, { size: 44 }), h('p.empty-title', 'Todavía no tienes campañas'), h('p.muted', 'Pide el enlace de la mesa a quien dirige la partida.')));
    }
    fill(grid, ...tiles);
  } catch (err) { fill(grid, h('p.form-error', err.message)); }
}

function initials(name) { return String(name).split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase(); }
const hueOf = (text) => [...String(text)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 360, 17);
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function card(c, i, featured) {
  const cover = c.cover
    ? h('img', { src: fileUrl(c.id, c.cover), alt: '', loading: 'lazy' })
    : h('div.cover-art', dieSvg(20, null, { size: featured ? 200 : 140 }), h('span.cover-initials', initials(c.name)));
  const meta = `${c.scene ? `${c.scene}, ` : ''}activa ${ago(c.updatedAt)}`;
  const el = h(`a.campaign-card${featured ? '.featured' : ''}`, { href: `/c/${c.id}`, style: { '--i': i, '--hue': hueOf(c.name) } },
    h('div.cover', cover),
    h('span.card-glow', { 'aria-hidden': 'true' }),
    h(`span.role-badge.${c.role}`, c.role === 'dm' ? 'Diriges' : 'Juegas'),
    h('div.card-info',
      featured ? h('span.card-kicker', 'Tu última partida') : null,
      h('strong.card-name', c.name),
      h('span.card-meta', meta)),
    h('span.enter-cta', featured ? 'Seguir jugando' : 'Entrar', icon('chevron-right', 16)));
  // La carta se inclina un poco hacia el ratón y la luz lo sigue.
  if (!reducedMotion()) {
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
      el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
      el.style.setProperty('--rx', `${((0.5 - y) * 5).toFixed(2)}deg`);
      el.style.setProperty('--ry', `${((x - 0.5) * 6).toFixed(2)}deg`);
    });
    el.addEventListener('pointerleave', () => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); });
  }
  return el;
}

function newTile(i, alone) {
  return h(`button.new-tile${alone ? '.alone' : ''}`, { type: 'button', onclick: newCampaign, style: { '--i': i } },
    h('span.new-plus', icon('plus', 26)),
    h('strong', 'Nueva campaña'),
    h('span', 'Crea una mesa y pasa el enlace a tu grupo'));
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
  const toggle = (key, label, hint) => h('label.switch-row', h('input.switch', {
    type: 'checkbox', role: 'switch', checked: !!s[key],
    onchange: async (e) => { try { state.settings = (await api('POST', '/api/admin/settings', { [key]: e.target.checked })).settings; toast('Ajuste guardado', 'info', 1400); } catch (err) { e.target.checked = !e.target.checked; toast(err.message, 'error'); } },
  }), h('span', h('strong', label), h('small', hint)));
  return h('section.server-settings',
    h('h3', icon('settings', 16), 'Ajustes del servidor'),
    toggle('openRegistration', 'Permitir crear cuentas nuevas', 'Tus jugadores pueden registrarse para tener sus campañas a mano.'),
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
    fill(root, h('main.lobby-split.solo', h('div.left', hero('No se puede conectar con el servidor. Comprueba que está encendido.'))));
  }
}

boot();
