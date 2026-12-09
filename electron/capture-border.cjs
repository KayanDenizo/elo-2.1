// ============================================================================
// Transmissão sem a moldura amarela do Windows 11.
//
// Ao capturar uma janela, o Windows desenha uma borda amarela em volta dela.
// Para tirar, duas coisas:
//   1. o Chromium tem que pedir "sem moldura" (o switch abaixo, antes do ready);
//   2. o app tem que ter a autorização "Borderless" — o elo-capture-access.exe
//      pede uma vez.
// Na edição da Store não pede: o pacote precisaria declarar
// graphicsCaptureWithoutBorder, e com ela o envio travou na validação da
// Microsoft. Lá, e se algo falhar (Windows 10, Smart App Control, pessoa negou),
// a moldura continua e a transmissão segue normal.
// ============================================================================

const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');

function exePath(app) {
  return app.isPackaged
    ? path.join(process.resourcesPath || '', 'native', 'elo-capture-access.exe')
    : path.join(app.getAppPath(), 'native', 'bin', 'elo-capture-access.exe');
}

/** Chamar antes do app.whenReady(). */
function disableCaptureBorder(app) {
  if (process.platform !== 'win32') return;
  app.commandLine.appendSwitch('disable-features', 'WebRtcWgcRequireBorder');
}

let asked = null;

/** Pede a autorização uma vez por execução. Não bloqueia nada. */
function requestBorderless(app) {
  if (process.platform !== 'win32' || process.windowsStore) return Promise.resolve({ ok: false, reason: 'store' });
  if (asked) return asked;
  asked = new Promise((resolve) => {
    const exe = exePath(app);
    if (!existsSync(exe)) return resolve({ ok: false, reason: 'missing' });
    let out = '';
    let child;
    try {
      child = spawn(exe, [], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return resolve({ ok: false, reason: 'spawn' });
    }
    const timer = setTimeout(() => child.kill(), 65_000);
    child.stdout.on('data', (d) => (out += d));
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ ok: false, reason: 'spawn' });
    });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(out.trim()));
      } catch {
        resolve({ ok: false, reason: 'output' });
      }
    });
  }).then((res) => {
    if (!res.ok || res.status !== 'Allowed') console.log('[elo] transmissão sem moldura indisponível:', res);
    return res;
  });
  return asked;
}

module.exports = { disableCaptureBorder, requestBorderless };
