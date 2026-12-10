// Canal de lista de tarefas: criar, marcar, riscar, permissões e transformar
// um canal de texto em lista.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { TERMS_VERSION, type ServerEvent } from '../../shared/protocol.ts';
import { createEloServer } from '../src/app.ts';
import { tasksFromMessage } from '../src/api.ts';
import { Store } from '../src/db.ts';

let base = '';
let wsBase = '';
let close: () => void;
const open = new Set<WebSocket>();

before(async () => {
  process.env.ELO_RATE_LIMIT = 'off';
  const { server } = createEloServer(new Store('', ':memory:'), { watchUpdates: false });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}/api`;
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
  return { status: res.status, json: (await res.json()) as any };
}

let seq = 0;
async function person() {
  const r = await call('POST', '/auth/register', { username: `tarefeiro_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json as { token: string; user: { id: string } };
}

/** Dono com servidor + um membro comum dentro dele. */
async function group() {
  const owner = await person();
  const member = await person();
  const server = (await call('POST', '/servers', { name: 'Tarefas' }, owner.token)).json;
  const invite = (await call('POST', `/servers/${server.id}/invites`, {}, owner.token)).json;
  await call('POST', `/invites/${invite.code}/join`, {}, member.token);
  return { owner, member, server };
}

function listen(token: string) {
  const ws = new WebSocket(wsBase);
  open.add(ws);
  const events: ServerEvent[] = [];
  ws.onmessage = (m) => events.push(JSON.parse(String(m.data)));
  ws.onopen = () => ws.send(JSON.stringify({ op: 'auth', token }));
  return { events, ws };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('lista de tarefas', () => {
  test('criar canal, adicionar, marcar e desmarcar', async () => {
    const { owner, member, server } = await group();
    const ch = await call('POST', `/servers/${server.id}/channels`, { name: 'Afazeres Da Casa', type: 'tasks' }, owner.token);
    assert.equal(ch.status, 201);
    assert.equal(ch.json.type, 'tasks');
    assert.equal(ch.json.name, 'afazeres-da-casa');

    const watch = listen(owner.token);
    await sleep(150);
    const t = await call('POST', `/channels/${ch.json.id}/tasks`, { text: '  Lavar a louça  ' }, member.token);
    assert.equal(t.status, 201);
    assert.equal(t.json.text, 'Lavar a louça');
    assert.equal(t.json.done, false);

    const done = await call('PATCH', `/tasks/${t.json.id}`, { done: true }, owner.token);
    assert.equal(done.json.done, true);
    assert.equal(done.json.doneBy, owner.user.id);
    const undone = await call('PATCH', `/tasks/${t.json.id}`, { done: false }, member.token);
    assert.equal(undone.json.done, false);
    assert.equal(undone.json.doneBy, null);

    await sleep(100);
    assert.ok(watch.events.some((e) => e.t === 'task.upsert' && e.task.id === t.json.id && e.task.done));

    const list = await call('GET', `/channels/${ch.json.id}/tasks`, undefined, member.token);
    assert.equal(list.json.tasks.length, 1);
  });

  test('editar e apagar: só quem criou ou admin', async () => {
    const { owner, member, server } = await group();
    const ch = (await call('POST', `/servers/${server.id}/channels`, { name: 'lista', type: 'tasks' }, owner.token)).json;
    const mine = (await call('POST', `/channels/${ch.id}/tasks`, { text: 'Do dono' }, owner.token)).json;
    const theirs = (await call('POST', `/channels/${ch.id}/tasks`, { text: 'Do membro' }, member.token)).json;

    assert.equal((await call('PATCH', `/tasks/${mine.id}`, { text: 'mexi' }, member.token)).status, 403);
    assert.equal((await call('DELETE', `/tasks/${mine.id}`, undefined, member.token)).status, 403);
    // marcar, qualquer um marca
    assert.equal((await call('PATCH', `/tasks/${mine.id}`, { done: true }, member.token)).status, 200);
    assert.equal((await call('PATCH', `/tasks/${theirs.id}`, { text: 'Do membro, editado' }, member.token)).json.text, 'Do membro, editado');
    assert.equal((await call('DELETE', `/tasks/${theirs.id}`, undefined, owner.token)).status, 200);
    assert.equal((await call('GET', `/channels/${ch.id}/tasks`, undefined, owner.token)).json.tasks.length, 1);
  });

  test('canal de tarefas não aceita mensagem; canal de texto não tem tarefas', async () => {
    const { owner, server } = await group();
    const tasks = (await call('POST', `/servers/${server.id}/channels`, { name: 'lista', type: 'tasks' }, owner.token)).json;
    const text = server.channels.find((c: any) => c.type === 'text');
    assert.equal((await call('POST', `/channels/${tasks.id}/messages`, { content: 'oi' }, owner.token)).status, 400);
    assert.equal((await call('POST', `/channels/${text.id}/tasks`, { text: 'oi' }, owner.token)).status, 400);
  });

  test('transformar canal de texto em lista', async () => {
    const { owner, member, server } = await group();
    const text = (await call('POST', `/servers/${server.id}/channels`, { name: 'tasklist', type: 'text' }, owner.token)).json;
    const send = (content: string, token = owner.token) => call('POST', `/channels/${text.id}/messages`, { content }, token);
    await send('deixar mais acessível, poder mudar cor de várias coisas');
    await send('- [x] criar conta\n- [ ] importar servidor do Discord\n  → pelo modelo do servidor\n- ~~mudar o nome do app~~');
    await send('mudar a corrente 3D pra algo relacionado a rádio', member.token);

    assert.equal((await call('POST', `/channels/${text.id}/to-tasks`, {}, member.token)).status, 403);
    const r = await call('POST', `/channels/${text.id}/to-tasks`, {}, owner.token);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal(r.json.count, 5);
    assert.equal(r.json.channel.type, 'tasks');
    assert.equal(r.json.channel.name, 'tasklist');
    const tasks = (await call('GET', `/channels/${r.json.channel.id}/tasks`, undefined, owner.token)).json.tasks;
    assert.deepEqual(
      tasks.map((t: any) => [t.text, t.done]),
      [
        ['deixar mais acessível, poder mudar cor de várias coisas', false],
        ['criar conta', true],
        ['importar servidor do Discord — → pelo modelo do servidor', false],
        ['mudar o nome do app', true],
        ['mudar a corrente 3D pra algo relacionado a rádio', false],
      ],
    );
    assert.equal(tasks[4].createdBy, member.user.id);
    // o canal de texto continua lá, com as mensagens
    assert.equal((await call('GET', `/channels/${text.id}/messages`, undefined, owner.token)).json.messages.length, 3);
  });

  test('a lista entra na mesma ordem dos canais de texto', async () => {
    const { owner, server } = await group();
    const tasks = (await call('POST', `/servers/${server.id}/channels`, { name: 'lista', type: 'tasks' }, owner.token)).json;
    const textIds = server.channels.filter((c: any) => c.type === 'text').map((c: any) => c.id);
    const r = await call('PATCH', `/servers/${server.id}/channel-order`, { type: 'text', ids: [tasks.id, ...textIds] }, owner.token);
    assert.equal(r.status, 200, JSON.stringify(r.json));
  });
});

describe('mensagem → tarefas', () => {
  test('texto solto vira uma tarefa', () => {
    assert.deepEqual(tasksFromMessage('fazer o site'), [{ text: 'fazer o site', done: false }]);
    assert.deepEqual(tasksFromMessage('✅ feito'), [{ text: 'feito', done: true }]);
    assert.deepEqual(tasksFromMessage('   '), []);
  });
  test('lista numerada', () => {
    assert.deepEqual(tasksFromMessage('1. um\n2) dois'), [
      { text: 'um', done: false },
      { text: 'dois', done: false },
    ]);
  });
});
