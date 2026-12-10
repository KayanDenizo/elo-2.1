// Foto animada e banner do perfil: o upload fica preso ao perfil, o recorte é
// conferido, a faxina não apaga o que está em uso e solta o que foi trocado.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { isAnimatedImage } from '../../shared/animated.ts';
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
  uploadsDir = mkdtempSync(join(tmpdir(), 'sintonia-perfil-'));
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

async function upload(bytes: Uint8Array, token: string, w: number, h: number) {
  const res = await fetch(`${base}/uploads?w=${w}&h=${h}&name=x`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' },
    body: bytes as unknown as BodyInit,
  });
  return (await res.json()) as { id: string; url: string };
}

let seq = 0;
async function person() {
  const r = await call('POST', '/auth/register', { username: `perfil_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json as { token: string; user: { id: string } };
}

// GIF 1x1 com dois quadros (dois blocos 21 F9 04) e com um só
const frame = [0x21, 0xf9, 0x04, 0x00, 0x0a, 0x00, 0x00, 0x00, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0x02, 0x02, 0x44, 0x01, 0x00];
const head = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 0xff, 0xff, 0xff];
const GIF_ANIM = Uint8Array.from([...head, ...frame, ...frame, 0x3b]);
const GIF_STILL = Uint8Array.from([...head, ...frame, 0x3b]);
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const full = { x: 0, y: 0, w: 1, h: 1 };
const fileOf = (url: string) => join(uploadsDir, url.split('/').pop()!);

describe('perfil: foto animada e banner', () => {
  test('reconhece imagem animada pelos bytes', () => {
    assert.equal(isAnimatedImage(GIF_ANIM), true);
    assert.equal(isAnimatedImage(GIF_STILL), false);
    assert.equal(isAnimatedImage(PNG_1PX), false);
  });

  test('GIF vira foto animada; imagem parada não', async () => {
    const a = await person();
    const gif = await upload(GIF_ANIM, a.token, 200, 200);
    const r = await call('PATCH', '/me', { avatarAnim: { id: gif.id, crop: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } } }, a.token);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.avatarAnim.url, gif.url);
    assert.equal(r.json.avatarAnim.animated, true);
    assert.deepEqual(r.json.avatarAnim.crop, { x: 0.1, y: 0.1, w: 0.5, h: 0.5 });

    const png = await upload(PNG_1PX, a.token, 1, 1);
    const bad = await call('PATCH', '/me', { avatarAnim: { id: png.id, crop: full } }, a.token);
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error, 'not_animated');
  });

  test('banner: formato 3:1, dentro da imagem e só upload da própria pessoa', async () => {
    const a = await person();
    const b = await person();
    const gif = await upload(GIF_ANIM, a.token, 300, 100);
    const wrong = await call('PATCH', '/me', { banner: { id: gif.id, crop: { x: 0, y: 0, w: 1, h: 0.5 } } }, a.token);
    assert.equal(wrong.status, 400);
    assert.equal(wrong.json.error, 'bad_crop');
    const out = await call('PATCH', '/me', { banner: { id: gif.id, crop: { x: 0.5, y: 0, w: 0.6, h: 0.6 } } }, a.token);
    assert.equal(out.json.error, 'bad_crop');

    const stolen = await call('PATCH', '/me', { banner: { id: gif.id, crop: full } }, b.token);
    assert.equal(stolen.status, 400);
    assert.equal(stolen.json.error, 'bad_upload');

    const ok = await call('PATCH', '/me', { banner: { id: gif.id, crop: full } }, a.token);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(ok.json.banner.animated, true);
    // quem divide servidor vê o banner no perfil público
    assert.equal(store.publicUser(a.user.id)!.banner!.url, gif.url);
    // preso ao perfil: não dá para reaproveitar numa mensagem
    assert.equal(store.unclaimedOwned([gif.id], a.user.id), 0);
  });

  test('a faxina guarda o que está no perfil e leva o que foi trocado', async () => {
    const a = await person();
    const first = await upload(GIF_ANIM, a.token, 300, 100);
    await call('PATCH', '/me', { banner: { id: first.id, crop: full } }, a.token);
    runGc(0);
    assert.ok(existsSync(fileOf(first.url)), 'banner em uso não pode sumir');

    const second = await upload(GIF_STILL, a.token, 300, 100);
    const r = await call('PATCH', '/me', { banner: { id: second.id, crop: full } }, a.token);
    assert.equal(r.json.banner.animated, false);
    runGc(0);
    assert.ok(!existsSync(fileOf(first.url)), 'banner trocado sai na faxina');
    assert.ok(existsSync(fileOf(second.url)));

    const off = await call('PATCH', '/me', { banner: null }, a.token);
    assert.equal(off.json.banner, null);
    runGc(0);
    assert.ok(!existsSync(fileOf(second.url)));
  });

  test('trocar só a foto parada (app antigo) tira a animada; moderação limpa tudo', async () => {
    const a = await person();
    const gif = await upload(GIF_ANIM, a.token, 100, 100);
    const banner = await upload(GIF_ANIM, a.token, 300, 100);
    await call('PATCH', '/me', { avatarAnim: { id: gif.id, crop: full }, banner: { id: banner.id, crop: full } }, a.token);
    const r = await call('PATCH', '/me', { avatar: `data:image/png;base64,${PNG_1PX.toString('base64')}` }, a.token);
    assert.equal(r.json.avatarAnim, null);
    assert.ok(r.json.banner, 'o banner continua');

    store.resetProfile(a.user.id);
    const u = store.publicUser(a.user.id)!;
    assert.equal(u.avatar, null);
    assert.equal(u.banner, null);
    runGc(0);
    assert.ok(!existsSync(fileOf(banner.url)));
  });
});
