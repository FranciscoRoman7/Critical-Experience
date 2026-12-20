// Cuentas de usuario: quién eres en este servidor y qué campañas son tuyas.
// Se guardan en data/users.json (contraseñas con scrypt, nunca en claro).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { hashPassword, verifyPassword } from './auth.js';

const USERNAME_RE = /^[a-z0-9._-]{3,30}$/;

export class Accounts {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'users.json');
    this.data = { users: [], settings: { openRegistration: true, anyoneCanCreate: false } };
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = { users: raw.users || [], settings: { ...this.data.settings, ...(raw.settings || {}) } };
    } catch { /* primera vez */ }
  }

  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    try { fs.renameSync(tmp, this.file); } catch { fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2)); fs.rmSync(tmp, { force: true }); }
  }

  get isEmpty() { return this.data.users.length === 0; }
  get settings() { return this.data.settings; }
  get(id) { return this.data.users.find((u) => u.id === id) || null; }
  byUsername(username) { return this.data.users.find((u) => u.username === String(username || '').trim().toLowerCase()) || null; }

  validate({ username, name, password }) {
    const u = String(username || '').trim().toLowerCase();
    if (!USERNAME_RE.test(u)) return 'El usuario debe tener entre 3 y 30 caracteres: letras sin tildes, números, punto, guion o guion bajo';
    if (this.byUsername(u)) return 'Ese nombre de usuario ya existe';
    if (String(password || '').length < 6) return 'La contraseña debe tener al menos 6 caracteres';
    const n = String(name || '').trim();
    if (n.length > 30) return 'El nombre visible puede tener como mucho 30 caracteres';
    return null;
  }

  create({ username, name, password, admin = false }) {
    const user = {
      id: crypto.randomUUID(),
      username: String(username).trim().toLowerCase(),
      name: String(name || '').trim().replace(/\s+/g, ' ').slice(0, 30) || String(username).trim(),
      hash: hashPassword(password),
      admin: !!admin,
      createdAt: Date.now(),
    };
    this.data.users.push(user);
    this.save();
    return user;
  }

  check(username, password) {
    const user = this.byUsername(username);
    // Se calcula el hash aunque el usuario no exista, para no revelar qué usuarios hay por el tiempo de respuesta.
    const ok = verifyPassword(password, user?.hash || 'aa:' + 'bb'.repeat(32));
    return ok && user ? user : null;
  }

  canCreate(user) { return !!user && (user.admin || this.settings.anyoneCanCreate); }

  update(id, patch) {
    const user = this.get(id);
    if (!user) return null;
    if ('name' in patch) user.name = String(patch.name || '').trim().replace(/\s+/g, ' ').slice(0, 30) || user.name;
    if ('password' in patch) user.hash = hashPassword(patch.password);
    this.save();
    return user;
  }

  setSettings(patch) {
    for (const k of ['openRegistration', 'anyoneCanCreate']) if (k in patch) this.settings[k] = !!patch[k];
    this.save();
    return this.settings;
  }

  publicUser(user) {
    return user ? { id: user.id, username: user.username, name: user.name, admin: user.admin, canCreate: this.canCreate(user) } : null;
  }
}
