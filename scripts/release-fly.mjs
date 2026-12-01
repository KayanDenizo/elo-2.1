// Publica uma versão nova do app no servidor da Fly.io, de uma vez só:
//
//   1. aumente "version" no package.json (ex.: 3.2.0 → 3.2.1)
//   2. npm run release:fly
//
// Gera o instalador (o mesmo do release:win), manda para o disco da Fly numa
// pasta à parte e só então troca: instalador primeiro, latest.yml por último
// (é ele que avisa quem está com o app aberto). No fim apaga os instaladores
// antigos, que ocupam uns 120 MB cada no disco de 1 GB.
//
//   --skip-build     reaproveita o instalador já gerado (ex.: o envio caiu no meio)
//   --mesma-versao   publica de novo a versão que o servidor já tem
//                    (quem já está nela NÃO recebe aviso nenhum)

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const skipBuild = args.includes('--skip-build');
const sameVersion = args.includes('--mesma-versao');

const REMOTE = '/data/updates';
const STAGE = `${REMOTE}/.novo`;
const local = join(root, 'server', 'updates');

function fail(msg) {
  console.error(`\n  ✗ ${msg}\n`);
  process.exit(1);
}

const app = /^app\s*=\s*["']([^"']+)["']/m.exec(readFileSync(join(root, 'fly.toml'), 'utf8'))?.[1];
if (!app) fail('Não achei o nome do app ("app = ...") no fly.toml.');
const site = `https://${app}.fly.dev`;

// O instalador da Fly põe o flyctl em ~/.fly/bin, que nem sempre está no PATH.
const flyBin =
  [process.env.FLYCTL, join(homedir(), '.fly', 'bin', process.platform === 'win32' ? 'flyctl.exe' : 'flyctl')].find(
    (p) => p && existsSync(p),
  ) ?? 'flyctl';

function fly(...a) {
  execFileSync(flyBin, [...a, '--app', app], { cwd: root, stdio: 'inherit' });
}
/** Roda um comando na máquina. Sem "$" nem "*": o texto passa por várias camadas de aspas. */
function remote(cmd) {
  fly('ssh', 'console', '--command', `sh -c '${cmd}'`);
}
function remoteFiles() {
  const out = execFileSync(flyBin, ['ssh', 'console', '--command', `ls -1 ${REMOTE}`, '--app', app], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return out.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^[\w.-]+$/.test(l));
}

/** 3.10.0 > 3.9.2: comparação numérica, parte por parte (igual à do app). */
function newer(a, b) {
  if (!a || !b) return Boolean(a);
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return false;
}

async function health() {
  // A primeira chamada também acorda a máquina, se ela estiver parada.
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`${site}/api/health`, { signal: AbortSignal.timeout(30_000) });
      if (r.ok) return await r.json();
      if (i >= 2) throw new Error(`HTTP ${r.status}`);
    } catch (err) {
      if (i >= 2) fail(`O servidor ${site} não respondeu (${err.message}). Veja com: fly status`);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
}

// ---------------------------------------------------------------- 1. versão
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const before = (await health()).latestApp;
console.log(`\n  Sintonia ${version} → ${site} (no ar agora: ${before ?? 'nenhuma'})`);
if (before && !newer(version, before) && !(sameVersion && version === before)) {
  fail(
    version === before
      ? `O servidor já tem a ${version}. Aumente a versão antes (ex.: npm version patch --no-git-tag-version)\n    ou rode com --mesma-versao para mandar de novo.`
      : `O servidor tem a ${before}, mais nova que a ${version} do package.json.`,
  );
}

// ---------------------------------------------------------------- 2. instalador
execFileSync(process.execPath, [join(root, 'scripts', 'release.mjs'), ...(skipBuild ? ['--skip-build'] : [])], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, UPDATES_DIR: local, SINTONIA_RELEASE_FLY: '1' },
});

const yml = readFileSync(join(local, 'latest.yml'), 'utf8');
const exe = /^path:\s*(\S+)/m.exec(yml)?.[1];
if (/^version:\s*(\S+)/m.exec(yml)?.[1] !== version || !exe) fail('server/updates/latest.yml não bate com o package.json.');
const files = [exe, `${exe}.blockmap`];
for (const f of [...files, 'latest.yml']) if (!existsSync(join(local, f))) fail(`Falta server/updates/${f}.`);
const size = statSync(join(local, exe)).size;

// ---------------------------------------------------------------- 3. envio
try {
  await health(); // o build demora: garante que a máquina está de pé
  console.log(`\n  Enviando para a Fly (${(size / 1048576).toFixed(0)} MB)…`);
  remote(`rm -rf ${STAGE} && mkdir -p ${STAGE}`);
  for (const f of [...files, 'latest.yml']) fly('ssh', 'sftp', 'put', join(local, f), `${STAGE}/${f}`);

  // Troca: "mv" na mesma pasta é instantâneo, então ninguém pega arquivo pela metade.
  console.log('\n  Publicando…');
  remote(
    `mv -f ${files.map((f) => `${STAGE}/${f}`).join(' ')} ${REMOTE}/ && mv -f ${STAGE}/latest.yml ${REMOTE}/latest.yml && rmdir ${STAGE}`,
  );

  const old = remoteFiles().filter((f) => /\.(exe|blockmap)$/i.test(f) && !files.includes(f));
  if (old.length) {
    console.log(`  Apagando versões antigas: ${old.join(', ')}`);
    remote(`rm -f ${old.map((f) => `${REMOTE}/${f}`).join(' ')}`);
  }
} catch {
  fail(
    'O envio parou no meio. A versão que já estava no ar continua valendo.\n    Rode de novo com: npm run release:fly -- --skip-build' +
      (sameVersion ? ' --mesma-versao' : ''),
  );
}

// ---------------------------------------------------------------- 4. confere
let live = null;
for (let i = 0; i < 10 && live !== version; i++) {
  await new Promise((r) => setTimeout(r, 1500));
  live = (await health()).latestApp;
}
const head = await fetch(`${site}/updates/${exe}`, { method: 'HEAD' });
const served = Number(head.headers.get('content-length'));
if (live !== version || served !== size) {
  fail(`Algo não bateu: o servidor diz ${live}, e o instalador lá tem ${served} bytes (aqui: ${size}).`);
}
console.log(`\n  ✓ Sintonia ${version} no ar. Quem estiver com o app aberto já recebe o aviso.`);
console.log(`    Link para quem ainda não tem: ${site}/updates/${exe}\n`);
