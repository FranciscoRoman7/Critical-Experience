// CRITICAL EXPERIENCE — tablero virtual autoalojado para partidas de rol.
// Se arranca con server/index.js, que lo relanza cuando se reinicia desde la web.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import { Server } from 'socket.io';
import {
  initSecret, hashPassword, verifyPassword, signToken, verifyToken,
  isBlocked, registerFailure, clearFailures, loadAdminPassword,
} from './auth.js';
import { Store } from './store.js';
import { attachRealtime, colorFor } from './realtime.js';
import { uid } from './model.js';
import { Accounts } from './accounts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
loadEnvFile(path.join(ROOT, '.env'));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 250);

fs.mkdirSync(DATA_DIR, { recursive: true });
initSecret(DATA_DIR);
const ADMIN_PASSWORD = loadAdminPassword(DATA_DIR);
const store = new Store(DATA_DIR);
const accounts = new Accounts(DATA_DIR);
const loaded = store.loadAll();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : false);
// HTTPS propio (opcional): el micro y la cámara del navegador solo funcionan con https:// o en localhost.
const certFile = process.env.HTTPS_CERT && path.resolve(ROOT, process.env.HTTPS_CERT);
const keyFile = process.env.HTTPS_KEY && path.resolve(ROOT, process.env.HTTPS_KEY);
const useHttps = !!(certFile && keyFile && fs.existsSync(certFile) && fs.existsSync(keyFile));
const server = useHttps ? https.createServer({ cert: fs.readFileSync(certFile), key: fs.readFileSync(keyFile) }, app) : http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 5e6, pingTimeout: 30000 });
// Versión del servidor: huella de sus archivos. Si la del disco cambia, hay una actualización
// copiada que este proceso todavía no usa (hace falta reiniciar).
function serverBuild() {
  const h = crypto.createHash('sha1');
  const files = ['package.json', ...fs.readdirSync(path.join(ROOT, 'server')).filter((f) => f.endsWith('.js')).sort().map((f) => `server/${f}`)];
  for (const f of files) {
    h.update(f);
    try { h.update(fs.readFileSync(path.join(ROOT, f))); } catch { /* archivo quitado */ }
  }
  return h.digest('hex').slice(0, 12);
}
const RUNNING_BUILD = serverBuild();
const realtime = attachRealtime(io, store, { build: RUNNING_BUILD });

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // YouTube exige que su reproductor incrustado reciba el origen de la página (Referer).
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// ---------- Archivos estáticos ----------
const pub = path.join(ROOT, 'public');
const nm = path.join(ROOT, 'node_modules');
app.use('/static', express.static(pub)); // sin caché larga: tras actualizar, los navegadores cogen el código nuevo
app.get('/vendor/konva.min.js', (req, res) => res.sendFile(path.join(nm, 'konva', 'konva.min.js')));
app.use('/fonts/alegreya', express.static(path.join(nm, '@fontsource', 'alegreya', 'files'), { maxAge: '30d' }));
app.use('/fonts/alegreya-sans', express.static(path.join(nm, '@fontsource', 'alegreya-sans', 'files'), { maxAge: '30d' }));
app.get('/', (req, res) => res.sendFile(path.join(pub, 'index.html')));
app.get('/c/:cid', (req, res) => {
  if (!store.get(req.params.cid)) return res.status(404).sendFile(path.join(pub, 'index.html'));
  res.sendFile(path.join(pub, 'table.html'));
});

// ---------- Autenticación ----------
const cookieName = (cid) => `hoguera_${cid}`;

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

function auth(req, cid) {
  const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const token = bearer || readCookie(req, cookieName(cid));
  const payload = verifyToken(token);
  return payload && payload.cid === cid ? payload : null;
}

// ---------- Cuentas ----------
const SESSION_COOKIE = 'hoguera_session';
const SESSION_TTL = 1000 * 60 * 60 * 24 * 60;

function sessionUser(req) {
  const payload = verifyToken(readCookie(req, SESSION_COOKIE));
  if (!payload || payload.kind !== 'session') return null;
  return accounts.get(payload.uid);
}

function setSession(req, res, user) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  const token = signToken({ kind: 'session', uid: user.id }, SESSION_TTL);
  res.append('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL / 1000}${secure}`);
}

// Qué es esta cuenta en esta campaña: 'dm', 'player' o nada.
function membership(c, user) {
  if (!c || !user) return null;
  if (c.owner === user.id) return 'dm';
  return c.members?.[user.id] || null;
}

