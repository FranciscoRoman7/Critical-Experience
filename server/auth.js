// Contraseñas (scrypt) y tokens firmados (HMAC) sin dependencias externas.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

let SECRET = null;

export function initSecret(dataDir) {
  const file = path.join(dataDir, 'secret.key');
  if (fs.existsSync(file)) {
    SECRET = fs.readFileSync(file);
  } else {
    SECRET = crypto.randomBytes(48);
    fs.writeFileSync(file, SECRET);
  }
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 32);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string' || !stored.includes(':')) return false;
  const [saltHex, hashHex] = stored.split(':');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(String(password ?? ''), Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

const b64 = (buf) => Buffer.from(buf).toString('base64url');

export function signToken(payload, ttlMs = 1000 * 60 * 60 * 24 * 30) {
  const body = b64(JSON.stringify({ ...payload, exp: Date.now() + ttlMs }));
  const sig = b64(crypto.createHmac('sha256', SECRET).update(body).digest());
  return `${body}.${sig}`;
}

export function verifyToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = b64(crypto.createHmac('sha256', SECRET).update(body).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

// Limitador sencillo de intentos fallidos por IP (fuerza bruta de contraseñas).
const failures = new Map();
const WINDOW = 10 * 60 * 1000;
const MAX_FAILS = 10;

export function isBlocked(ip) {
  const entry = failures.get(ip);
  if (!entry) return false;
  if (Date.now() - entry.first > WINDOW) {
    failures.delete(ip);
    return false;
  }
  return entry.count >= MAX_FAILS;
}

export function registerFailure(ip) {
  const entry = failures.get(ip);
  if (!entry || Date.now() - entry.first > WINDOW) failures.set(ip, { first: Date.now(), count: 1 });
  else entry.count += 1;
}

export function clearFailures(ip) {
  failures.delete(ip);
}

export function loadAdminPassword(dataDir) {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  const file = path.join(dataDir, 'admin-password.txt');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const generated = crypto.randomBytes(9).toString('base64url');
  fs.writeFileSync(file, generated + '\n');
  return generated;
}
