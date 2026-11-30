// ============================================================================
// Ponte entre o Elo e o helper nativo (native/EloAudioCapture.cs).
//
// O helper escreve PCM cru no stdout. Aqui a gente:
//   1. sobe o processo com o alvo certo (janela do jogo, ou "tudo menos o Elo");
//   2. espera a linha {"type":"ready"} no stderr;
//   3. corta o stdout em quadros inteiros e repassa para a página.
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

/** Loopback por processo existe a partir do Windows 10 2004 (build 19041). */
function isSupported(app) {
  if (process.platform !== 'win32') return false;
  const build = Number(os.release().split('.')[2] || 0);
  return build >= 19041 && existsSync(helperPath(app));
}

class AppAudioCapture {
  constructor(app) {
    this.app = app;
    this.proc = null;
  }

  /**
   * @param {{ hwnd?: number, pid?: number, mode: 'include' | 'exclude' }} target
   * @param {(chunk: Buffer) => void} onChunk
   * @param {(info: { code: number | null, reason?: string }) => void} onEnd
   */
  start(target, onChunk, onEnd) {
    this.stop();
    const args = ['--mode', target.mode, '--rate', '48000'];
    if (target.hwnd) args.push('--hwnd', String(target.hwnd));
    else args.push('--pid', String(target.pid));

    const proc = spawn(helperPath(this.app), args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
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
      }, 6000);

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
              reject(new Error(lastError));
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
