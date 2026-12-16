// O edit do xeque-mate de cada servidor: o dono escolhe um trecho de música
// (WAV que o app recorta) e uma imagem com o lugar do rosto. Só quem pode
// editar o servidor troca; os arquivos ficam presos ao servidor na faxina.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { TERMS_VERSION } from '../../shared/protocol.ts';
import { createEloServer } from '../src/app.ts';
import { Store } from '../src/db.ts';
import { wavSeconds } from '../src/uploads.ts';

let root = '';
let base = '';
let close: () => void;
let uploadsDir = '';
let runGc: (ms?: number) => number;
const store = new Store('', ':memory:');

before(async () => {
  process.env.ELO_RATE_LIMIT = 'off';
  uploadsDir = mkdtempSync(join(tmpdir(), 'sintonia-mate-'));
  const { server, uploads } = createEloServer(store, { watchUpdates: false, uploadsDir });
  runGc = (ms?: number) => uploads.gc(ms);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  base = `${root}/api`;
  close = () => server.close();
});
after(() => close());

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: (text.startsWith('{') ? JSON.parse(text) : text) as any };
}
const raw = async (path: string, bytes: Uint8Array, token: string) => {
  const res = await fetch(base + path, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' }, body: bytes as unknown as BodyInit });
  return { status: res.status, json: (await res.json()) as any };
};
let seq = 0;
const person = async () => (await call('POST', '/auth/register', { username: `mate_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION })).json as { token: string; user: { id: string } };

/** WAV PCM mono 16 bits, 8 kHz, de `secs` segundos de silêncio */
function wav(secs: number) {
  const n = Math.round(8000 * secs) * 2;
  const b = new Uint8Array(44 + n);
  const v = new DataView(b.buffer);
  const put = (at: number, s: string) => [...s].forEach((c, i) => (b[at + i] = c.charCodeAt(0)));
  put(0, 'RIFF');
  v.setUint32(4, 36 + n, true);
  put(8, 'WAVE');
  put(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true);
  v.setUint32(28, 16000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  put(36, 'data');
  v.setUint32(40, n, true);
  return b;
}
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const fileOf = (url: string) => join(uploadsDir, url.split('/').pop()!);

test('lê a duração do WAV e recusa o que não é WAV PCM', () => {
  assert.equal(wavSeconds(wav(8)), 8);
  assert.equal(wavSeconds(PNG_1PX), null);
  const mp3ish = wav(1);
  mp3ish[20] = 85; // formato que não é PCM
  assert.equal(wavSeconds(mp3ish), null);
});

test('o dono troca a música e a imagem; quem é só membro não', async () => {
  const [dono, membro] = [await person(), await person()];
  const server = (await call('POST', '/servers', { name: 'Mate', template: 'games' }, dono.token)).json;
  const invite = (await call('POST', `/servers/${server.id}/invites`, {}, dono.token)).json;
  await call('POST', `/invites/${invite.code}/join`, {}, membro.token);
  assert.deepEqual(server.mate, { music: null, image: null, wall: null, shot3: null, shot4: null });

  assert.equal((await raw(`/servers/${server.id}/mate/music?name=x`, wav(8), membro.token)).status, 403);
  assert.equal((await raw(`/servers/${server.id}/mate/music`, wav(14), dono.token)).status, 400, 'passa de 13 s');
  assert.equal((await raw(`/servers/${server.id}/mate/music`, PNG_1PX, dono.token)).status, 400);
  const first = await raw(`/servers/${server.id}/mate/music?name=${encodeURIComponent('stress.mp3')}`, wav(12), dono.token);
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.equal(first.json.mate.music.name, 'stress.mp3');
  const file = await fetch(root + first.json.mate.music.url);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('access-control-allow-origin'), '*', 'o app do PC baixa com fetch');

  // a imagem: sobe em /uploads e depois marca o rosto
  const img = (await raw('/uploads?w=1&h=1&name=foto', PNG_1PX, dono.token)).json;
  const face = { x: 40, y: 30, r: 12 };
  assert.equal((await call('PUT', `/servers/${server.id}/mate/image`, { upload: img.id, face }, membro.token)).status, 403);
  assert.equal((await call('PUT', `/servers/${server.id}/mate/image`, { upload: 'nada', face }, dono.token)).status, 400);
  const withImage = await call('PUT', `/servers/${server.id}/mate/image`, { upload: img.id, face }, dono.token);
  assert.deepEqual(withImage.json.mate.image, { url: img.url, face });
  assert.deepEqual(store.serverFor(server.id, membro.user.id)!.mate!.image!.face, face, 'quem é membro recebe o edit do servidor');
  // a cena da lousa é outra imagem, com o rosto em outro lugar
  const wallImg = (await raw('/uploads?w=1&h=1&name=lousa', PNG_1PX, dono.token)).json;
  const wallFace = { x: 33, y: 45, r: 7 };
  assert.equal((await call('PUT', `/servers/${server.id}/mate/wall`, { upload: wallImg.id, face: wallFace }, membro.token)).status, 403);
  assert.equal((await call('PUT', `/servers/${server.id}/mate/outra`, { upload: wallImg.id, face: wallFace }, dono.token)).status, 404);
  assert.equal((await call('PUT', `/servers/${server.id}/mate/wall`, { upload: img.id, face: wallFace }, dono.token)).status, 400, 'a da mesa já está em uso');
  const withWall = await call('PUT', `/servers/${server.id}/mate/wall`, { upload: wallImg.id, face: wallFace }, dono.token);
  assert.deepEqual(withWall.json.mate.wall, { url: wallImg.url, face: wallFace });
  assert.deepEqual(withWall.json.mate.image, { url: img.url, face }, 'a da mesa continua');
  // as cenas 3 e 4, cada uma com a sua imagem
  const shotImgs = [(await raw('/uploads?w=1&h=1&name=c3', PNG_1PX, dono.token)).json, (await raw('/uploads?w=1&h=1&name=c4', PNG_1PX, dono.token)).json];
  assert.equal((await call('PUT', `/servers/${server.id}/mate/shot3`, { upload: shotImgs[0].id, face }, membro.token)).status, 403);
  await call('PUT', `/servers/${server.id}/mate/shot3`, { upload: shotImgs[0].id, face }, dono.token);
  const withShots = await call('PUT', `/servers/${server.id}/mate/shot4`, { upload: shotImgs[1].id, face: wallFace }, dono.token);
  assert.deepEqual(withShots.json.mate.shot3, { url: shotImgs[0].url, face });
  assert.deepEqual(withShots.json.mate.shot4, { url: shotImgs[1].url, face: wallFace });
  assert.equal(withShots.json.mate.wall.url, wallImg.url, 'a da lousa continua');

  // a faxina não leva o que está em uso; a música trocada fica solta e vai embora
  runGc(-1);
  assert.ok(existsSync(fileOf(first.json.mate.music.url)) && existsSync(fileOf(img.url)));
  const second = await raw(`/servers/${server.id}/mate/music?name=outra`, wav(5), dono.token);
  runGc(-1);
  assert.ok(!existsSync(fileOf(first.json.mate.music.url)), 'a música velha saiu');
  assert.ok(existsSync(fileOf(second.json.mate.music.url)));

  assert.ok(existsSync(fileOf(wallImg.url)), 'a da lousa fica');
  const cleared = await call('DELETE', `/servers/${server.id}/mate/image`, undefined, dono.token);
  assert.equal(cleared.json.mate.image, null);
  assert.equal(cleared.json.mate.wall.url, wallImg.url);
  runGc(-1);
  assert.ok(!existsSync(fileOf(img.url)));
  assert.ok(existsSync(fileOf(wallImg.url)));
  assert.equal((await call('DELETE', `/servers/${server.id}/mate/wall`, undefined, dono.token)).json.mate.wall, null);
  assert.equal((await call('DELETE', `/servers/${server.id}/mate/outra`, undefined, dono.token)).status, 404);
  runGc(-1);
  assert.ok(!existsSync(fileOf(wallImg.url)));
  assert.ok(existsSync(fileOf(shotImgs[0].url)) && existsSync(fileOf(shotImgs[1].url)), 'as cenas 3 e 4 ficam');
  await call('DELETE', `/servers/${server.id}/mate/shot3`, undefined, dono.token);
  assert.equal((await call('DELETE', `/servers/${server.id}/mate/shot4`, undefined, dono.token)).json.mate.shot4, null);
  runGc(-1);
  assert.ok(!existsSync(fileOf(shotImgs[0].url)) && !existsSync(fileOf(shotImgs[1].url)));
});
