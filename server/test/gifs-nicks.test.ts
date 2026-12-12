// Apelido por servidor, GIF da busca e arrastar tarefa.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { PERM } from '../../shared/perms.ts';
import { LIMITS, TERMS_VERSION, type Task } from '../../shared/protocol.ts';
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
async function group(n = 3) {
  const people: { token: string; user: { id: string } }[] = [];
  for (let i = 0; i < n; i++) {
    people.push((await call('POST', '/auth/register', { username: `apelido_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION })).json);
  }
  const server = (await call('POST', '/servers', { name: 'Apelidos' }, people[0].token)).json;
  const invite = (await call('POST', `/servers/${server.id}/invites`, {}, people[0].token)).json;
  for (const p of people.slice(1)) await call('POST', `/invites/${invite.code}/join`, {}, p.token);
  return { people, server, text: server.channels.find((c: any) => c.type === 'text').id as string };
}

test('apelido: o próprio sempre, o dos outros com permissão e hierarquia', async () => {
  const { people: [owner, mod, member], server } = await group();
  const nick = (who: string, name: string, token: string) => call('PUT', `/servers/${server.id}/members/${who}/nick`, { nick: name }, token);
  const own = await nick(member.user.id, '  Zé \n da   Esquina ', member.token);
  assert.equal(own.status, 200);
  assert.equal(own.json.nick, 'Zé da Esquina');
  assert.equal((await nick(member.user.id, 'x'.repeat(LIMITS.nickMax + 1), member.token)).status, 400);
  assert.equal((await nick(mod.user.id, 'Intruso', member.token)).status, 403);

  const role = (await call('POST', `/servers/${server.id}/roles`, { name: 'Mod', perms: PERM.manageNicks }, owner.token)).json;
  const given = await call('PUT', `/servers/${server.id}/members/${mod.user.id}/roles/${role.id ?? role.role?.id}`, {}, owner.token);
  assert.equal(given.status, 200, JSON.stringify(given.json));
  assert.equal((await nick(member.user.id, 'Novato', mod.token)).json.nick, 'Novato');
  assert.equal((await nick(owner.user.id, 'Rei', mod.token)).status, 403, 'o dono fica acima de todo mundo');
  assert.equal((await nick(member.user.id, '', mod.token)).json.nick, undefined, 'vazio tira o apelido');
  const outsider = (await group(1)).people[0];
  assert.equal((await nick(member.user.id, 'Oi', outsider.token)).status, 404);
});

test('GIF: só o que veio da busca, e sem edição', async () => {
  const { people: [owner], text } = await group(1);
  const gif = { url: 'https://static.klipy.com/ii/abc/12/Qw_9-x.webp', width: 320, height: 240, title: 'gato dançando' };
  const ok = await call('POST', `/channels/${text}/messages`, { content: 'ignorado', gif }, owner.token);
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  assert.deepEqual(ok.json.gif, gif);
  assert.equal(ok.json.content, gif.url, 'o app antigo mostra o link');
  assert.equal(ok.json.mentions, undefined);
  assert.deepEqual((await call('GET', `/channels/${text}/messages`, undefined, owner.token)).json.messages[0].gif, gif);
  for (const url of [
    'https://mal.example.com/x.gif',
    'http://static.klipy.com/x.gif',
    'https://static.klipy.com.mal.example/x.gif',
    'https://static.klipy.com@mal.example/x.gif',
    'javascript:alert(1)',
  ]) {
    assert.equal((await call('POST', `/channels/${text}/messages`, { content: '', gif: { ...gif, url } }, owner.token)).status, 400, url);
  }
  assert.equal((await call('PATCH', `/messages/${ok.json.id}`, { content: 'oi' }, owner.token)).status, 400);
});

test('arrastar tarefa: entre vizinhas, para o topo, para o fim e sem vão', async () => {
  const { people: [owner, member], server } = await group(2);
  const ch = (await call('POST', `/servers/${server.id}/channels`, { name: 'lista', type: 'tasks' }, owner.token)).json;
  const ids: string[] = [];
  for (const text of ['a', 'b', 'c', 'd']) ids.push((await call('POST', `/channels/${ch.id}/tasks`, { text }, owner.token)).json.id);
  const order = () => store.tasks(ch.id).map((t: Task) => t.text).join('');
  const move = (i: number, before: number | null, token = owner.token) =>
    call('POST', `/tasks/${ids[i]}/move`, { before: before === null ? null : ids[before] }, token);
  assert.equal(order(), 'abcd');
  const one = await move(3, 1);
  assert.equal(one.status, 200, JSON.stringify(one.json));
  assert.equal(one.json.tasks.length, 1, 'só a arrastada muda');
  assert.equal(order(), 'adbc');
  await move(2, 0);
  assert.equal(order(), 'cadb');
  await move(0, null);
  assert.equal(order(), 'cdba');
  for (let i = 0; i < 60; i++) await move(i % 2 ? 1 : 3, i % 2 ? 3 : 1); // gasta o vão entre elas
  assert.equal(new Set(store.tasks(ch.id).map((t) => t.position)).size, 4, 'ninguém divide posição');
  assert.equal((await move(0, 1, member.token)).status, 403);
  const mine = (await call('POST', `/channels/${ch.id}/tasks`, { text: 'm' }, member.token)).json.id;
  assert.equal((await call('POST', `/tasks/${mine}/move`, { before: ids[2] }, member.token)).status, 200);
  assert.equal(order()[0], 'm');
  assert.equal((await call('POST', `/tasks/${mine}/move`, { before: 'nao-existe' }, member.token)).status, 409);
});