function campaignCookie(req, res, c, payload) {
  const token = signToken({ cid: c.id, ...payload });
  const secure = req.secure ? '; Secure' : '';
  res.append('Set-Cookie', `${cookieName(c.id)}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}${secure}`);
  return token;
}

const requireDM = (req, res, next) => {
  const a = auth(req, req.params.cid);
  if (!a || a.role !== 'dm') return res.status(403).json({ error: 'Solo el DM puede hacer eso' });
  req.user = a;
  next();
};

app.use('/api', express.json({ limit: '60mb' }));

app.get('/api/me', (req, res) => {
  const user = sessionUser(req);
  res.json({ user: accounts.publicUser(user), setup: accounts.isEmpty, openRegistration: accounts.settings.openRegistration, settings: user?.admin ? accounts.settings : undefined });
});

// Primera cuenta del servidor: se reclama con la contraseña de administrador y se queda las campañas que ya hubiera.
app.post('/api/setup', (req, res) => {
  const ip = clientIp(req);
  if (!accounts.isEmpty) return res.status(409).json({ error: 'Este servidor ya tiene cuentas. Inicia sesión.' });
  if (isBlocked(ip)) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
  const { adminPassword, username, name, password } = req.body || {};
  if (adminPassword !== ADMIN_PASSWORD) { registerFailure(ip); return res.status(403).json({ error: 'La contraseña de administrador no es correcta' }); }
  const error = accounts.validate({ username, name, password });
  if (error) return res.status(400).json({ error });
  clearFailures(ip);
  const user = accounts.create({ username, name, password, admin: true });
  for (const c of store.campaigns.values()) {
    if (!c.owner) { c.owner = user.id; c.members = { ...(c.members || {}), [user.id]: 'dm' }; store.saveNow(c.id); }
  }
  setSession(req, res, user);
  res.json({ user: accounts.publicUser(user) });
});

app.post('/api/register', (req, res) => {
  const ip = clientIp(req);
  if (accounts.isEmpty) return res.status(409).json({ error: 'Primero hay que preparar el servidor' });
  if (!accounts.settings.openRegistration) return res.status(403).json({ error: 'El administrador ha cerrado el registro de cuentas nuevas' });
  if (isBlocked(ip)) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
  const { username, name, password } = req.body || {};
  const error = accounts.validate({ username, name, password });
  if (error) return res.status(400).json({ error });
  const user = accounts.create({ username, name, password });
  setSession(req, res, user);
  res.json({ user: accounts.publicUser(user) });
});

app.post('/api/login', (req, res) => {
  const ip = clientIp(req);
  if (isBlocked(ip)) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
  const user = accounts.check(req.body?.username, String(req.body?.password || ''));
  if (!user) { registerFailure(ip); return res.status(403).json({ error: 'Usuario o contraseña incorrectos' }); }
  clearFailures(ip);
  setSession(req, res, user);
  res.json({ user: accounts.publicUser(user) });
});

app.post('/api/logout', (req, res) => {
  res.append('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ ok: true });
});

app.post('/api/me', (req, res) => {
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: 'Inicia sesión' });
  const { name, password, currentPassword } = req.body || {};
  if (password) {
    if (!accounts.check(user.username, String(currentPassword || ''))) return res.status(403).json({ error: 'La contraseña actual no es correcta' });
    if (String(password).length < 6) return res.status(400).json({ error: 'La contraseña nueva debe tener al menos 6 caracteres' });
  }
  accounts.update(user.id, { ...(name ? { name } : {}), ...(password ? { password } : {}) });
  res.json({ user: accounts.publicUser(accounts.get(user.id)) });
});

// ¿Está el servidor al día con los archivos del disco? Y, si no, reiniciarlo desde la web.
app.get('/api/version', (req, res) => {
  res.json({ running: RUNNING_BUILD, disk: serverBuild(), canRestart: process.env.CE_SUPERVISED === '1' });
});

app.post('/api/admin/restart', (req, res) => {
  const user = sessionUser(req);
  if (!user?.admin) return res.status(403).json({ error: 'Solo el administrador del servidor puede reiniciarlo' });
  if (process.env.CE_SUPERVISED !== '1') return res.status(409).json({ error: 'Este arranque no permite reiniciar desde la web: cierra la ventana del servidor y vuelve a abrir iniciar.bat.' });
  res.json({ ok: true });
  console.log(`  Reinicio pedido desde la web por ${user.name}`);
  setTimeout(() => { store.flushAll(); process.exit(75); }, 250);
});

