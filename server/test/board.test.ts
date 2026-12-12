// Quadro de ideias da sala de voz.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { BOARD, cleanStroke, distanceTo, type Stroke } from '../../shared/board.ts';
import { TERMS_VERSION, type ServerEvent } from '../../shared/protocol.ts';
import { createEloServer } from '../src/app.ts';
import { Boards } from '../src/board.ts';
import { Store } from '../src/db.ts';

const stroke = (id: string, extra: object = {}) => ({ id: `traco-${id}`, tool: 'pen', ink: 1, size: 0, pts: [10, 10, 50, 50], ...extra });

test('só passa traço que dá para desenhar', () => {
  assert.deepEqual(cleanStroke(stroke('001', { by: 'outra pessoa', extra: 1 })), { id: 'traco-001', tool: 'pen', ink: 1, size: 0, pts: [10, 10, 50, 50] });
  assert.deepEqual(cleanStroke(stroke('001', { pts: [-5, 2000.4] }))!.pts, [0, BOARD.h], 'fora da folha volta para a beirada');
  for (const bad of [{ tool: 'bomba' }, { ink: 99 }, { size: -1 }, { pts: [1] }, { pts: [1, NaN] }, { pts: [1, '2'] }, { pts: new Array(BOARD.strokeMax + 2).fill(1) }, { id: 'x' }, { tool: 'text', text: '  ' }]) {
    assert.equal(cleanStroke(stroke('001', bad)), null, JSON.stringify(bad).slice(0, 60));
  }
  assert.equal(cleanStroke(stroke('001', { tool: 'text', text: ` oi\u0007 ${'a'.repeat(300)}` }))!.text!.length, BOARD.textMax);
  assert.equal(distanceTo([0, 0, 100, 0], 50, 7), 7);
  assert.equal(distanceTo([3, 4], 0, 0), 5);
});

