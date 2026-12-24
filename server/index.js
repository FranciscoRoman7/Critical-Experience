// Arranque de CRITICAL EXPERIENCE.
// Lanza el servidor (app.js) y lo vuelve a lanzar cuando pide reiniciarse para aplicar
// una actualización (sale con el código 75). Así el DM puede reiniciar desde la web.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const RESTART = 75;
const isWindows = process.platform === 'win32';
let child = null;
let stopping = false;

function start() {
  child = spawn(process.execPath, [path.join(here, 'app.js')], { stdio: 'inherit', env: { ...process.env, CE_SUPERVISED: '1' } });
  child.on('exit', (code, signal) => {
    if (code === RESTART && !stopping) {
      console.log('\n  Reiniciando para aplicar la actualización…\n');
      setTimeout(start, 300);
      return;
    }
    process.exit(code ?? (signal ? 1 : 0));
  });
}

// Al cerrar: en Windows la consola avisa a los dos procesos a la vez, así que se espera
// a que el servidor guarde y salga; en Linux o Docker se le reenvía la señal.
function stop(sig) {
  stopping = true;
  if (!child || child.exitCode !== null) process.exit(0);
  if (!isWindows) child.kill(sig);
  setTimeout(() => { if (child.exitCode === null) child.kill(); }, 10000).unref();
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) process.on(sig, () => stop(sig));

start();
