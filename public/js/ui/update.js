// Aviso de actualización pendiente: cuando se copian archivos nuevos del servidor, el proceso
// que está en marcha sigue con los antiguos hasta que se reinicia. El administrador puede
// reiniciarlo desde aquí, sin estar delante del servidor.
import { h, icon, fill, confirmBox, toast } from '../util.js';
import { spinnerDie } from './flair.js';

async function version() {
  try {
    const res = await fetch('/api/version', { cache: 'no-store' });
    if (res.status === 404) return { outdated: true, old: true }; // servidor anterior a este aviso
    if (!res.ok) return null;
    const v = await res.json();
    return { ...v, outdated: v.running !== v.disk };
  } catch { return null; }
}

// canManage(): ¿puede esta persona reiniciar? (el administrador del servidor)
export function watchUpdates({ canManage }) {
  const bar = h('div.update-banner', { role: 'status', hidden: true });
  document.body.append(bar);
  let dismissed = false;
  let restarting = false;

  async function check() {
    if (restarting || dismissed) return;
    const v = await version();
    if (!v?.outdated) { bar.hidden = true; return; }
    const admin = await canManage();
    const canRestart = admin && v.canRestart;
    fill(bar,
      icon('sparkles', 16),
      h('span', v.old || !v.canRestart
        ? 'Hay una actualización instalada. Cierra la ventana del servidor y vuelve a abrir iniciar.bat para usarla.'
        : 'Hay una actualización del servidor lista para usarse.'),
      canRestart ? h('button.btn.small.primary', { type: 'button', onclick: restart }, icon('rotate-ccw', 14), 'Reiniciar ahora') : null,
      !canRestart && !v.old ? h('span.muted', 'Pide al administrador que reinicie el servidor.') : null,
      h('button.icon-btn', { type: 'button', title: 'Ocultar', 'aria-label': 'Ocultar el aviso', onclick: () => { dismissed = true; bar.hidden = true; } }, icon('x', 14)));
    bar.hidden = false;
  }

  async function restart() {
    if (!(await confirmBox('Todos los que estén en una mesa se desconectarán unos segundos y volverán a entrar solos. ¿Reiniciar el servidor ahora?', { okLabel: 'Reiniciar', title: 'Reiniciar el servidor' }))) return;
    restarting = true;
    fill(bar, spinnerDie(16), h('span', 'Reiniciando el servidor…'));
    try {
      const res = await fetch('/api/admin/restart', { method: 'POST' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'No se pudo reiniciar');
    } catch (err) {
      restarting = false;
      toast(err.message, 'error', 6000);
      return check();
    }
    // Esperar a que vuelva con la versión nueva y recargar la página.
    const started = Date.now();
    const wait = async () => {
      const v = await version();
      if (v && !v.outdated) { location.reload(); return; }
      if (Date.now() - started > 90000) {
        restarting = false;
        fill(bar, icon('x', 16), h('span', 'El servidor no ha vuelto a arrancar. Revisa su ventana.'));
        return;
      }
      setTimeout(wait, 1000);
    };
    setTimeout(wait, 1200);
  }

  check();
  setInterval(check, 3 * 60 * 1000);
  window.addEventListener('focus', check);
  return { check };
}
