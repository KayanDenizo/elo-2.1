// ============================================================================
// Detecta quando a janela em primeiro plano é um jogo em tela cheia — é aí que
// a sobreposição aparece. Não existe API do Electron para olhar janelas de
// outros programas, então isto roda um trechinho de C# (user32.dll) pelo
// Windows PowerShell, que compila na hora. Mesmo truque do áudio: funciona em
// PC com Smart App Control, que bloqueia .exe sem assinatura.
//
// A cada 0,7 s: a janela da frente cobre o monitor inteiro? Só avisa quando
// muda. O PowerShell se encerra sozinho se o Electron morrer.
// ============================================================================

const { spawn } = require('node:child_process');
const path = require('node:path');

const CSHARP = String.raw`
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class EloForeground {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO info);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
  [DllImport("user32.dll")] static extern IntPtr GetDesktopWindow();

  public static string Probe() {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero) return "{\"fs\":false}";
    uint pid;
    GetWindowThreadProcessId(h, out pid);
    var cls = new StringBuilder(256);
    GetClassName(h, cls, 256);
    string c = cls.ToString();
    // Área de trabalho e barra de tarefas também "cobrem a tela" — não contam.
    bool shell = h == GetShellWindow() || h == GetDesktopWindow() || c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd";
    RECT r;
    GetWindowRect(h, out r);
    var mi = new MONITORINFO();
    mi.cbSize = Marshal.SizeOf(mi);
    GetMonitorInfo(MonitorFromWindow(h, 2), ref mi);
    RECT m = mi.rcMonitor;
    bool fs = !shell && r.L <= m.L && r.T <= m.T && r.R >= m.R && r.B >= m.B;
    return "{\"fs\":" + (fs ? "true" : "false") + ",\"pid\":" + pid + ",\"x\":" + m.L + ",\"y\":" + m.T + ",\"w\":" + (m.R - m.L) + ",\"h\":" + (m.B - m.T) + "}";
  }
}
`;

function script(parentPid) {
  return [
    '$ErrorActionPreference = "Stop"',
    '$ProgressPreference = "SilentlyContinue"',
    `Add-Type -TypeDefinition @'\n${CSHARP}\n'@`,
    '$last = ""',
    'while ($true) {',
    `  if (-not (Get-Process -Id ${Number(parentPid)} -ErrorAction SilentlyContinue)) { exit }`,
    '  $j = [EloForeground]::Probe()',
    '  if ($j -ne $last) { [Console]::Out.WriteLine($j); [Console]::Out.Flush(); $last = $j }',
    '  Start-Sleep -Milliseconds 700',
    '}',
  ].join('\n');
}

class ForegroundWatcher {
  /** @param {(info: {fs: boolean, pid?: number, x?: number, y?: number, w?: number, h?: number}) => void} onChange */
  constructor(onChange) {
    this.onChange = onChange;
    this.proc = null;
  }

  get running() {
    return Boolean(this.proc);
  }

  start() {
    if (this.proc || process.platform !== 'win32') return;
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const encoded = Buffer.from(script(process.pid), 'utf16le').toString('base64');
    const proc = spawn(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.proc = proc;
    let buf = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (text) => {
      buf += text;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        try {
          this.onChange(JSON.parse(line));
        } catch {}
      }
    });
    proc.stderr.on('data', (t) => {
      const text = String(t).trim();
      if (text && !text.includes('CLIXML') && !text.startsWith('<Objs')) console.warn('[sobreposição] detector:', text.slice(0, 300));
    });
    proc.on('error', () => {});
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