let base = '';
let wsBase = '';
let close: () => void;
let store: Store;
const open = new Set<WebSocket>();
before(async () => {
  process.env.ELO_RATE_LIMIT = 'off';
  store = new Store('', ':memory:');
  const { server } = createEloServer(store, { watchUpdates: false });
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
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return (await res.json()) as any;
}
async function connect(token: string, features = ['board']) {
  const ws = new WebSocket(wsBase);
  open.add(ws);
  const events: ServerEvent[] = [];
  ws.onmessage = (m) => events.push(JSON.parse(String(m.data)));
  await new Promise((r) => (ws.onopen = r));
  ws.send(JSON.stringify({ op: 'auth', token, features }));
  const next = async <T extends ServerEvent['t']>(t: T, pred: (e: Extract<ServerEvent, { t: T }>) => boolean = () => true) => {
    for (let i = 0; i < 300; i++) {
      const at = events.findIndex((e) => e.t === t && pred(e as any));
      if (at >= 0) return events.splice(at, 1)[0] as Extract<ServerEvent, { t: T }>;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`não chegou: ${t}`);
  };
  await next('ready');
  return { ws, events, next, send: (op: unknown) => ws.send(JSON.stringify(op)), has: (t: string) => events.some((e) => e.t === t) };
}
let seq = 0;
/** dono, membro, membro com app antigo */
async function room() {
  const people = [];
  for (let i = 0; i < 3; i++) people.push(await call('POST', '/auth/register', { username: `quadro_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION }));
  const server = await call('POST', '/servers', { name: 'Ideias', template: 'games' }, people[0].token);
  const invite = await call('POST', `/servers/${server.id}/invites`, {}, people[0].token);
  for (const p of people.slice(1)) await call('POST', `/invites/${invite.code}/join`, {}, p.token);
  const voice = server.channels.find((c: any) => c.type === 'voice').id as string;
  const ws = [];
  for (const [i, p] of people.entries()) {
    const c = await connect(p.token, i === 2 ? [] : ['board']);
    c.send({ op: 'voice.join', channelId: voice });
    await c.next('voice.state', (e) => e.state.userId === p.user.id);
    ws.push(c);
  }
  return { ws, ids: people.map((p) => p.user.id as string), tokens: people.map((p) => p.token as string), voice, server };
}
const quiet = () => new Promise((r) => setTimeout(r, 80));

test('desenhar junto: rascunho, traço, apagar, regra de quem desenha', async () => {
  const { ws: [owner, member, old], ids, voice } = await room();
  member!.send({ op: 'board.open' }); // qualquer pessoa da sala abre, e manda no quadro
  const first = (await owner!.next('board.state')).board;
  assert.deepEqual([first.host, first.rule, first.strokes], [ids[1], 'all', []]);
  await member!.next('board.state');

  owner!.send({ op: 'board.live', stroke: stroke('aaa') });
  assert.equal((await member!.next('board.live')).stroke.by, ids[0]);
  await quiet();
  assert.ok(!owner!.has('board.live'), 'quem desenha não recebe o próprio rascunho');
  owner!.send({ op: 'board.add', stroke: stroke('aaa') });
  member!.send({ op: 'board.add', stroke: stroke('bbb', { tool: 'text', text: 'ideia' }) });
  await member!.next('board.add', (e) => e.stroke.id === 'traco-aaa' && e.stroke.by === ids[0]);
  await owner!.next('board.add', (e) => e.stroke.text === 'ideia');

  // só quem foi escolhido: o membro é quem abriu, então continua; o dono tem o poder do cargo
  member!.send({ op: 'board.rule', rule: 'some', allowed: ['gente-de-fora'] });
  const rule = await owner!.next('board.rule');
  assert.deepEqual([rule.rule, rule.allowed], ['some', []]);
  owner!.send({ op: 'board.add', stroke: stroke('ccc') });
  await member!.next('board.add', (e) => e.stroke.id === 'traco-ccc');

  // apagar: quem abriu apaga qualquer um
  member!.send({ op: 'board.erase', ids: ['traco-aaa', 'nao-existe'] });
  assert.deepEqual((await owner!.next('board.erase')).ids, ['traco-aaa']);
  assert.deepEqual(store.boardStrokes(voice).map((s) => s.id), ['traco-bbb', 'traco-ccc']);
  assert.ok(!old!.events.some((e) => e.t.startsWith('board')), 'app antigo não recebe nada');

  // quem abriu saiu: o quadro passa para outra pessoa, e a folha continua
  member!.send({ op: 'voice.leave' });
  assert.equal((await owner!.next('board.rule')).host, ids[0]);
  member!.send({ op: 'voice.join', channelId: voice });
  const back = (await member!.next('board.state')).board;
  assert.deepEqual([back.host, back.strokes.length], [ids[0], 2]);

  // agora ele é só mais um: não desenha, não apaga o dos outros, não limpa, não muda a regra
  for (const op of [{ op: 'board.add', stroke: stroke('ddd') }, { op: 'board.live', stroke: stroke('ddd') }, { op: 'board.erase', ids: ['traco-bbb'] }, { op: 'board.clear' }, { op: 'board.close' }, { op: 'board.rule', rule: 'all', allowed: [] }]) member!.send(op);
  await quiet();
  assert.equal(store.boardStrokes(voice).length, 2);
  owner!.events.length = 0;
  owner!.send({ op: 'board.rule', rule: 'some', allowed: [ids[1]] });
  await member!.next('board.rule', (e) => e.allowed.includes(ids[1]!));
  member!.send({ op: 'board.erase', ids: ['traco-bbb', 'traco-ccc'] }); // só o seu
  assert.deepEqual((await owner!.next('board.erase')).ids, ['traco-bbb']);

  owner!.send({ op: 'board.close' });
  await member!.next('board.end');
  owner!.send({ op: 'board.open' }); // abrir de novo traz a folha
  assert.deepEqual((await member!.next('board.state')).board.strokes.map((s: Stroke) => s.id), ['traco-ccc']);
  owner!.send({ op: 'board.clear' });
  await member!.next('board.clear');
  assert.equal(store.boardStrokes(voice).length, 0);
});

test('a folha tem limite, e a mesma pessoa em outra janela não perde o quadro', () => {
  const s = new Store('', ':memory:');
  s.db.exec('PRAGMA foreign_keys = OFF');
  const b = new Boards(s);
  assert.equal(b.start('s', 'c', 'ana'), true);
  assert.equal(b.start('s', 'c', 'bia'), false);
  const long = new Array(BOARD.strokeMax).fill(5);
  let n = 0;
  while (b.add('c', 'ana', stroke(`n${n}`, { pts: long })) !== 'full') n++;
  assert.equal(n, BOARD.sheetMax / BOARD.strokeMax);
  assert.equal(b.add('c', 'ana', stroke('n0')), null, 'mesmo id de novo não entra');
  b.erase('c', 'ana', true, ['traco-n0']);
  assert.notEqual(b.add('c', 'ana', stroke('novo', { pts: long })), 'full');
  assert.equal(b.left('c', 'ana', ['bia', 'ana']), null);
  assert.equal(b.left('c', 'ana', ['bia']), 'host');
  assert.equal(b.left('c', 'bia', []), 'closed');
  assert.equal(b.get('c'), null);
});
