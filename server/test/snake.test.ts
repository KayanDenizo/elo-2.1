// Cobrinha: as regras, e a arena da sala de ponta a ponta pelo socket.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { TERMS_VERSION, type ServerEvent } from '../../shared/protocol.ts';
import { ahead, applyTick, feed, placeSnakes, SNAKE, step, stepMs, type SnakeGame } from '../../shared/snake.ts';
import { createEloServer } from '../src/app.ts';
import { Store } from '../src/db.ts';

const at = (x: number, y: number) => y * SNAKE.w + x;
const arena = (players: SnakeGame['players'], food: number[] = []): SnakeGame => ({ id: 'a', serverId: 's', channelId: 'c', phase: 'play', players, food, n: 0, until: 0, winner: null });
const snake = (userId: string, body: number[], dir: 0 | 1 | 2 | 3) => ({ userId, body, dir, alive: true, size: body.length });
// comida sempre longe, para não atrapalhar
const far = () => 0.999;

test('regras: parede, comida, corpo, batida de frente e rabo que sai da casa', () => {
  assert.equal(ahead(at(0, 5), 3), null);
  assert.equal(ahead(at(SNAKE.w - 1, 5), 1), null);
  assert.equal(ahead(at(3, 0), 0), null);
  assert.equal(ahead(at(3, 3), 2), at(3, 4));

  const wall = arena([snake('a', [at(0, 5), at(1, 5), at(2, 5)], 3)]);
  step(wall, far);
  assert.equal(wall.players[0]!.alive, false);
  assert.ok(wall.food.includes(at(0, 5)) && wall.food.includes(at(2, 5)), 'quem cai vira comida');

  const eat = arena([snake('a', [at(5, 5), at(4, 5), at(3, 5)], 1)], [at(6, 5)]);
  const t = step(eat, far);
  assert.deepEqual([eat.players[0]!.body.length, eat.players[0]!.size, t.grew], [4, 4, [0]]);
  assert.ok(!eat.food.includes(at(6, 5)));

  // duas cabeças na mesma casa: caem as duas
  const head = arena([snake('a', [at(5, 5), at(4, 5)], 1), snake('b', [at(7, 5), at(8, 5)], 3)]);
  step(head, far);
  assert.deepEqual(head.players.map((p) => p.alive), [false, false]);
  // frente a frente, coladas: também
  const swap = arena([snake('a', [at(5, 5), at(4, 5)], 1), snake('b', [at(6, 5), at(7, 5)], 3)]);
  step(swap, far);
  assert.deepEqual(swap.players.map((p) => p.alive), [false, false]);

  // bater no corpo do outro derruba só quem bateu
  const side = arena([snake('a', [at(5, 5), at(4, 5)], 1), snake('b', [at(6, 4), at(6, 5), at(6, 6)], 0)]);
  step(side, far);
  assert.deepEqual(side.players.map((p) => p.alive), [false, true]);
  // a casa que o rabo acabou de deixar está livre
  const ring = arena([snake('a', [at(5, 5), at(6, 5), at(6, 6), at(5, 6)], 2)]);
  step(ring, far);
  assert.equal(ring.players[0]!.alive, true);
});

test('o app, só com os resumos, chega no mesmo jogo do servidor', () => {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let round = 0; round < 30; round++) {
    const real = arena(placeSnakes(['a', 'b', 'c', 'd', 'e', 'f'].slice(0, 1 + (round % 6))));
    feed(real, random);
    let seen: SnakeGame = structuredClone(real);
    for (let i = 0; i < 400 && real.players.some((p) => p.alive); i++) {
      for (const p of real.players) if (random() < 0.3) p.dir = ((p.dir + (random() < 0.5 ? 1 : 3)) % 4) as 0 | 1 | 2 | 3;
      seen = applyTick(seen, JSON.parse(JSON.stringify(step(real, random))));
      assert.deepEqual(seen.players.map((p) => [p.alive, p.size, p.body]), real.players.map((p) => [p.alive, p.size, p.body]));
      assert.deepEqual(seen.food, real.food);
      const cells = [...real.food, ...real.players.flatMap((p) => p.body)];
      assert.equal(new Set(cells).size, cells.length, 'duas coisas na mesma casa');
    }
  }
  assert.ok(stepMs(0) === SNAKE.tick && stepMs(10_000) === SNAKE.fastest);
});

test('ninguém começa em cima de ninguém nem de cara para a parede', () => {
  for (let n = 1; n <= SNAKE.players; n++) {
    const list = placeSnakes(Array.from({ length: n }, (_, i) => String(i)));
    const cells = list.flatMap((p) => p.body);
    assert.equal(new Set(cells).size, cells.length);
    for (const p of list) {
      let c: number | null = p.body[0]!;
      for (let k = 0; k < 12; k++) assert.notEqual((c = ahead(c!, p.dir)), null);
    }
  }
});

