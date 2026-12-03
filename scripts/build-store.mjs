// Gera o pacote da Microsoft Store.
//
//   npm run dist:store            → release/store/Sintonia-Store-<versão>.appx (o que sobe no Partner Center)
//   npm run dist:store -- --teste → o mesmo, com identidade de mentira, para conferir aqui
//
// Antes: preencha store/identity.json (Partner Center → Identidade do produto)
// e rode `npm run icons:store` se o ícone mudou.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const test = process.argv.includes('--teste');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

function fail(msg) {
  console.error(`\n  ✗ ${msg}\n`);
  process.exit(1);
}

if (process.platform !== 'win32') fail('O pacote da Store só sai no Windows.');
if (!existsSync(join(root, 'store', 'appx', 'StoreLogo.scale-100.png'))) fail('Faltam as imagens. Rode: npm run icons:store');
if (!test) {
  const id = JSON.parse(readFileSync(join(root, 'store', 'identity.json'), 'utf8'));
  const missing = ['identityName', 'publisher', 'publisherDisplayName'].filter((k) => !id[k]);
  if (missing.length) {
    fail(`Falta preencher em store/identity.json: ${missing.join(', ')}.\n    Os valores estão no Partner Center, em Gerenciamento de produtos → Identidade do produto.`);
  }
  if (!/^CN=/.test(id.publisher)) fail('"publisher" em store/identity.json precisa começar com CN=');
}

const run = (cmd, args, env) =>
  execFileSync(cmd, args, { cwd: root, stdio: 'inherit', shell: true, env: { ...process.env, ...env } });

run('npm', ['run', 'build:web']);
run('npm', ['run', 'build:native']);
run('npx', ['electron-builder', '--win', '--config', 'store/builder.cjs', '--publish', 'never'], { STORE_TEST: test ? '1' : '' });

const file = join('release', 'store', `Sintonia-Store-${test ? 'TESTE-' : ''}${version}.appx`);
if (!existsSync(join(root, file))) fail(`O electron-builder terminou, mas não achei ${file}.`);
console.log(`\n  ✓ ${file}`);
if (!test) console.log('    Suba esse arquivo no Partner Center, em Pacotes. Ele não abre com dois cliques: quem assina é a Microsoft.\n');
