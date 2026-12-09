// Compila os ajudantes nativos (native/*.cs) com o csc.exe do .NET Framework 4,
// que vem instalado em todo Windows 10/11. Fora do Windows não faz nada:
// a captura por processo e a sobreposição no jogo são só do Windows.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const windir = process.env.WINDIR || 'C:\\Windows';
const winmd = (name) => join(windir, 'System32', 'WinMetadata', `${name}.winmd`);
const netfx = (name) => join(windir, 'Microsoft.NET', 'Framework64', 'v4.0.30319', name);
const HELPERS = [
  { src: 'EloAudioCapture.cs', out: 'elo-audio-capture.exe' },
  { src: 'EloForeground.cs', out: 'elo-foreground.exe' },
  // Usa a API do Windows (WinRT): precisa dos metadados dela para compilar.
  // Se faltar, a transmissão funciona do mesmo jeito, só com a moldura amarela.
  {
    src: 'EloCaptureAccess.cs',
    out: 'elo-capture-access.exe',
    refs: () => [
      winmd('Windows.Foundation'),
      winmd('Windows.Graphics'),
      winmd('Windows.Security'),
      netfx('System.Runtime.dll'),
      netfx('System.Runtime.WindowsRuntime.dll'),
    ],
    optional: true,
  },
];

if (process.platform !== 'win32') {
  console.log('[nativo] não é Windows — pulando.');
  process.exit(0);
}

const csc = [
  join(windir, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
  join(windir, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
].find(existsSync);

if (!csc) {
  console.error('[nativo] csc.exe não encontrado — a transmissão vai usar o loopback padrão (com eco).');
  process.exit(0);
}

mkdirSync(join(root, 'native', 'bin'), { recursive: true });
for (const helper of HELPERS) {
  const src = join(root, 'native', helper.src);
  const out = join(root, 'native', 'bin', helper.out);
  if (existsSync(out) && statSync(out).mtimeMs > statSync(src).mtimeMs && !process.argv.includes('--force')) {
    console.log(`[nativo] ${helper.out} já está atualizado.`);
    continue;
  }
  const refs = helper.refs?.() ?? [];
  const missing = refs.filter((r) => !existsSync(r));
  if (missing.length) {
    console.warn(`[nativo] pulando ${helper.out}: faltam ${missing.join(', ')}`);
    continue;
  }
  try {
    execFileSync(csc, ['/nologo', '/optimize+', '/target:exe', '/platform:anycpu', ...refs.map((r) => `/r:${r}`), `/out:${out}`, src], {
      stdio: 'inherit',
    });
  } catch (err) {
    if (!helper.optional) throw err;
    console.warn(`[nativo] ${helper.out} não compilou — segue sem ele.`);
    continue;
  }
  console.log(`[nativo] ok → ${out}`);
}
