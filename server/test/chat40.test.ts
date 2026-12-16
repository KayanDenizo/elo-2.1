// Conversa da 4.0: reações nas mensagens (canal e privado).
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { LIMITS, TERMS_VERSION } from '../../shared/protocol.ts';
import { createEloServer } from '../src/app.ts';
import { Store } from '../src/db.ts';

let base = '';
let close: () => void;
const store = new Store('', ':memory:');

before(async () => {
  process.env.ELO_RATE_LIMIT = 'off';
  const { server } = createEloServer(store, { watchUpdates: false });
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
  const text = await res.text();
  return { status: res.status, json: (text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text) as any };
}
let seq = 0;
const person = async () =>
  (await call('POST', '/auth/register', { username: `conversa_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION })).json as { token: string; user: { id: string } };

/** Dona com um servidor, mais uma pessoa que entrou pelo convite. */
async function group() {
  const dona = await person();
  const ana = await person();
  const server = (await call('POST', '/servers', { name: 'Conversa' }, dona.token)).json;
  const code = (await call('POST', `/servers/${server.id}/invites`, { maxUses: null, expiresInHours: null }, dona.token)).json.code;
  await call('POST', `/invites/${code}/join`, {}, ana.token);
  const text = server.channels.find((c: any) => c.type === 'text');
  return { dona, ana, server, text };
}

const react = (id: string, emoji: string, token: string, on = true) => call(on ? 'PUT' : 'DELETE', `/messages/${id}/reactions/${encodeURIComponent(emoji)}`, undefined, token);

test('reações: emojis em ordem, quem reagiu, tirar a minha e o limite', async () => {
  const { dona, ana, text } = await group();
  const msg = (await call('POST', `/channels/${text.id}/messages`, { content: 'bora jogar?' }, dona.token)).json;

  let r = await react(msg.id, '🔥', ana.token);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.reactions, [{ emoji: '🔥', users: [ana.user.id] }]);
  await react(msg.id, '👍🏽', dona.token);
  r = await react(msg.id, '🔥', dona.token);
  assert.deepEqual(r.json.reactions, [
    { emoji: '🔥', users: [ana.user.id, dona.user.id] },
    { emoji: '👍🏽', users: [dona.user.id] },
  ]);
  // reagir de novo com o mesmo não duplica
  r = await react(msg.id, '🔥', ana.token);
  assert.equal(r.json.reactions[0].users.length, 2);
  // a lista do canal já vem com as reações
  const page = (await call('GET', `/channels/${text.id}/messages`, undefined, ana.token)).json;
  assert.deepEqual(page.messages.find((m: any) => m.id === msg.id).reactions[1], { emoji: '👍🏽', users: [dona.user.id] });

  // tirar a minha: o emoji some quando ninguém mais tem
  r = await react(msg.id, '👍🏽', dona.token, false);
  assert.deepEqual(r.json.reactions, [{ emoji: '🔥', users: [ana.user.id, dona.user.id] }]);

  // texto, número solto e coisa comprida não são reação
  for (const bad of ['oi', '1', '🔥 fogo', '🔥'.repeat(20)]) assert.equal((await react(msg.id, bad, ana.token)).status, 400, bad);
  // bandeira e teclado numérico são
  assert.equal((await react(msg.id, '🇧🇷', ana.token)).status, 200);
  assert.equal((await react(msg.id, '1️⃣', ana.token)).status, 200);

  // no máximo N emojis diferentes; com um que já está lá, continua podendo
  const faces = ['😀', '😁', '😂', '🤣', '😃', '😄', '😅', '😆', '😉', '😊', '😋', '😎', '😍', '😘', '🥰', '😗', '😙', '😚', '🙂', '🤗'];
  for (const f of faces) await react(msg.id, f, dona.token);
  const full = (await call('GET', `/channels/${text.id}/messages`, undefined, ana.token)).json.messages.find((m: any) => m.id === msg.id);
  assert.equal(full.reactions.length, LIMITS.reactionsPerMessage);
  assert.equal((await react(msg.id, '🤯', ana.token)).status, 400);
  assert.equal((await react(msg.id, '🔥', ana.token, false)).status, 200);
  assert.equal((await react(msg.id, '🔥', ana.token)).status, 200);

  // apagou a mensagem: as reações vão junto
  await call('DELETE', `/messages/${msg.id}`, undefined, dona.token);
  assert.equal(store.react(msg.id, ana.user.id, '🔥', false), true);
  assert.equal((await react(msg.id, '🔥', ana.token)).status, 404);
});

test('reações: quem não vê o canal não reage; no privado vale para os dois', async () => {
  const { dona, ana, text } = await group();
  const msg = (await call('POST', `/channels/${text.id}/messages`, { content: 'oi' }, dona.token)).json;
  const fora = await person();
  assert.equal((await react(msg.id, '👍', fora.token)).status, 404, 'nem sabe que o canal existe');
  assert.equal((await react(msg.id, '👍', 'token-que-nao-existe')).status, 401);

  const dm = (await call('POST', '/dms', { userId: ana.user.id }, dona.token)).json;
  const pm = (await call('POST', `/dms/${dm.id}/messages`, { content: 'só nós' }, dona.token)).json;
  const r = await react(pm.id, '❤️', ana.token);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.reactions, [{ emoji: '❤️', users: [ana.user.id] }]);
  assert.equal((await react(pm.id, '❤️', fora.token)).status, 404);
  const page = (await call('GET', `/dms/${dm.id}/messages`, undefined, dona.token)).json;
  assert.equal(page.messages.at(-1).reactions[0].emoji, '❤️');
});

const find = (where: string, query: Record<string, string>, token: string) => call('GET', `${where}/search?${new URLSearchParams(query)}`, undefined, token);

test('busca: sem acento, pedaço de palavra, filtros e só o que a pessoa enxerga', async () => {
  const { dona, ana, server, text } = await group();
  const post = (content: string, token = dona.token, channel = text.id) => call('POST', `/channels/${channel}/messages`, { content }, token).then((r) => r.json);
  const a = await post('Você vai jogar hoje à noite?');
  const b = await post('vou jogar sim, depois da janta', ana.token);
  await post('nada a ver com o assunto');
  const link = await post('olha isso https://exemplo.com/jogo', ana.token);
  // canal fechado só para um cargo que a Ana não tem
  const role = (await call('POST', `/servers/${server.id}/roles`, { name: 'mods' }, dona.token)).json;
  const closed = (await call('POST', `/servers/${server.id}/channels`, { name: 'mods', type: 'text', roles: [role.id] }, dona.token)).json;
  await post('segredo do jogo', dona.token, closed.id);

  const where = `/servers/${server.id}`;
  let r = await find(where, { q: 'voce' }, ana.token);
  assert.deepEqual(r.json.messages.map((m: any) => m.id), [a.id], 'sem acento acha com acento');
  r = await find(where, { q: 'jog' }, ana.token);
  assert.deepEqual(r.json.messages.map((m: any) => m.id), [link.id, b.id, a.id], 'pedaço da palavra, mais nova primeiro');
  assert.equal(r.json.total, 3);
  r = await find(where, { q: 'jog' }, dona.token);
  assert.equal(r.json.total, 4, 'quem vê o canal fechado acha lá também');
  r = await find(where, { q: 'jogar', from: ana.user.id }, dona.token);
  assert.deepEqual(r.json.messages.map((m: any) => m.id), [b.id]);
  r = await find(where, { has: 'link' }, dona.token);
  assert.deepEqual(r.json.messages.map((m: any) => m.id), [link.id]);
  r = await find(where, { q: 'jog', limit: '2' }, ana.token);
  assert.equal(r.json.hasMore, true);
  r = await find(where, { q: 'jog', limit: '2', before: r.json.messages[1].id }, ana.token);
  assert.deepEqual(r.json.messages.map((m: any) => m.id), [a.id]);
  // aspas e símbolos não quebram a busca
  assert.equal((await find(where, { q: '"jog* OR (' }, ana.token)).status, 200);
  assert.equal((await find(where, { q: '   ' }, ana.token)).status, 400);

  // editou: a busca acompanha; apagou: some
  await call('PATCH', `/messages/${a.id}`, { content: 'mudei de ideia, futebol' }, dona.token);
  assert.equal((await find(where, { q: 'voce' }, ana.token)).json.total, 0);
  assert.equal((await find(where, { q: 'futebol' }, ana.token)).json.total, 1);
  await call('DELETE', `/messages/${b.id}`, undefined, ana.token);
  assert.equal((await find(where, { q: 'janta' }, ana.token)).json.total, 0);

  // quem não é do servidor não busca
  const fora = await person();
  assert.equal((await find(where, { q: 'jogo' }, fora.token)).status, 404);

  // no privado: só a conversa dos dois
  const dm = (await call('POST', '/dms', { userId: ana.user.id }, dona.token)).json;
  await call('POST', `/dms/${dm.id}/messages`, { content: 'combinado então, até amanhã' }, ana.token);
  r = await find(`/dms/${dm.id}`, { q: 'amanha' }, dona.token);
  assert.equal(r.json.total, 1);
  assert.equal((await find(`/dms/${dm.id}`, { q: 'amanha' }, fora.token)).status, 404);
});