app.post('/api/admin/settings', (req, res) => {
  const user = sessionUser(req);
  if (!user?.admin) return res.status(403).json({ error: 'Solo el administrador del servidor' });
  res.json({ settings: accounts.setSettings(req.body || {}) });
});

// Tus campañas: las que creaste y en las que has entrado con tu cuenta.
app.get('/api/my/campaigns', (req, res) => {
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: 'Inicia sesión' });
  const list = [];
  for (const c of store.campaigns.values()) {
    const role = membership(c, user);
    if (!role) continue;
    const active = c.scenes.find((s) => s.id === c.activeSceneId);
    const cover = active?.items.find((i) => i.kind === 'image' && i.layer === 'map' && !i.hidden)?.src || null;
    list.push({ id: c.id, name: c.name, role, owner: c.owner === user.id, updatedAt: c.updatedAt, scene: active?.name || '', cover, bg: active?.bg || null });
  }
  list.sort((a, b) => b.updatedAt - a.updatedAt);
  res.json({ campaigns: list });
});

app.post('/api/my/campaigns', (req, res) => {
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: 'Inicia sesión' });
  if (!accounts.canCreate(user)) return res.status(403).json({ error: 'El administrador no ha permitido que tu cuenta cree campañas' });
  const name = String(req.body?.name || '').trim().slice(0, 100);
  const playerPassword = String(req.body?.playerPassword || '');
  if (!name) return res.status(400).json({ error: 'Ponle un nombre a la campaña' });
  if (playerPassword.length < 3) return res.status(400).json({ error: 'La contraseña de jugadores debe tener al menos 3 caracteres' });
  // Tú entras con tu cuenta; la contraseña de DM se genera al azar (puedes poner una en Ajustes para un codirector).
  const c = store.create({ name, playerHash: hashPassword(playerPassword), dmHash: hashPassword(crypto.randomBytes(18).toString('base64url')), owner: user.id });
  res.json({ id: c.id, url: `/c/${c.id}` });
});

// Entrar directamente en una campaña tuya, sin contraseña de campaña.
app.post('/api/c/:cid/enter', (req, res) => {
  const c = store.get(req.params.cid);
  if (!c) return res.status(404).json({ error: 'No existe esa mesa' });
  const user = sessionUser(req);
  const role = membership(c, user);
  if (!role) return res.status(403).json({ error: 'Tu cuenta no está en esta campaña' });
  const token = campaignCookie(req, res, c, { role, name: user.name, uid: user.id });
  res.json({ token, role, name: user.name, color: colorFor(user.name) });
});

app.post('/api/campaigns', (req, res) => {
  const ip = clientIp(req);
  if (isBlocked(ip)) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
  const { adminPassword, name, playerPassword, dmPassword } = req.body || {};
  if (adminPassword !== ADMIN_PASSWORD) {
    registerFailure(ip);
    return res.status(403).json({ error: 'La contraseña de administrador no es correcta' });
  }
  clearFailures(ip);
  if (!playerPassword || !dmPassword || String(playerPassword).length < 3 || String(dmPassword).length < 3) {
    return res.status(400).json({ error: 'Las contraseñas deben tener al menos 3 caracteres' });
  }
  if (playerPassword === dmPassword) return res.status(400).json({ error: 'La contraseña del DM tiene que ser distinta de la de jugadores' });
  const c = store.create({ name: String(name || '').slice(0, 100), playerHash: hashPassword(playerPassword), dmHash: hashPassword(dmPassword) });
  res.json({ id: c.id, url: `/c/${c.id}` });
});

app.post('/api/admin/campaigns', (req, res) => {
  const ip = clientIp(req);
  if (isBlocked(ip)) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
  if (req.body?.adminPassword !== ADMIN_PASSWORD) {
    registerFailure(ip);
    return res.status(403).json({ error: 'La contraseña de administrador no es correcta' });
  }
  res.json({ campaigns: store.list().sort((a, b) => b.updatedAt - a.updatedAt) });
});

// IP real de quien conecta. Detrás de Tailscale Funnel, Cloudflare Tunnel o Caddy en el mismo
// equipo, todas las peticiones llegan desde 127.0.0.1: el proxy añade la IP real al final de
// X-Forwarded-For. Solo se lee esa cabecera si la conexión viene del propio equipo.
function clientIp(req) {
  const remote = req.socket?.remoteAddress || '';
  const local = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  const xff = req.headers['x-forwarded-for'];
  if (local && typeof xff === 'string' && xff.trim()) return xff.split(',').pop().trim();
  return req.ip || remote;
}

