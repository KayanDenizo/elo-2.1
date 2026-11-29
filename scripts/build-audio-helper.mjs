// Compila native/EloAudioCapture.cs com o csc.exe do .NET Framework 4,
// que vem instalado em todo Windows 10/11. Fora do Windows não faz nada:
// a captura por processo é uma API exclusiva do Windows.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'native', 'EloAudioCapture.cs');
const out = join(root, 'native', 'bin', 'elo-audio-capture.exe');

if (process.platform !== 'win32') {
  console.log('[audio-helper] não é Windows — pulando.');
  process.exit(0);
}

const windir = process.env.WINDIR || 'C:\\Windows';
const csc = [
  join(windir, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
  join(windir, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
].find(existsSync);

if (!csc) {
  console.error('[audio-helper] csc.exe não encontrado — a transmissão vai usar o loopback padrão (com eco).');
  process.exit(0);
}

if (existsSync(out) && statSync(out).mtimeMs > statSync(src).mtimeMs && !process.argv.includes('--force')) {
  console.log('[audio-helper] já está atualizado.');
  process.exit(0);
}

mkdirSync(dirname(out), { recursive: true });
execFileSync(csc, ['/nologo', '/optimize+', '/target:exe', '/platform:anycpu', `/out:${out}`, src], {
  stdio: 'inherit',
});
console.log(`[audio-helper] ok → ${out}`);
