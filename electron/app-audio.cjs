// ============================================================================
// Ponte entre o Elo e o helper nativo (native/EloAudioCapture.cs).
//
// O helper escreve PCM cru no stdout. Aqui a gente:
//   1. sobe o processo com o alvo certo (janela do jogo, "tudo menos o Elo",
//      ou um programa pelo nome — o Spotify do DJ);
//   2. espera a linha {"type":"ready"} no stderr;
//   3. corta o stdout em quadros inteiros e repassa para a página.
//
// Dois jeitos de rodar o MESMO código C#:
//   · o .exe compilado (native/bin/elo-audio-capture.exe) — o normal;
//   · o Windows PowerShell compilando o .cs na hora (Add-Type). É o plano B
//     para PCs com o "Smart App Control" ligado, que bloqueia qualquer .exe
//     sem assinatura digital — e o nosso helper não tem.
// ============================================================================

const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function helperPath(app) {
  const packaged = path.join(process.resourcesPath || '', 'native', 'elo-audio-capture.exe');
  const dev = path.join(app.getAppPath(), 'native', 'bin', 'elo-audio-capture.exe');
  return app.isPackaged ? packaged : dev;
}

function sourcePath(app) {
  const packaged = path.join(process.resourcesPath || '', 'native', 'EloAudioCapture.cs');
  const dev = path.join(app.getAppPath(), 'native', 'EloAudioCapture.cs');
  return app.isPackaged ? packaged : dev;
}

/** Loopback por processo existe a partir do Windows 10 2004 (build 19041). */
function isSupported(app) {
  if (process.platform !== 'win32') return false;
  const build = Number(os.release().split('.')[2] || 0);
  return build >= 19041 && (existsSync(helperPath(app)) || existsSync(sourcePath(app)));
}

/** O Windows recusou rodar o .exe (Smart App Control / política de aplicativo). */
function looksBlocked(err) {
  return Boolean(err && ['UNKNOWN', 'EACCES', 'EPERM', 'ENOENT'].includes(err.code));
}

// Descobre uma vez por sessão: se o .exe foi barrado, vai direto de PowerShell.
let exeBlocked = false;

function helperArgs(target) {
  const args = ['--mode', target.mode === 'exclude' ? 'exclude' : 'include', '--rate', '48000'];
  if (target.hwnd) args.push('--hwnd', String(Math.trunc(Number(target.hwnd))));
  else if (target.processName) {
    if (!/^[\w.-]+\.exe$/i.test(target.processName)) throw new Error('nome de programa inválido');
    args.push('--process-name', target.processName);
  } else args.push('--pid', String(Math.trunc(Number(target.pid))));
  return args;
}

function spawnExe(app, args) {
  return spawn(helperPath(app), args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
}

function spawnPowerShell(app, args) {
  const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    `Add-Type -TypeDefinition ([IO.File]::ReadAllText(${quote(sourcePath(app))}))`,
    `exit [Elo.Program]::Main(@(${args.map(quote).join(',')}))`,
  ].join('\n');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  // -Mta: a ativação do áudio (COM) quer um apartamento multithread, como o [MTAThread] do .exe.
  return spawn(exe, ['-NoProfile', '-NonInteractive', '-Mta', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
}

class AppAudioCapture {
  constructor(app) {
    this.app = app;
    this.proc = null;
  }

  /**
   * @param {{ hwnd?: number, pid?: number, processName?: string, mode: 'include' | 'exclude' }} target
   * @param {(chunk: Buffer) => void} onChunk
   * @param {(info: { code: number | null, reason?: string }) => void} onEnd
   */
  async start(target, onChunk, onEnd) {
    this.stop();
    const args = helperArgs(target);
    const useExe = !exeBlocked && existsSync(helperPath(this.app));
    if (useExe) {
      try {
        return await this.run(spawnExe(this.app, args), onChunk, onEnd, 6000);
      } catch (err) {
        if (!looksBlocked(err) || !existsSync(sourcePath(this.app))) throw err;
        exeBlocked = true;
        console.warn('[elo] o Windows bloqueou o elo-audio-capture.exe — usando o PowerShell.');
      }
    }
    if (!existsSync(sourcePath(this.app))) throw new Error('capturador de áudio não encontrado');
    // Compilar o .cs leva ~0,5–2 s na primeira vez.
    return this.run(spawnPowerShell(this.app, args), onChunk, onEnd, 15000);
  }

  run(proc, onChunk, onEnd, timeoutMs) {
    this.proc = proc;
    proc.stdin.on('error', () => {}); // helper já saiu: escrever/fechar o stdin dá EPIPE
    return new Promise((resolve, reject) => {
      let settled = false;
      let frameBytes = 8;
      let carry = Buffer.alloc(0);
      let stderrBuf = '';
      let lastError = null;

      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.stop();
        reject(new Error('O capturador de áudio não respondeu.'));
      }, timeoutMs);

      proc.stderr.setEncoding('utf8');
      proc.stderr.on('data', (text) => {
        stderrBuf += text;
        let nl;
        while ((nl = stderrBuf.indexOf('\n')) >= 0) {
          const line = stderrBuf.slice(0, nl).trim();
          stderrBuf = stderrBuf.slice(nl + 1);
          if (!line) continue;
          let msg;
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          if (msg.type === 'ready' && !settled) {
            settled = true;
            clearTimeout(timeout);
            frameBytes = msg.channels * (msg.format === 's16' ? 2 : 4);
            resolve({ format: msg.format, rate: msg.rate, channels: msg.channels, pid: msg.pid });
          } else if (msg.type === 'error') {
            lastError = msg.reason + (msg.hr ? ` (${msg.hr})` : '');
            if (!settled) {
              settled = true;
              clearTimeout(timeout);
              reject(new Error(msg.reason === 'not-running' ? 'not-running' : lastError));
            }
          }
        }
      });

      proc.stdout.on('data', (data) => {
        if (!settled) return;
        // Só repassa quadros inteiros (L+R); o resto espera o próximo pedaço.
        const buf = carry.length ? Buffer.concat([carry, data]) : data;
        const usable = buf.length - (buf.length % frameBytes);
        carry = usable < buf.length ? Buffer.from(buf.subarray(usable)) : Buffer.alloc(0);
        if (usable > 0) onChunk(buf.subarray(0, usable));
      });

      proc.on('error', (err) => {
        if (this.proc === proc) this.proc = null;
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(err);
        }
      });

      proc.on('exit', (code) => {
        if (this.proc === proc) this.proc = null;
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          reject(new Error(lastError || `capturador saiu com código ${code}`));
          return;
        }
        onEnd({ code, reason: lastError || undefined });
      });
    });
  }

  stop() {
    const proc = this.proc;
    this.proc = null;
    if (!proc) return;
    try {
      proc.stdin.end(); // o helper encerra sozinho quando o stdin fecha
    } catch {}
    setTimeout(() => {
      if (proc.exitCode === null) proc.kill();
    }, 800);
  }
}

module.exports = { AppAudioCapture, isSupported, helperPath };