// ---------- Dirección pública (la que se da a los jugadores) ----------
const SERVER_CFG = path.join(DATA_DIR, 'server.json');
let serverCfg = {};
try { serverCfg = JSON.parse(fs.readFileSync(SERVER_CFG, 'utf8')); } catch { serverCfg = {}; }
const publicUrl = () => serverCfg.publicUrl || (process.env.PUBLIC_URL || '').replace(/\/+$/, '');

app.get('/api/c/:cid/invite', requireDM, (req, res) => {
  const base = publicUrl();
  res.json({ code: req.params.cid, publicUrl: base, link: base ? `${base}/c/${req.params.cid}` : null });
});

app.post('/api/c/:cid/invite', requireDM, (req, res) => {
  const raw = String(req.body?.publicUrl || '').trim().replace(/\/+$/, '');
  if (raw) {
    let url;
    try { url = new URL(raw); } catch { return res.status(400).json({ error: 'Escribe una dirección completa, por ejemplo https://tuservidor.ts.net' }); }
    if (!/^https?:$/.test(url.protocol)) return res.status(400).json({ error: 'La dirección tiene que empezar por https://' });
    serverCfg.publicUrl = url.origin;
  } else {
    delete serverCfg.publicUrl;
  }
  fs.writeFileSync(SERVER_CFG, JSON.stringify(serverCfg, null, 2));
  const base = publicUrl();
  res.json({ ok: true, code: req.params.cid, publicUrl: base, link: base ? `${base}/c/${req.params.cid}` : null });
});

app.get('/api/c/:cid/info', (req, res) => {
  const c = store.get(req.params.cid);
  if (!c) return res.status(404).json({ error: 'No existe esa mesa' });
  const user = sessionUser(req);
  res.json({ id: c.id, name: c.name, user: user ? { name: user.name } : null, member: membership(c, user) });
});

app.post('/api/c/:cid/join', (req, res) => {
  const ip = clientIp(req);
  const c = store.get(req.params.cid);
  if (!c) return res.status(404).json({ error: 'No existe esa mesa' });
  if (isBlocked(ip)) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
  const user = sessionUser(req);
  const name = user ? user.name : String(req.body?.name || '').trim().replace(/\s+/g, ' ').slice(0, 30);
  const password = String(req.body?.password || '');
  if (!name) return res.status(400).json({ error: 'Escribe tu nombre' });
  let role = null;
  if (verifyPassword(password, c.auth.dm)) role = 'dm';
  else if (verifyPassword(password, c.auth.player)) role = 'player';
  if (!role) {
    registerFailure(ip);
    return res.status(403).json({ error: 'Contraseña incorrecta' });
  }
  clearFailures(ip);
  if (user && c.owner !== user.id && c.members?.[user.id] !== 'dm') {
    c.members = { ...(c.members || {}), [user.id]: role };
    store.saveNow(c.id);
  }
  const token = campaignCookie(req, res, c, { role, name, ...(user ? { uid: user.id } : {}) });
  res.json({ token, role, name, color: colorFor(name) });
});

app.get('/api/c/:cid/me', (req, res) => {
  const a = auth(req, req.params.cid);
  if (!a) return res.status(401).json({ error: 'Sesión caducada' });
  // Renueva la cookie (útil si el token venía del almacenamiento local).
  const c = store.get(req.params.cid);
  const token = campaignCookie(req, res, c, { role: a.role, name: a.name, ...(a.uid ? { uid: a.uid } : {}) });
  res.json({ role: a.role, name: a.name, token });
});

app.post('/api/c/:cid/password', requireDM, (req, res) => {
  const c = store.get(req.params.cid);
  const { playerPassword, dmPassword } = req.body || {};
  if (playerPassword && String(playerPassword).length < 3) return res.status(400).json({ error: 'Mínimo 3 caracteres' });
  if (dmPassword && String(dmPassword).length < 3) return res.status(400).json({ error: 'Mínimo 3 caracteres' });
  const nextPlayer = playerPassword || null;
  const nextDm = dmPassword || null;
  if (nextPlayer && nextDm && nextPlayer === nextDm) return res.status(400).json({ error: 'Deben ser distintas' });
  if (nextPlayer && verifyPassword(nextPlayer, c.auth.dm)) return res.status(400).json({ error: 'Esa es la contraseña del DM' });
  if (nextDm && verifyPassword(nextDm, c.auth.player)) return res.status(400).json({ error: 'Esa es la contraseña de jugadores' });
  if (nextPlayer) c.auth.player = hashPassword(nextPlayer);
  if (nextDm) c.auth.dm = hashPassword(nextDm);
  store.saveNow(c.id);
  res.json({ ok: true });
});

