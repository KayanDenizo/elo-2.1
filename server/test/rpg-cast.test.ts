// A biblioteca de personagens do mestre (como a do Owlbear): sobe a imagem uma
// vez e vira peça em qualquer cena. Só o mestre vê a lista; a imagem fica
// presa ao servidor enquanto a biblioteca ou alguma peça usa.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { TERMS_VERSION } from '../../shared/protocol.ts';
import { createEloServer } from '../src/app.ts';
import { Store } from '../src/db.ts';

let base = '';
let close: () => void;
let uploadsDir = '';
let runGc: (ms?: number) => number;
const store = new Store('', ':memory:');

before(async () => {
  process.env.ELO_RATE_LIMIT = 'off';
  uploadsDir = mkdtempSync(join(tmpdir(), 'sintonia-cast-'));
  const { server, uploads } = createEloServer(store, { watchUpdates: false, uploadsDir });
  runGc = (ms?: number) => uploads.gc(ms);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  close = () => server.close();
});
after(() => close());

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as any };
}
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const upload = async (token: string, name: string) => {
  const res = await fetch(`${base}/uploads?w=1&h=1&name=${name}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' },
    body: PNG_1PX as unknown as BodyInit,
  });
  return (await res.json()) as { id: string; url: string };
};
const fileOf = (url: string) => join(uploadsDir, url.split('/').pop()!);
const reg = async (username: string) =>
  (await call('POST', '/auth/register', { username, password: 'teste-local-1', displayName: username, terms: TERMS_VERSION })).json.token as string;

test('o mestre guarda personagens com imagem e põe na mesa; o jogador não vê a lista', async () => {
  const gm = await reg('mestre_cast');
  const pl = await reg('jogador_cast');
  const srv = (await call('POST', '/servers', { name: 'Campanha', icon: null, template: 'games' }, gm)).json;
  const inv = (await call('POST', `/servers/${srv.id}/invites`, { maxUses: null, expiresInHours: null }, gm)).json;
  await call('POST', `/invites/${inv.code}/join`, {}, pl);
  const scene = (await call('PUT', `/servers/${srv.id}/rpg`, { on: true }, gm)).json.rpg.scene as string;

  const goblinPic = await upload(gm, 'goblin');
  const goblin = await call('POST', `/servers/${srv.id}/rpg/cast`, { name: 'Goblin', image: goblinPic.id, size: 1 }, gm);
  assert.equal(goblin.status, 201);
  assert.equal(goblin.json.image.url, goblinPic.url);
  assert.equal((await call('POST', `/servers/${srv.id}/rpg/cast`, { name: 'Goblin', image: goblinPic.id }, gm)).status, 400, 'a mesma imagem não entra duas vezes');

  // o jogador não sobe, não vê e não põe personagem da biblioteca
  const mine = await upload(pl, 'meu');
  assert.equal((await call('POST', `/servers/${srv.id}/rpg/cast`, { name: 'Eu', image: mine.id }, pl)).status, 403);
  assert.deepEqual((await call('GET', `/servers/${srv.id}/rpg`, undefined, pl)).json.cast, []);
  assert.equal((await call('GET', `/servers/${srv.id}/rpg`, undefined, gm)).json.cast.length, 1);
  assert.equal((await call('POST', `/rpg/scenes/${scene}/tokens`, { castId: goblin.json.id }, pl)).status, 403);

  // vira peça com a imagem e o nome do personagem; duas iguais podem
  const a = await call('POST', `/rpg/scenes/${scene}/tokens`, { castId: goblin.json.id, x: 2, y: 3 }, gm);
  assert.equal(a.status, 201);
  assert.equal(a.json.name, 'Goblin');
  assert.equal(a.json.image.url, goblinPic.url);
  assert.equal(a.json.castId, goblin.json.id);
  const b = await call('POST', `/rpg/scenes/${scene}/tokens`, { castId: goblin.json.id, x: 3, y: 3, hidden: true }, gm);
  assert.equal(b.status, 201);
  const renamed = await call('PATCH', `/rpg/scenes/${scene}/tokens/${b.json.id}`, { name: 'Goblin 2' }, gm);
  assert.equal(renamed.json.name, 'Goblin 2');
  const seen = (await call('GET', `/servers/${srv.id}/rpg`, undefined, pl)).json.scenes[0].tokens;
  assert.deepEqual(seen.map((t: any) => [t.name, t.image.url]), [['Goblin', goblinPic.url]], 'a escondida não aparece');

  // muda o nome na biblioteca: as peças continuam como estão
  assert.equal((await call('PATCH', `/servers/${srv.id}/rpg/cast/${goblin.json.id}`, { name: 'Goblin arqueiro' }, gm)).json.name, 'Goblin arqueiro');

  // tira da biblioteca: as peças ficam, e a imagem também, até a última peça sair
  assert.equal((await call('DELETE', `/servers/${srv.id}/rpg/cast/${goblin.json.id}`, undefined, gm)).status, 200);
  assert.equal((await call('POST', `/rpg/scenes/${scene}/tokens`, { castId: goblin.json.id }, gm)).status, 404);
  runGc(-1);
  assert.ok(existsSync(fileOf(goblinPic.url)), 'a peça ainda usa');
  await call('DELETE', `/rpg/scenes/${scene}/tokens/${a.json.id}`, undefined, gm);
  runGc(-1);
  assert.ok(existsSync(fileOf(goblinPic.url)), 'ainda tem a outra');
  await call('DELETE', `/rpg/scenes/${scene}/tokens/${b.json.id}`, undefined, gm);
  runGc(-1);
  assert.ok(!existsSync(fileOf(goblinPic.url)), 'sem ninguém usando, a imagem sai na faxina');

  // a da biblioteca fica na faxina
  const orcPic = await upload(gm, 'orc');
  await call('POST', `/servers/${srv.id}/rpg/cast`, { name: 'Orc', image: orcPic.id, size: 2 }, gm);
  runGc(-1);
  assert.ok(existsSync(fileOf(orcPic.url)));
});
