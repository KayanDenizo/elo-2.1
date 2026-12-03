// ============================================================================
// Detecta quando a janela em primeiro plano é um jogo em tela cheia — é aí que
// a sobreposição aparece. Quem olha é um programinha nosso (native/EloForeground.cs).
//
// Dois jeitos de rodar o MESMO código C#, igual ao áudio (app-audio.cjs):
//   · o .exe compilado — o normal;
//   · o Windows PowerShell compilando o .cs na hora, para PCs com Smart App
//     Control, que bloqueia .exe sem assinatura. Na versão da Microsoft Store
//     o pacote é assinado e o .cs nem vai junto: lá é sempre o .exe.
// ============================================================================

const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');

/** Arquivo em resources/native (instalado) ou native/ (dev). */
function nativeFile(app, name, devDir) {
  return app.isPackaged ? path.join(process.resourcesPath || '', 'native', name) : path.join(app.getAppPath(), 'native', devDir, name);
}
const exePath = (app) => nativeFile(app, 'elo-foreground.exe', 'bin');
const sourcePath = (app) => nativeFile(app, 'EloForeground.cs', '');

const BLOCKED = new Set(['UNKNOWN', 'EACCES', 'EPERM', 'ENOENT']);

function spawnPowerShell(app) {
  const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    `Add-Type -TypeDefinition ([IO.File]::ReadAllText(${quote(sourcePath(app))}))`,
    `exit [Elo.Foreground]::Main(@('--parent', '${process.pid}'))`,
  ].join('\n');
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return spawn(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
}

class ForegroundWatcher {
  /**
   * @param {import('electron').App} app
   * @param {(info: {fs: boolean, pid?: number, x?: number, y?: number, w?: number, h?: number}) => void} onChange
   */
  constructor(app, onChange) {
    this.app = app;
    this.onChange = onChange;
    this.proc = null;
    // Descobre uma vez por sessão: se o .exe foi barrado, vai direto de PowerShell.
    this.exeBlocked = false;
  }

  get running() {
    return Boolean(this.proc);
  }

  start() {
    if (this.proc || process.platform !== 'win32') return;
    const useExe = !this.exeBlocked && existsSync(exePath(this.app));
    if (!useExe && !existsSync(sourcePath(this.app))) return;
    const proc = useExe
      ? spawn(exePath(this.app), ['--parent', String(process.pid)], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
      : spawnPowerShell(this.app);
    this.proc = proc;
    let buf = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (text) => {
      buf += text;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line || this.proc !== proc) continue;
        try {
          this.onChange(JSON.parse(line));
        } catch {}
      }
    });
    proc.stderr.on('data', (t) => {
      const text = String(t).trim();
      if (text && !text.includes('CLIXML') && !text.startsWith('<Objs')) console.warn('[sobreposição] detector:', text.slice(0, 300));
    });
    proc.on('error', (err) => {
      if (this.proc !== proc) return;
      this.proc = null;
      if (useExe && BLOCKED.has(err.code) && existsSync(sourcePath(this.app))) {
        this.exeBlocked = true;
        console.warn('[sobreposição] o Windows bloqueou o elo-foreground.exe — usando o PowerShell.');
        this.start();
      }
    });
    proc.on('exit', () => {
      if (this.proc === proc) this.proc = null;
    });
  }

  stop() {
    const proc = this.proc;
    this.proc = null;
    if (proc && proc.exitCode === null) proc.kill();
    this.onChange({ fs: false });
  }
}

module.exports = { ForegroundWatcher };