// ---------- Archivos de la campaña ----------
const TYPE_BY_MIME = (mime) => {
  if (/^image\/(png|jpe?g|gif|webp|avif|svg\+xml)$/.test(mime)) return 'image';
  if (/^audio\//.test(mime)) return 'audio';
  if (mime === 'application/pdf') return 'pdf';
  return null;
};

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = store.assetsDir(req.params.cid);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      const ext = (path.extname(file.originalname || '').toLowerCase().match(/^\.[a-z0-9]{1,5}$/) || [''])[0];
      cb(null, `${uid()}${ext}`);
    },
  }),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 50 },
  fileFilter: (req, file, cb) => cb(null, !!TYPE_BY_MIME(file.mimetype)),
});

function fixName(name) {
  // Multer entrega el nombre en latin1; se recupera el UTF-8 (tildes, ñ).
  try {
    const utf = Buffer.from(name, 'latin1').toString('utf8');
    return utf.includes('\uFFFD') ? name : utf;
  } catch {
    return name;
  }
}

app.post('/api/c/:cid/assets', requireDM, upload.array('files', 50), (req, res) => {
  const c = store.get(req.params.cid);
  const folder = String(req.body?.folder || '').slice(0, 60);
  const added = (req.files || []).map((f) => ({
    id: uid(),
    name: fixName(f.originalname).replace(/\.[^.]+$/, '').slice(0, 120) || 'archivo',
    type: TYPE_BY_MIME(f.mimetype),
    mime: f.mimetype,
    file: f.filename,
    size: f.size,
    folder,
    createdAt: Date.now(),
  }));
  c.assets.push(...added);
  store.touch(c.id);
  realtime.push(c, ['assets']);
  res.json({ assets: added, rejected: Math.max(0, (Number(req.headers['x-file-count']) || added.length) - added.length) });
});

app.get('/files/:cid/:file', (req, res) => {
  const { cid, file } = req.params;
  if (!auth(req, cid) && !membership(store.get(cid), sessionUser(req))) return res.status(401).send('Necesitas entrar en la mesa');
  if (!/^[a-zA-Z0-9._-]{1,120}$/.test(file)) return res.status(400).end();
  const full = path.join(store.assetsDir(cid), file);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.sendFile(full);
});

// ---------- Exportar / importar sesiones ----------
app.get('/api/c/:cid/export', requireDM, (req, res) => {
  const c = store.get(req.params.cid);
  const { auth: _a, owner: _o, members: _m, ...state } = c;
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  res.setHeader('Content-Disposition', `attachment; filename="critical-experience-${c.id}-${stamp}.json"`);
  res.json({ meta: { label: c.name, exportedAt: Date.now() }, state });
});

app.get('/api/c/:cid/snapshots/:sid/download', requireDM, async (req, res) => {
  const snap = await store.readSnapshot(req.params.cid, req.params.sid);
  if (!snap) return res.status(404).end();
  res.setHeader('Content-Disposition', `attachment; filename="critical-experience-${req.params.sid}.json"`);
  res.json(snap);
});

app.post('/api/c/:cid/import', requireDM, async (req, res) => {
  try {
    const meta = await store.importSnapshot(req.params.cid, req.body);
    res.json({ ok: true, meta });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.use((err, req, res, _next) => {
  if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: `Archivo demasiado grande (máximo ${MAX_UPLOAD_MB} MB)` });
  console.error(err);
  res.status(500).json({ error: 'Error del servidor' });
});

// ---------- Configuración desde .env (PUERTO, contraseña de admin…) ----------
function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}

// ---------- Arranque y cierre ordenado ----------
server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  CRITICAL EXPERIENCE está en marcha');
  console.log(`  · Dirección:   ${useHttps ? 'https' : 'http'}://localhost:${PORT}`);
  if (publicUrl()) console.log(`  · Para tus jugadores: ${publicUrl()}`);
  console.log(`  · Datos en:    ${DATA_DIR}`);
  console.log(`  · Campañas:    ${loaded}`);
  console.log(`  · Contraseña de administrador (para crear campañas): ${process.env.ADMIN_PASSWORD ? '(la de ADMIN_PASSWORD)' : ADMIN_PASSWORD}`);
  console.log('');
});

function shutdown() {
  console.log('Guardando campañas antes de cerrar…');
  store.flushAll();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGBREAK', shutdown); // Ctrl+Break en Windows
process.on('SIGHUP', shutdown); // cerrar la ventana de la consola en Windows
