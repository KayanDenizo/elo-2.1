// Canais fechados: só certos cargos enxergam. O que este arquivo protege é o
// vazamento: quem está de fora não pode receber NADA do canal, nem o nome.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { PERM } from '../../shared/perms.ts';
import { TERMS_VERSION, type ServerEvent } from '../../shared/protocol.ts';
import { createEloServer } from '../src/app.ts';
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

async function call(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as any };
}

let seq = 0;
async function person() {
  const r = await call('POST', '/auth/register', undefined, { username: `fechado_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json as { token: string; user: { id: string; username: string } };
}

function listen(token: string) {
  const ws = new WebSocket(wsBase);
  open.add(ws);
  const events: ServerEvent[] = [];
  ws.onmessage = (m) => events.push(JSON.parse(String(m.data)));
  ws.onopen = () => ws.send(JSON.stringify({ op: 'auth', token, features: ['calls'] }));
  const wait = async <T extends ServerEvent['t']>(t: T, pred: (e: Extract<ServerEvent, { t: T }>) => boolean = () => true) => {
    for (let i = 0; i < 150; i++) {
      const hit = events.find((e) => e.t === t && pred(e as any));
      if (hit) return hit as Extract<ServerEvent, { t: T }>;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`esperei ${t}`);
  };
  return { events, send: (op: unknown) => ws.send(JSON.stringify(op)), wait };
}

/** Tudo que estava a caminho chegou: um ping vai e volta. */
async function settle(...all: ReturnType<typeof listen>[]) {
  for (const l of all) {
    l.events.splice(0, l.events.length, ...l.events.filter((e) => e.t !== 'pong'));
    l.send({ op: 'ping' });
    await l.wait('pong');
  }
}

/** Dono, alguém com o cargo, alguém sem. */
async function group() {
  const [owner, inside, outside] = [await person(), await person(), await person()];
  const server = (await call('POST', '/servers', owner.token, { name: 'Fechados' })).json;
  const invite = (await call('POST', `/servers/${server.id}/invites`, owner.token, {})).json;
  for (const p of [inside, outside]) await call('POST', `/invites/${invite.code}/join`, p.token, {});
  const role = (await call('POST', `/servers/${server.id}/roles`, owner.token, { name: 'Conselho' })).json;
  await call('PUT', `/servers/${server.id}/members/${inside.user.id}/roles/${role.id}`, owner.token);
  const make = async (name: string, type: string, roles: string[] | null = [role.id]) =>
    (await call('POST', `/servers/${server.id}/channels`, owner.token, { name, type, roles })).json;
  return { owner, inside, outside, server, role, make };
}

describe('canal fechado', () => {
  test('quem está de fora não recebe nada, nem o nome, nem por pedido direto', async () => {
    const { owner, inside, outside, make } = await group();
    const [o, i, x] = [listen(owner.token), listen(inside.token), listen(outside.token)];
    for (const l of [o, i, x]) await l.wait('ready');

    const text = await make('segredo-texto', 'text');
    const voice = await make('segredo-voz', 'voice');
    const tasks = await make('segredo-lista', 'tasks');
    assert.equal(text.roles.length, 1);
    await i.wait('channel.create', (e) => e.channel.id === text.id);

    // usa o canal de todo jeito
    const msg = (await call('POST', `/channels/${text.id}/messages`, inside.token, { content: 'plano secreto @todos' })).json;
    await call('PATCH', `/messages/${msg.id}`, inside.token, { content: 'plano secreto dois' });
    const gone = (await call('POST', `/channels/${text.id}/messages`, owner.token, { content: 'plano apagado' })).json;
    await call('DELETE', `/messages/${gone.id}`, owner.token);
    const task = (await call('POST', `/channels/${tasks.id}/tasks`, inside.token, { text: 'tarefa secreta' })).json;
    await call('PATCH', `/tasks/${task.id}`, inside.token, { done: true });
    await call('DELETE', `/tasks/${task.id}`, inside.token);
    i.send({ op: 'typing', channelId: text.id });
    i.send({ op: 'voice.join', channelId: voice.id });
    await o.wait('voice.state', (e) => e.state.channelId === voice.id);
    i.send({ op: 'voice.update', muted: true, deafened: false, camera: false, streaming: true });
    await call('PATCH', `/channels/${text.id}`, owner.token, { topic: 'assunto secreto' });
    const copy = (await call('POST', `/channels/${text.id}/to-tasks`, owner.token, {})).json;
    assert.equal(copy.channel.roles.length, 1, 'a lista criada a partir dele nasce fechada');
    await o.wait('message.delete', (e) => e.id === gone.id);
    await settle(o, i, x);
    i.send({ op: 'voice.leave' });
    await o.wait('voice.leave', (e) => e.channelId === voice.id);
    await call('DELETE', `/channels/${tasks.id}`, owner.token);
    await settle(o, i, x);

    const heard = JSON.stringify(x.events);
    for (const trace of [text.id, voice.id, tasks.id, copy.channel.id, 'segredo', 'secret', 'plano']) assert.ok(!heard.includes(trace), `vazou "${trace}"`);

    // por pedido direto: igual a um canal que não existe
    const t = outside.token;
    const tries: [string, string, unknown?][] = [
      ['GET', `/channels/${text.id}/messages`],
      ['GET', `/channels/${text.id}/messages?around=${msg.id}`],
      ['POST', `/channels/${text.id}/messages`, { content: 'oi' }],
      ['GET', `/channels/${voice.id}/messages`],
      ['PATCH', `/messages/${msg.id}`, { content: 'x' }],
      ['DELETE', `/messages/${msg.id}`],
      ['GET', `/channels/${copy.channel.id}/tasks`],
      ['POST', `/channels/${copy.channel.id}/tasks`, { text: 'x' }],
      ['PUT', `/pins/${text.id}`],
      ['PATCH', `/channels/${text.id}`, { name: 'x' }],
      ['DELETE', `/channels/${text.id}`],
      ['POST', '/reports', { kind: 'message', id: msg.id, category: 'spam' }],
    ];
    for (const [method, path, body] of tries) {
      const r = await call(method, path, t, body);
      assert.equal(r.status, 404, `${method} ${path} devolveu ${r.status}`);
      assert.ok(!JSON.stringify(r.json).includes('segredo'));
    }
    // entrar na sala pelo socket
    x.send({ op: 'voice.join', channelId: voice.id });
    assert.match((await x.wait('error')).message, /não existe/);
    // abrindo o app de novo, ele continua fora da lista
    const again = listen(outside.token);
    const ready = await again.wait('ready');
    assert.ok(!JSON.stringify(ready).includes(text.id));
    // e quem tem o cargo vê tudo
    assert.equal((await call('GET', `/channels/${text.id}/messages`, inside.token)).json.messages.length, 1);
  });

  test('ganhar e perder o cargo faz o canal aparecer e sumir na hora, e tira da sala', async () => {
    const { owner, inside, outside, server, role, make } = await group();
    const voice = await make('conselho', 'voice');
    const i = listen(inside.token);
    const x = listen(outside.token);
    await i.wait('ready');
    await x.wait('ready');
    i.send({ op: 'voice.join', channelId: voice.id });
    await i.wait('voice.state', (e) => e.state.channelId === voice.id);

    await call('PUT', `/servers/${server.id}/members/${outside.user.id}/roles/${role.id}`, owner.token);
    assert.equal((await x.wait('channel.create', (e) => e.channel.id === voice.id)).channel.name, 'conselho');
    await x.wait('voice.state', (e) => e.state.userId === inside.user.id); // já vê quem está na sala

    await call('DELETE', `/servers/${server.id}/members/${inside.user.id}/roles/${role.id}`, owner.token);
    await i.wait('voice.kicked');
    await i.wait('channel.delete', (e) => e.channelId === voice.id);
    await x.wait('voice.leave', (e) => e.userId === inside.user.id);

    // apagar o cargo não abre o canal: sobra para o dono
    await call('DELETE', `/roles/${role.id}`, owner.token);
    await x.wait('channel.delete', (e) => e.channelId === voice.id);
    assert.deepEqual((await call('PATCH', `/channels/${voice.id}`, owner.token, { name: 'conselho' })).json.roles, []);
  });

  test('fechar e abrir um canal que já existe', async () => {
    const { owner, outside, server, role, make } = await group();
    const ch = await make('planos', 'text', null);
    assert.equal(ch.roles, undefined);
    const x = listen(outside.token);
    await x.wait('ready');
    await call('PATCH', `/channels/${ch.id}`, owner.token, { roles: [role.id] });
    await x.wait('channel.delete', (e) => e.channelId === ch.id);
    const opened = (await call('PATCH', `/channels/${ch.id}`, owner.token, { roles: null })).json;
    assert.equal(opened.roles, undefined);
    await x.wait('channel.create', (e) => e.channel.id === ch.id);
    // o último canal de texto aberto não fecha nem some
    const texts = server.channels.filter((c: any) => c.type === 'text');
    for (const c of [...texts, ch].slice(0, -1)) await call('PATCH', `/channels/${c.id}`, owner.token, { roles: [role.id] });
    assert.equal((await call('PATCH', `/channels/${ch.id}`, owner.token, { roles: [role.id] })).json.error, 'last');
    assert.equal((await call('DELETE', `/channels/${ch.id}`, owner.token)).json.error, 'last');
  });

  test('administrador sempre enxerga; quem só cuida dos canais, não', async () => {
    const { owner, inside, outside, server, role, make } = await group();
    const ch = await make('diretoria', 'text', []);
    assert.deepEqual(ch.roles, []);
    const give = async (userId: string, perms: number) => {
      const r = (await call('POST', `/servers/${server.id}/roles`, owner.token, { name: `c${++seq}`, perms })).json;
      await call('PUT', `/servers/${server.id}/members/${userId}/roles/${r.id}`, owner.token);
      return r;
    };
    await give(inside.user.id, PERM.admin);
    assert.equal((await call('GET', `/channels/${ch.id}/messages`, inside.token)).status, 200);
    const keeper = await give(outside.user.id, PERM.manageChannels | PERM.moveMembers);
    assert.equal((await call('GET', `/channels/${ch.id}/messages`, outside.token)).status, 404);
    // não fecha um canal para si mesmo sem querer
    const mine = { name: 'meu', type: 'text', roles: [role.id] };
    assert.equal((await call('POST', `/servers/${server.id}/channels`, outside.token, mine)).json.error, 'locked_out');
    assert.equal((await call('POST', `/servers/${server.id}/channels`, outside.token, { ...mine, roles: [keeper.id] })).status, 201);

    // arrastar a lista sem enxergar o canal fechado não tira ele do lugar
    const order = async () => {
      const l = listen(owner.token);
      const s = (await l.wait('ready')).servers.find((v) => v.id === server.id)!;
      return s.channels.filter((c) => c.type === 'text').sort((a, b) => a.position - b.position).map((c) => c.id);
    };
    const beforeOrder = await order();
    const seen = beforeOrder.filter((id) => id !== ch.id);
    const r = await call('PATCH', `/servers/${server.id}/channel-order`, outside.token, { type: 'text', ids: [...seen].reverse() });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const afterOrder = await order();
    assert.equal(afterOrder.indexOf(ch.id), beforeOrder.indexOf(ch.id));
    assert.deepEqual(afterOrder.filter((id) => id !== ch.id), [...seen].reverse());
  });

  test('não dá para arrastar alguém para uma sala que a pessoa não enxerga', async () => {
    const { owner, outside, server, make } = await group();
    const closed = await make('fechada', 'voice');
    const voice = server.channels.find((c: any) => c.type === 'voice');
    const o = listen(owner.token);
    const x = listen(outside.token);
    await o.wait('ready');
    await x.wait('ready');
    x.send({ op: 'voice.join', channelId: voice.id });
    const { state } = await o.wait('voice.state', (e) => e.state.userId === outside.user.id);
    o.send({ op: 'voice.move', sessionId: state.sessionId, channelId: closed.id });
    assert.match((await o.wait('error')).message, /não tem cargo/);
    await settle(x);
    assert.ok(!x.events.some((e) => e.t === 'voice.move'));
  });
});
