// Ligação de voz empacada: o pedido para os dois lados recomeçarem.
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

/** features: null imita um app antigo (3.5.0), que nem manda o campo. */
function connect(token: string, features: string[] | null) {
  const ws = new WebSocket(wsBase);
  open.add(ws);
  const events: ServerEvent[] = [];
  ws.onmessage = (m) => events.push(JSON.parse(String(m.data)) as ServerEvent);
  ws.onopen = () => ws.send(JSON.stringify({ op: 'auth', token, ...(features ? { features } : {}) }));
  const c = {
    ws,
    events,
    sessionId: '',
    clear: () => events.splice(0),
    send: (op: unknown) => ws.send(JSON.stringify(op)),
    async wait<T extends ServerEvent['t']>(t: T, pred: (e: Extract<ServerEvent, { t: T }>) => boolean = () => true) {
      const end = Date.now() + 3000;
      while (Date.now() < end) {
        const found = events.find((e) => e.t === t && pred(e as any));
        if (found) return found as Extract<ServerEvent, { t: T }>;
        await sleep(10);
      }
      throw new Error(`timeout esperando ${t}`);
    },
  };
  return c;
}
type Client = ReturnType<typeof connect>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let seq = 0;

/** Três pessoas na sala 1 (a última, `old`, com app antigo) e uma na sala 2. */
async function setup() {
  const people: { token: string; user: any }[] = [];
  for (let i = 0; i < 4; i++) {
    const r = await call('POST', '/auth/register', { username: `voz_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    people.push(r.json);
  }
  const server = (await call('POST', '/servers', { name: 'Voz', template: 'games' }, people[0].token)).json;
  const invite = (await call('POST', `/servers/${server.id}/invites`, {}, people[0].token)).json;
  for (const p of people.slice(1)) await call('POST', `/invites/${invite.code}/join`, {}, p.token);
  const rooms = server.channels.filter((c: any) => c.type === 'voice').map((c: any) => c.id as string);
  const features = [['rps', 'rtc-reset'], ['rps', 'rtc-reset'], null, ['rps', 'rtc-reset']];
  const ws: Client[] = [];
  for (const [i, p] of people.entries()) {
    const c = connect(p.token, features[i]);
    c.sessionId = (await c.wait('ready')).sessionId;
    c.send({ op: 'voice.join', channelId: i === 3 ? rooms[1] : rooms[0] });
    await c.wait('voice.state', (e) => e.state.userId === p.user.id);
    ws.push(c);
  }
  return { ws, ids: people.map((p) => p.user.id as string), done: () => ws.forEach((c) => c.ws.close()) };
}

test('app novo recebe o pedido de recomeçar como sinal, sem fingir saída', async () => {
  const { ws: [a, b], ids, done } = await setup();
  b.clear();
  a.send({ op: 'rtc.reset', to: b.sessionId });
  const e = await b.wait('rtc.signal');
  assert.equal(e.from, a.sessionId);
  assert.equal(e.fromUser, ids[0]);
  assert.deepEqual(e.data, { kind: 'reset' });
  await sleep(100);
  assert.ok(!b.events.some((x) => x.t === 'voice.leave'), 'app novo não vê ninguém saindo');
  done();
});

test('app antigo vê a pessoa sair e voltar, e refaz a conexão sozinho', async () => {
  const { ws: [a, , old, other], ids, done } = await setup();
  for (const c of [a, old, other]) c.clear();
  a.send({ op: 'rtc.reset', to: old.sessionId });
  const leave = await old.wait('voice.leave');
  assert.equal(leave.sessionId, a.sessionId);
  const back = await old.wait('voice.state', (e) => e.state.sessionId === a.sessionId);
  assert.equal(back.state.userId, ids[0]);
  assert.equal(old.events.indexOf(leave) < old.events.indexOf(back), true, 'sai antes de voltar');
  await sleep(100);
  // Ninguém mais fica sabendo: para o resto, ninguém saiu.
  assert.ok(!a.events.some((x) => x.t === 'voice.leave'));
  assert.ok(!other.events.some((x) => x.t === 'voice.leave'));
  done();
});

test('só entre duas pessoas da mesma sala, e nunca consigo mesmo', async () => {
  const { ws: [a, b, , other], done } = await setup();
  for (const c of [a, b, other]) c.clear();
  a.send({ op: 'rtc.reset', to: other.sessionId }); // outra sala
  a.send({ op: 'rtc.reset', to: a.sessionId }); // eu mesmo
  a.send({ op: 'rtc.reset', to: 'nao-existe' });
  await sleep(200);
  for (const c of [a, b, other]) assert.ok(!c.events.some((x) => x.t === 'rtc.signal' || x.t === 'voice.leave'));
  // Fora da voz também não pede nada.
  a.send({ op: 'voice.leave' });
  await a.wait('voice.leave', (e) => e.sessionId === a.sessionId);
  b.clear();
  a.send({ op: 'rtc.reset', to: b.sessionId });
  await sleep(200);
  assert.ok(!b.events.some((x) => x.t === 'rtc.signal'));
  done();
});
