// Publica uma versão nova do app para todo mundo se atualizar sozinho.
//
//   1. aumente "version" no package.json (ex.: 3.1.0 → 3.1.1)
//   2. npm run release:win
//   3. se o servidor da Sintonia roda em outra máquina, mande o conteúdo de
//      server/updates/ para a pasta de updates de lá (UPDATES_DIR).
//      Na Fly.io, use direto `npm run release:fly`, que faz tudo isso.
//
// O instalador + latest.yml + blockmap vão para server/updates/. O servidor
// percebe o latest.yml novo e avisa quem está com o app aberto na hora.

import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const release = join(root, 'release');
const updates = process.env.UPDATES_DIR || join(root, 'server', 'updates');

if (process.platform !== 'win32') {
  console.error('A atualização automática é feita pelo instalador do Windows: rode isto no Windows.');
  process.exit(1);
}

console.log(`\n  Sintonia ${pkg.version} — gerando o instalador…\n`);
if (!process.argv.includes('--skip-build')) execSync('npm run dist:win', { cwd: root, stdio: 'inherit' });

const yml = join(release, 'latest.yml');
if (!existsSync(yml)) {
  console.error('Não achei release/latest.yml. O electron-builder rodou com "publish" configurado?');
  process.exit(1);
}
const published = /^version:\s*(\S+)/m.exec(readFileSync(yml, 'utf8'))?.[1];
if (published !== pkg.version) {
  console.error(`release/latest.yml diz ${published}, mas o package.json diz ${pkg.version}. Rode o build de novo.`);
  process.exit(1);
}

mkdirSync(updates, { recursive: true });
// Tira instaladores antigos (o electron-updater só precisa do atual).
for (const f of readdirSync(updates)) {
  if (/\.(exe|blockmap)$/i.test(f)) rmSync(join(updates, f));
}
const files = readdirSync(release).filter((f) => f.endsWith(`${pkg.version}.exe`) || f.endsWith(`${pkg.version}.exe.blockmap`));
for (const f of files) copyFileSync(join(release, f), join(updates, f));
// O latest.yml por ÚLTIMO: é ele que dispara o aviso — o instalador já tem que estar lá.
copyFileSync(yml, join(updates, 'latest.yml'));

// Chamado pelo release:fly, isto é só a primeira metade: o aviso sai quando chegar na Fly.
const forFly = Boolean(process.env.SINTONIA_RELEASE_FLY);
console.log(`\n  ${forFly ? 'Gerado' : 'Publicado'} em ${updates}:`);
for (const f of [...files, 'latest.yml']) console.log(`    · ${f}`);
if (!forFly) console.log(`\n  Quem estiver com a Sintonia aberta vê "Atualizar para ${pkg.version}" em instantes.\n`);