// ------------------------------------------------------------ pelo socket --
let base = '';
let wsBase = '';
let close: () => void;
const open = new Set<WebSocket>();
before(async () => {
  process.env.ELO_RATE_LIMIT = 'off';
  const { server } = createEloServer(new Store('', ':memory:'), { watchUpdates: false, snakeTimes: { count: 40, step: () => 8, idle: 600 } });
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
function connect(token: string, features: string[]) {
  const ws = new WebSocket(wsBase);
  open.add(ws);
  const events: ServerEvent[] = [];
  let wake: (() => void)[] = [];
  ws.onmessage = (m) => {
    events.push(JSON.parse(String(m.data)));
    for (const w of wake.splice(0)) w();
  };
  ws.onopen = () => ws.send(JSON.stringify({ op: 'auth', token, features }));
  const wait = async <T>(pick: (e: ServerEvent) => T | undefined | false | null, what = ''): Promise<T> => {
    const end = Date.now() + 4000;
    for (;;) {
      for (const e of events) {
        const r = pick(e);
        if (r) return r;
      }
      if (Date.now() > end) throw new Error(`não chegou: ${what}`);
      await new Promise<void>((r) => (wake.push(r), setTimeout(r, 200)));
    }
  };
  return { events, wait, send: (op: unknown) => ws.send(JSON.stringify(op)), state: (phase: string, n = 0) => wait((e) => e.t === 'snake.state' && e.game.phase === phase && e.game.players.length >= n && e.game, `${phase} com ${n}`) };
}
let seq = 0;
async function room(features: string[][]) {
  const people = [];
  for (const _ of features) people.push(await call('POST', '/auth/register', { username: `cobra_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION }));
  const server = await call('POST', '/servers', { name: 'Cobras', template: 'games' }, people[0].token);
  const invite = await call('POST', `/servers/${server.id}/invites`, {}, people[0].token);
  for (const p of people.slice(1)) await call('POST', `/invites/${invite.code}/join`, {}, p.token);
  const voice = server.channels.find((c: any) => c.type === 'voice').id;
  const ws = [];
  for (const [i, p] of people.entries()) {
    const c = connect(p.token, features[i]!);
    await c.wait((e) => e.t === 'ready', 'ready');
    c.send({ op: 'voice.join', channelId: voice });
    await c.wait((e) => e.t === 'voice.state' && e.state.userId === p.user.id, 'entrar na voz');
    ws.push(c);
  }
  return { ws, ids: people.map((p) => p.user.id as string), voice };
}

test('a dois: abrir, entrar, jogar até um cair, e jogar de novo', async () => {
  const { ws: [a, b, old], ids } = await room([['snake', 'chess'], ['snake', 'chess'], []]);
  a!.send({ op: 'snake.enter' });
  await b!.state('wait', 1); // a sala toda vê a arena aberta
  b!.send({ op: 'snake.start' }); // de fora não começa
  b!.send({ op: 'snake.enter' });
  await a!.state('wait', 2);
  a!.send({ op: 'snake.start' });
  await b!.state('count', 2);
  // durante a partida não dá para ser chamado para o xadrez
  a!.send({ op: 'chess.challenge', to: ids[1], minutes: 0 });
  assert.match(await a!.wait((e) => e.t === 'error' && e.message, 'recusa do xadrez'), /cobrinha/);
  a!.send({ op: 'snake.turn', dir: 0 }); // sobe até a parede; a outra segue reto e cai depois
  const over = await b!.state('over');
  assert.equal(over.players.length, 2);
  assert.ok(over.winner === null || ids.includes(over.winner));
  assert.ok(b!.events.some((e) => e.t === 'snake.tick'));
  assert.ok(!old!.events.some((e) => e.t.startsWith('snake')), 'app antigo não recebe nada');

  b!.events.length = 0;
  b!.send({ op: 'snake.start' });
  const again = await b!.state('count', 2);
  assert.ok(again.players.every((p) => p.alive && p.body.length === SNAKE.start) && again.n === 0);
  a!.send({ op: 'voice.leave' }); // saiu da sala no meio: o outro ganha
  const left = await b!.state('over', 1);
  assert.equal(left.players.some((p) => p.userId === ids[1]), true);
});

test('sozinho dá para treinar, e a arena parada fecha sozinha', async () => {
  const { ws: [a, b], ids } = await room([['snake'], ['snake']]);
  a!.send({ op: 'snake.enter' });
  await a!.state('wait', 1);
  a!.send({ op: 'snake.start' });
  const over = await a!.state('over');
  assert.deepEqual([over.winner, over.players.length, over.players[0]!.userId], [null, 1, ids[0]]);
  assert.ok(over.n > 10, 'andou reto até a parede');
  await b!.wait((e) => e.t === 'snake.end', 'fechar sozinha');
  b!.send({ op: 'snake.enter' }); // e abre outra
  await a!.wait((e) => e.t === 'snake.state' && e.game.id !== over.id, 'arena nova');
});
