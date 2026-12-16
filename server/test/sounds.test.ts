// Sons do servidor (entrar, sair, mutar…), efeitos sonoros que a sala toca e o
// link de convite (/convite/CÓDIGO).
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { cleanInviteCode, findInviteCodes, inviteLink } from '../../shared/invite.ts';
import { PERM } from '../../shared/perms.ts';
import { LIMITS, TERMS_VERSION, type ServerEvent } from '../../shared/protocol.ts';
import { createEloServer } from '../src/app.ts';
import { Store } from '../src/db.ts';

let root = '';
let base = '';
let wsBase = '';
let close: () => void;
let uploadsDir = '';
let runGc: (ms?: number) => number;
const store = new Store('', ':memory:');
const open = new Set<WebSocket>();

before(async () => {
  process.env.ELO_RATE_LIMIT = 'off';
  uploadsDir = mkdtempSync(join(tmpdir(), 'sintonia-sons-'));
  const { server, uploads } = createEloServer(store, { watchUpdates: false, uploadsDir });
  runGc = (ms?: number) => uploads.gc(ms);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  root = `http://127.0.0.1:${port}`;
  base = `${root}/api`;
  wsBase = `ws://127.0.0.1:${port}/ws`;
  close = () => server.close();
});
after(() => {
  for (const ws of open) ws.close();
  close();
});

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: (text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text) as any };
}
const raw = async (path: string, bytes: Uint8Array, token: string) => {
  const res = await fetch(base + path, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' }, body: bytes as unknown as BodyInit });
  return { status: res.status, json: (await res.json()) as any };
};
let seq = 0;
const person = async () => (await call('POST', '/auth/register', { username: `som_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION })).json as { token: string; user: { id: string } };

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
const fileOf = (url: string) => join(uploadsDir, url.split('/').pop()!);

async function connect(token: string) {
  const ws = new WebSocket(wsBase);
  open.add(ws);
  const events: ServerEvent[] = [];
  ws.onmessage = (m) => events.push(JSON.parse(String(m.data)));
  await new Promise((r) => (ws.onopen = r));
  ws.send(JSON.stringify({ op: 'auth', token }));
  const next = async <T extends ServerEvent['t']>(t: T, pred: (e: Extract<ServerEvent, { t: T }>) => boolean = () => true) => {
    for (let i = 0; i < 300; i++) {
      const at = events.findIndex((e) => e.t === t && pred(e as any));
      if (at >= 0) return events.splice(at, 1)[0] as Extract<ServerEvent, { t: T }>;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`não chegou: ${t}`);
  };
  await next('ready');
  return { events, next, send: (op: unknown) => ws.send(JSON.stringify(op)) };
}

/** Dono e dois membros num servidor novo. */
async function group() {
  const [dono, a, b] = [await person(), await person(), await person()];
  const server = (await call('POST', '/servers', { name: 'Barulho', template: 'games' }, dono.token)).json;
  const invite = (await call('POST', `/servers/${server.id}/invites`, {}, dono.token)).json;
  for (const p of [a, b]) await call('POST', `/invites/${invite.code}/join`, {}, p.token);
  return { dono, a, b, server, invite };
}

test('o link de convite: acha o código em qualquer jeito de colar', () => {
  assert.equal(inviteLink('https://x.fly.dev/', 'K7Q2X9MB'), 'https://x.fly.dev/convite/K7Q2X9MB');
  for (const pasted of ['https://x.fly.dev/convite/k7q2x9mb', 'sintonia://convite/K7Q2X9MB', '/app/#convite=K7Q2X9MB', 'K7Q2-X9MB', ' k7q2x9mb ']) {
    assert.equal(cleanInviteCode(pasted), 'K7Q2X9MB', pasted);
  }
  const text = 'entra aí https://x.fly.dev/convite/K7Q2X9MB e esse aqui https://outro.site/convite/AAAA1111 https://x.fly.dev/convite/K7Q2X9MB';
  assert.deepEqual(findInviteCodes(text, 'x.fly.dev'), ['K7Q2X9MB'], 'só deste servidor, sem repetir');
  assert.deepEqual(findInviteCodes('https://x.fly.dev/convite/K7Q2X9MBA', 'x.fly.dev'), [], 'código comprido demais não é convite');
});

test('a página do convite mostra o servidor; convite que não vale ganha aviso', async () => {
  const { server, invite } = await group();
  const page = await fetch(`${root}/convite/${invite.code.toLowerCase()}`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Barulho/);
  assert.match(html, /3 membros/);
  assert.match(html, new RegExp(`sintonia://convite/${invite.code}`));
  assert.match(html, new RegExp(`/app/#convite=${invite.code}`));
  assert.match(html, /og:title/);
  assert.ok(!html.includes(server.id), 'o id do servidor não vaza');

  const gone = await fetch(`${root}/convite/ZZZZ9999`);
  assert.equal(gone.status, 404);
  assert.match(await gone.text(), /não existe/);

  // nome com HTML não vira HTML
  const evil = await person();
  const s2 = (await call('POST', '/servers', { name: '<script>x</script>' }, evil.token)).json;
  const inv2 = (await call('POST', `/servers/${s2.id}/invites`, {}, evil.token)).json;
  const html2 = await (await fetch(`${root}/convite/${inv2.code}`)).text();
  assert.ok(!html2.includes('<script>x</script>'));
});

test('sons da sala: quem cuida dos sons troca, o membro não; a faxina respeita', async () => {
  const { dono, a, server } = await group();
  assert.deepEqual(server.sounds, {});
  assert.deepEqual(server.soundboard, []);
  assert.equal(server.basePerms & PERM.soundboard, PERM.soundboard, 'todo mundo toca efeitos num servidor novo');

  assert.equal((await raw(`/servers/${server.id}/sounds/join?name=x`, wav(1), a.token)).status, 403);
  assert.equal((await raw(`/servers/${server.id}/sounds/explodir?name=x`, wav(1), dono.token)).status, 404);
  assert.equal((await raw(`/servers/${server.id}/sounds/join`, wav(LIMITS.soundSeconds + 1), dono.token)).status, 400, 'longo demais');
  const join1 = await raw(`/servers/${server.id}/sounds/join?name=${encodeURIComponent('bom dia')}`, wav(1.5), dono.token);
  assert.equal(join1.status, 200, JSON.stringify(join1.json));
  assert.equal(join1.json.sounds.join.name, 'bom dia');
  const fx = await raw(`/servers/${server.id}/sounds/vergilJoin?name=motivado`, wav(2), dono.token);
  assert.equal(fx.json.sounds.vergilJoin.name, 'motivado');
  assert.deepEqual(Object.keys(store.serverFor(server.id, a.user.id)!.sounds!).sort(), ['join', 'vergilJoin'], 'quem é membro recebe os sons');

  runGc(-1);
  assert.ok(existsSync(fileOf(join1.json.sounds.join.url)), 'em uso: fica');
  const join2 = await raw(`/servers/${server.id}/sounds/join?name=outro`, wav(1), dono.token);
  runGc(-1);
  assert.ok(!existsSync(fileOf(join1.json.sounds.join.url)), 'o trocado sai');
  assert.ok(existsSync(fileOf(join2.json.sounds.join.url)));

  // um cargo com "cuidar dos sons" também troca
  const role = (await call('POST', `/servers/${server.id}/roles`, { name: 'DJ', color: '#8be04e', perms: PERM.manageSounds }, dono.token)).json;
  await call('PUT', `/servers/${server.id}/members/${a.user.id}/roles/${role.id}`, {}, dono.token);
  assert.equal((await raw(`/servers/${server.id}/sounds/mute?name=clique`, wav(0.4), a.token)).status, 200);

  const reset = await call('DELETE', `/servers/${server.id}/sounds/join`, undefined, dono.token);
  assert.equal(reset.json.sounds.join, undefined);
  runGc(-1);
  assert.ok(!existsSync(fileOf(join2.json.sounds.join.url)));
});

test('efeitos sonoros: biblioteca, som de entrada e tocar para a sala', async () => {
  const { dono, a, b, server } = await group();
  assert.equal((await raw(`/servers/${server.id}/soundboard?name=x`, wav(1), a.token)).status, 403);
  const added = await raw(`/servers/${server.id}/soundboard?name=${encodeURIComponent('buzina')}&emoji=${encodeURIComponent('📯')}`, wav(1.2), dono.token);
  assert.equal(added.status, 201, JSON.stringify(added.json));
  const sound = added.json.soundboard[0];
  assert.deepEqual([sound.name, sound.emoji, sound.seconds, sound.by], ['buzina', '📯', 1.2, dono.user.id]);

  const renamed = await call('PATCH', `/servers/${server.id}/soundboard/${sound.id}`, { name: 'buzinão', emoji: '🚨' }, dono.token);
  assert.deepEqual([renamed.json.soundboard[0].name, renamed.json.soundboard[0].emoji], ['buzinão', '🚨']);

  // cada membro escolhe o seu som de entrada (só os do servidor)
  assert.equal((await call('PUT', `/servers/${server.id}/entry-sound`, { soundId: 'nada' }, a.token)).status, 404);
  const mine = await call('PUT', `/servers/${server.id}/entry-sound`, { soundId: sound.id }, a.token);
  assert.equal(mine.json.entrySound, sound.id);
  assert.equal(store.member(server.id, a.user.id)!.entrySound, sound.id);

  // tocar: só quem está na sala, e todo mundo da sala ouve
  const voice = server.channels.find((c: any) => c.type === 'voice').id as string;
  const [wa, wb, wd] = [await connect(a.token), await connect(b.token), await connect(dono.token)];
  for (const [w, p] of [[wa, a], [wb, b]] as const) {
    w.send({ op: 'voice.join', channelId: voice });
    await w.next('voice.state', (e) => e.state.userId === p.user.id);
  }
  wa.send({ op: 'soundboard.play', soundId: sound.id });
  for (const w of [wa, wb]) {
    const e = await w.next('soundboard.play');
    assert.deepEqual([e.channelId, e.soundId, e.userId], [voice, sound.id, a.user.id]);
  }
  wd.send({ op: 'soundboard.play', soundId: sound.id }); // fora da sala: nada
  wa.send({ op: 'soundboard.play', soundId: 'nada' });
  await wa.next('error', (e) => /não existe/.test(e.message));
  await new Promise((r) => setTimeout(r, 80));
  assert.ok(!wd.events.some((e) => e.t === 'soundboard.play'), 'quem não está na sala não recebe');
  assert.ok(!wb.events.some((e) => e.t === 'soundboard.play'));

  // o dono tira o "tocar efeitos" de todo mundo
  await call('PATCH', `/servers/${server.id}/base-perms`, { perms: server.basePerms & ~PERM.soundboard }, dono.token);
  wb.send({ op: 'soundboard.play', soundId: sound.id });
  await wb.next('error', (e) => /cargo/.test(e.message));

  // tirou o som: quem tinha como entrada volta para o da sala
  const gone = await call('DELETE', `/servers/${server.id}/soundboard/${sound.id}`, undefined, dono.token);
  assert.deepEqual(gone.json.soundboard, []);
  assert.equal(store.member(server.id, a.user.id)!.entrySound, undefined);
  runGc(-1);
  assert.ok(!existsSync(fileOf(sound.url)));
});

test('a biblioteca tem limite', async () => {
  const { dono, server } = await group();
  for (let i = 0; i < LIMITS.soundboardMax; i++) store.addBoardSound(server.id, dono.user.id, { name: `s${i}`, emoji: '', uploadId: `u${i}`, url: `/uploads/x${i}.wav`, seconds: 1 });
  const res = await raw(`/servers/${server.id}/soundboard?name=mais`, wav(1), dono.token);
  assert.equal(res.status, 403);
});
