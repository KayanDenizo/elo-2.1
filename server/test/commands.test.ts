// Comandos do chat: a leitura do que foi escrito, o sorteio no servidor e o /limpar.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { readClear, readCommand, readDice, readOptions, rollText } from '../../shared/commands.ts';
import { TERMS_VERSION, type Message } from '../../shared/protocol.ts';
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
  return { status: res.status, json: (await res.json()) as any };
}
let seq = 0;
async function group() {
  const people: { token: string; user: { id: string } }[] = [];
  for (let i = 0; i < 2; i++) people.push((await call('POST', '/auth/register', { username: `comando_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION })).json);
  const [a, b] = people as [(typeof people)[0], (typeof people)[0]];
  const server = (await call('POST', '/servers', { name: 'Comandos' }, a.token)).json;
  const invite = (await call('POST', `/servers/${server.id}/invites`, {}, a.token)).json;
  await call('POST', `/invites/${invite.code}/join`, {}, b.token);
  return { a, b, text: server.channels.find((c: any) => c.type === 'text').id as string };
}

test('leitura: o que é comando, os dados e as opções', () => {
  assert.deepEqual(readCommand('/dado 2d6'), { name: 'dado', args: '2d6' });
  assert.deepEqual(readCommand('  /Moeda '), { name: 'moeda', args: '' });
  assert.equal(readCommand('/s'), null); // texto comum, não some
  assert.equal(readCommand('https://a.b/dado'), null);
  assert.equal(readCommand('/dadoooo'), null);
  assert.deepEqual(readDice(''), { ask: '1d6', count: 1, sides: 6, mod: 0 });
  assert.deepEqual(readDice('D20'), { ask: '1d20', count: 1, sides: 20, mod: 0 });
  assert.deepEqual(readDice('2d6 - 3'), { ask: '2d6-3', count: 2, sides: 6, mod: -3 });
  for (const bad of ['0d6', '21d6', '1d1', '1d1001', 'abc', '2d', '2d6+']) assert.equal(readDice(bad), null, bad);
  assert.deepEqual(readOptions(' pizza, sushi ;; lanche '), ['pizza', 'sushi', 'lanche']);
  assert.deepEqual(readClear('20 @Fulano.1'), { count: 20, username: 'fulano.1' });
  for (const bad of ['', '0', '101', 'tudo', '5 de @x']) assert.equal(readClear(bad), null, bad);
  assert.equal(rollText({ kind: 'dado', ask: '2d6-3', sides: 6, rolls: [4, 5], mod: -3, total: 6 }), '🎲 2d6-3: 6 (4 + 5 − 3)');
});

test('o servidor sorteia, guarda o resultado e não deixa editar', async () => {
  const { a, b, text } = await group();
  const cmd = (name: string, args = '', who = b) => call('POST', `/channels/${text}/command`, { name, args }, who.token);
  const seen = new Set<number>();
  for (let i = 0; i < 60; i++) {
    const m = (await cmd('dado', '2d6+1')).json as Message;
    assert.equal(m.roll?.kind, 'dado');
    if (m.roll?.kind !== 'dado') return;
    assert.equal(m.roll.rolls.length, 2);
    for (const v of m.roll.rolls) assert.ok(v >= 1 && v <= 6), seen.add(v);
    assert.equal(m.roll.total, m.roll.rolls[0]! + m.roll.rolls[1]! + 1);
    assert.equal(m.content, rollText(m.roll));
  }
  assert.equal(seen.size, 6); // todas as faces saem

  const draw = (await cmd('sortear', 'pizza, sushi')).json as Message;
  assert.ok(draw.roll?.kind === 'sorteio' && ['pizza', 'sushi'].includes(draw.roll.options[draw.roll.pick]!));
  const who = (await cmd('sortear')).json as Message; // sem opções: quem está online (só quem pediu)
  assert.ok(who.roll?.kind === 'sorteio' && who.roll.options.length === 1);
  const eu = (await cmd('eu', 'foi buscar café')).json as Message;
  assert.deepEqual([eu.content, eu.roll], ['foi buscar café', { kind: 'eu' }]);

  assert.equal((await cmd('dado', '99d99')).status, 400);
  assert.equal((await cmd('sortear', 'só uma')).status, 400);
  assert.equal((await cmd('eu')).status, 400);
  assert.equal((await cmd('limpar', '5')).status, 400); // tem rota própria
  assert.equal((await call('PATCH', `/messages/${draw.id}`, { content: 'ganhei' }, b.token)).status, 400);

  // fica igual depois de recarregar, e ninguém manda um resultado inventado
  const page = (await call('GET', `/channels/${text}/messages`, undefined, a.token)).json.messages as Message[];
  assert.deepEqual(page.find((m) => m.id === draw.id)?.roll, draw.roll);
  const fake = (await call('POST', `/channels/${text}/messages`, { content: 'oi', roll: { kind: 'moeda', face: 'cara' } }, b.token)).json as Message;
  assert.equal(fake.roll, undefined);
});

test('no privado também, só entre os dois', async () => {
  const { a, b } = await group();
  const dm = (await call('POST', '/dms', { userId: b.user.id }, a.token)).json;
  const m = (await call('POST', `/dms/${dm.id}/command`, { name: 'moeda' }, b.token)).json as Message;
  assert.equal(m.roll?.kind, 'moeda');
  const c = (await call('POST', '/auth/register', { username: `comando_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION })).json;
  assert.ok((await call('POST', `/dms/${dm.id}/command`, { name: 'moeda' }, c.token)).status >= 400);
});

test('/limpar: só quem modera, a quantidade pedida e só da pessoa escolhida', async () => {
  const { a, b, text } = await group();
  const say = (who: typeof a, content: string) => call('POST', `/channels/${text}/messages`, { content }, who.token);
  for (let i = 0; i < 4; i++) {
    await say(a, `a${i}`);
    await say(b, `b${i}`);
  }
  const left = async () => ((await call('GET', `/channels/${text}/messages`, undefined, a.token)).json.messages as Message[]).map((m) => m.content).join(' ');
  const clear = (who: typeof a, body: object) => call('POST', `/channels/${text}/clear`, body, who.token);
  assert.equal((await clear(b, { count: 2 })).status, 403);
  assert.equal((await clear(a, { count: 101 })).status, 400);
  assert.deepEqual((await clear(a, { count: 2, userId: b.user.id })).json, { deleted: 2 });
  assert.equal(await left(), 'a0 b0 a1 b1 a2 a3');
  assert.deepEqual((await clear(a, { count: 3 })).json, { deleted: 3 });
  assert.equal(await left(), 'a0 b0 a1');
  assert.deepEqual((await clear(a, { count: 50 })).json, { deleted: 3 });
});
