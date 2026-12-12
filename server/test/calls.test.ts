// Ligação no privado: chamar, atender, recusar, desistir, cair e voltar.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { TERMS_VERSION, type ServerEvent } from '../../shared/protocol.ts';
import { createEloServer } from '../src/app.ts';
import { Store } from '../src/db.ts';

let base = '';
let wsBase = '';
let close: () => void;
const open = new Set<WebSocket>();

before(async () => {
  process.env.ELO_RATE_LIMIT = 'off';
  const { server } = createEloServer(new Store('', ':memory:'), { watchUpdates: false, callTimes: { ring: 500, back: 400 } });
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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function connect(token: string, features: string[] = ['rps', 'chess', 'rtc-reset', 'calls']) {
  const ws = new WebSocket(wsBase);
  open.add(ws);
  const events: ServerEvent[] = [];
  ws.onmessage = (m) => events.push(JSON.parse(String(m.data)) as ServerEvent);
  ws.onopen = () => ws.send(JSON.stringify({ op: 'auth', token, features }));
  const c = {
    ws,
    events,
    sessionId: '',
    clear: () => events.splice(0),
    has: (t: ServerEvent['t']) => events.some((e) => e.t === t),
    send: (op: unknown) => ws.send(JSON.stringify(op)),
    async wait<T extends ServerEvent['t']>(t: T, pred: (e: Extract<ServerEvent, { t: T }>) => boolean = () => true) {
      const end = Date.now() + 3000;
      while (Date.now() < end) {
        const found = events.find((e) => e.t === t && pred(e as any));
        if (found) return found as Extract<ServerEvent, { t: T }>;
        await sleep(5);
      }
      throw new Error(`timeout esperando ${t}; chegou: ${events.map((e) => e.t).join(',')}`);
    },
  };
  c.sessionId = (await c.wait('ready')).sessionId;
  return c;
}

let seq = 0;
/** Ana e Beto conversam no privado; Caco só divide o servidor com eles. */
async function setup() {
  const people: { token: string; user: { id: string } }[] = [];
  for (let i = 0; i < 3; i++) {
    const r = await call('POST', '/auth/register', { username: `liga_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    people.push(r.json);
  }
  const server = (await call('POST', '/servers', { name: 'Ligação', template: 'games' }, people[0].token)).json;
  const invite = (await call('POST', `/servers/${server.id}/invites`, {}, people[0].token)).json;
  for (const p of people.slice(1)) await call('POST', `/invites/${invite.code}/join`, {}, p.token);
  const thread = (await call('POST', '/dms', { userId: people[1].user.id }, people[0].token)).json.id as string;
  const room = server.channels.find((c: any) => c.type === 'voice').id as string;
  const [a, b, c] = await Promise.all(people.map((p) => connect(p.token)));
  return { people, ids: people.map((p) => p.user.id), thread, room, a, b, c };
}
type Ctx = Awaited<ReturnType<typeof setup>>;
const log = async (x: Ctx) => (await call('GET', `/dms/${x.thread}/messages`, undefined, x.people[0].token)).json.messages as any[];

test('ligar, atender, conversar e desligar', async () => {
  const x = await setup();
  x.a.send({ op: 'voice.join', channelId: x.thread, call: 'ring' });
  const ring = await x.b.wait('call.ring');
  assert.equal(ring.from, x.ids[0]);
  assert.equal(ring.threadId, x.thread);
  await x.a.wait('call.ring');
  x.b.send({ op: 'voice.join', channelId: x.thread, call: 'answer' });
  await x.a.wait('call.end', (e) => e.reason === 'answered');
  const joined = await x.a.wait('voice.state', (e) => e.state.userId === x.ids[1]);
  assert.equal(joined.state.serverId, '');
  assert.equal(joined.state.channelId, x.thread);
  assert.equal(joined.state.rps, undefined, 'jogo não entra na ligação');

  // a conexão entre os dois passa normalmente
  x.a.send({ op: 'rtc.signal', to: x.b.sessionId, data: { kind: 'bye' } });
  assert.equal((await x.b.wait('rtc.signal')).from, x.a.sessionId);
  await sleep(600); // atendida, não toca até "não atendeu"
  assert.ok(!x.a.events.some((e) => e.t === 'call.end' && e.reason !== 'answered'));

  x.b.send({ op: 'voice.leave' });
  await x.a.wait('call.end', (e) => e.reason === 'ended');
  await x.a.wait('voice.leave', (e) => e.userId === x.ids[0]);
  const msgs = await log(x);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].authorId, x.ids[0]);
  assert.equal(msgs[0].call.answered, true);
  // quem só divide o servidor não fica sabendo de nada
  for (const t of ['call.ring', 'call.end', 'voice.state', 'voice.leave'] as const) assert.ok(!x.c.has(t), t);
});

test('recusar, desistir e não atender ficam registrados', async () => {
  const x = await setup();
  const ring = async () => {
    x.a.clear();
    x.b.clear();
    x.a.send({ op: 'voice.join', channelId: x.thread, call: 'ring' });
    await x.b.wait('call.ring');
  };
  await ring();
  x.a.send({ op: 'call.decline', threadId: x.thread }); // quem liga não recusa a própria
  x.c.send({ op: 'call.decline', threadId: x.thread }); // nem quem está de fora
  await sleep(80);
  assert.ok(!x.a.has('call.end'));
  x.b.send({ op: 'call.decline', threadId: x.thread });
  await x.a.wait('call.end', (e) => e.reason === 'declined');
  await x.a.wait('voice.leave');

  await ring();
  x.a.send({ op: 'voice.leave' });
  await x.b.wait('call.end', (e) => e.reason === 'cancelled');
  x.b.send({ op: 'voice.join', channelId: x.thread, call: 'answer' }); // atendeu tarde
  await x.b.wait('call.end', (e) => e.reason === 'cancelled' && x.b.events.filter((y) => y.t === 'call.end').length === 2);
  assert.ok(!x.b.events.some((e) => e.t === 'voice.state' && e.state.userId === x.ids[1]), 'não entra sozinho');

  await ring();
  await x.b.wait('call.end', (e) => e.reason === 'missed');
  await x.a.wait('voice.leave');
  const msgs = await log(x);
  assert.deepEqual(msgs.map((m) => m.call), Array(3).fill({ answered: false, seconds: 0 }));
  const edit = await call('PATCH', `/messages/${msgs[0].id}`, { content: 'oi' }, x.people[0].token);
  assert.equal(edit.status, 400);
});

test('fora do ar, app antigo e bloqueio', async () => {
  const x = await setup();
  const why = async () => {
    x.a.clear();
    x.a.send({ op: 'voice.join', channelId: x.thread, call: 'ring' });
    return (await x.a.wait('call.end')).reason;
  };
  x.b.ws.close();
  await x.a.wait('presence', (e) => e.userId === x.ids[1] && e.status === 'offline');
  assert.equal(await why(), 'offline');
  assert.equal((await log(x)).length, 1, 'quem estava fora vê que ligaram');

  const old = await connect(x.people[1].token, ['rps', 'chess', 'rtc-reset']);
  old.clear();
  assert.equal(await why(), 'outdated');
  await old.wait('message.create');
  assert.ok(!old.has('voice.state') && !old.has('call.ring'), 'app antigo não recebe evento que não conhece');

  const now = await connect(x.people[1].token);
  await call('PUT', `/blocks/${x.ids[0]}`, undefined, x.people[1].token);
  now.clear();
  assert.equal(await why(), 'unavailable');
  await sleep(80);
  assert.ok(!now.has('call.ring') && !now.has('message.create'));
  assert.ok(!x.a.has('voice.state'));
});

test('bloquear no meio encerra a ligação', async () => {
  const x = await setup();
  x.a.send({ op: 'voice.join', channelId: x.thread, call: 'ring' });
  await x.b.wait('call.ring');
  x.b.send({ op: 'voice.join', channelId: x.thread, call: 'answer' });
  await x.a.wait('call.end', (e) => e.reason === 'answered');
  await call('PUT', `/blocks/${x.ids[0]}`, undefined, x.people[1].token);
  await x.a.wait('call.end', (e) => e.reason === 'ended');
  await x.a.wait('voice.leave', (e) => e.userId === x.ids[0]);
});

test('quem cai tem um tempo para voltar; quem abre o app vê que estão ligando', async () => {
  const x = await setup();
  x.a.send({ op: 'voice.join', channelId: x.thread, call: 'ring' });
  await x.b.wait('call.ring');
  const other = await connect(x.people[1].token); // abriu outra janela no meio do toque
  await other.wait('call.ring');
  other.send({ op: 'voice.join', channelId: x.thread, call: 'answer' });
  await x.b.wait('call.end', (e) => e.reason === 'answered'); // a primeira janela para de tocar

  // trocar de janela não desliga
  x.b.send({ op: 'voice.join', channelId: x.thread });
  await other.wait('voice.kicked');
  await sleep(50);
  assert.ok(!x.a.events.some((e) => e.t === 'call.end' && e.reason === 'ended'));

  x.b.ws.close();
  await x.a.wait('voice.leave', (e) => e.sessionId === x.b.sessionId);
  const back = await connect(x.people[1].token);
  assert.ok((await back.wait('ready')).voice.some((v) => v.userId === x.ids[0]), 'vê quem ficou na linha');
  back.send({ op: 'voice.join', channelId: x.thread });
  await x.a.wait('voice.state', (e) => e.state.sessionId === back.sessionId);
  await sleep(500);
  assert.ok(!x.a.events.some((e) => e.t === 'call.end' && e.reason === 'ended'), 'voltou a tempo');

  back.ws.close();
  await x.a.wait('call.end', (e) => e.reason === 'ended'); // desta vez não voltou
});

test('entrar numa sala no meio da ligação desliga; só as duas entram', async () => {
  const x = await setup();
  x.a.send({ op: 'voice.join', channelId: x.thread, call: 'ring' });
  await x.b.wait('call.ring');
  x.b.send({ op: 'voice.join', channelId: x.thread, call: 'answer' });
  await x.a.wait('call.end', (e) => e.reason === 'answered');
  x.c.send({ op: 'voice.join', channelId: x.thread });
  await x.c.wait('error');
  x.a.send({ op: 'music.add', channelId: x.thread, track: {} });
  await x.a.wait('error');
  x.a.send({ op: 'voice.join', channelId: x.room });
  await x.b.wait('call.end', (e) => e.reason === 'ended');
  await x.c.wait('voice.state', (e) => e.state.userId === x.ids[0] && e.state.channelId === x.room);
});
