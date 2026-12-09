// Pedra, papel e tesoura na sala de voz.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { TERMS_VERSION, type RpsGame, type ServerEvent } from '../../shared/protocol.ts';
import { createEloServer } from '../src/app.ts';
import { Store } from '../src/db.ts';
import { judge } from '../src/rps.ts';

// Fases curtas para o teste não demorar.
const TIMES = { invite: 400, pick: 500, reveal: 60, over: 500, cooldown: 300 };

let base = '';
let wsBase = '';
let close: () => void;
const open = new Set<WebSocket>();

before(async () => {
  process.env.ELO_RATE_LIMIT = 'off';
  const { server } = createEloServer(new Store('', ':memory:'), { watchUpdates: false, rpsTimes: TIMES });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}/api`;
  wsBase = `ws://127.0.0.1:${port}/ws`;
  close = () => server.close();
});
after(() => {
  // Um teste que falha no meio deixaria conexão aberta, e o processo não terminaria.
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
function connect(token: string, features: unknown = ['rps']) {
  const ws = new WebSocket(wsBase);
  open.add(ws);
  const events: ServerEvent[] = [];
  const waiters: { pred: (e: ServerEvent) => boolean; resolve: (e: any) => void }[] = [];
  ws.onmessage = (m) => {
    const e = JSON.parse(String(m.data)) as ServerEvent;
    events.push(e);
    for (const w of [...waiters]) if (w.pred(e)) (waiters.splice(waiters.indexOf(w), 1), w.resolve(e));
  };
  ws.onopen = () => ws.send(JSON.stringify({ op: 'auth', token, ...(features === null ? {} : { features }) }));
  return {
    ws,
    events,
    clear: () => events.splice(0),
    send: (op: unknown) => ws.send(JSON.stringify(op)),
    games: () => events.filter((e) => e.t === 'rps.state').map((e) => (e as Extract<ServerEvent, { t: 'rps.state' }>).game),
    wait<T extends ServerEvent['t']>(t: T, pred: (e: Extract<ServerEvent, { t: T }>) => boolean = () => true) {
      const found = events.find((e) => e.t === t && pred(e as any));
      if (found) return Promise.resolve(found as Extract<ServerEvent, { t: T }>);
      return new Promise<Extract<ServerEvent, { t: T }>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timeout esperando ${t}`)), 3000);
        waiters.push({ pred: (e) => e.t === t && pred(e as any), resolve: (e) => (clearTimeout(timer), resolve(e)) });
      });
    },
  };
}
type Client = ReturnType<typeof connect>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const state = (c: Client, pred: (g: RpsGame) => boolean) => c.wait('rps.state', (e) => pred(e.game)).then((e) => e.game);
let seq = 0;

/** n pessoas na mesma sala de voz. `old` = índices que usam um app antigo. */
async function room(n: number, old: number[] = []) {
  const people: { token: string; user: any }[] = [];
  for (let i = 0; i < n; i++) {
    const r = await call('POST', '/auth/register', { username: `jogador_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    people.push(r.json);
  }
  const server = (await call('POST', '/servers', { name: 'Jogos', template: 'games' }, people[0].token)).json;
  const invite = (await call('POST', `/servers/${server.id}/invites`, {}, people[0].token)).json;
  for (const p of people.slice(1)) await call('POST', `/invites/${invite.code}/join`, {}, p.token);
  const voice = server.channels.filter((c: any) => c.type === 'voice');
  const ws: Client[] = [];
  for (const [i, p] of people.entries()) {
    const c = connect(p.token, old.includes(i) ? null : ['rps']);
    await c.wait('ready');
    c.send({ op: 'voice.join', channelId: voice[0].id });
    await c.wait('voice.state', (e) => e.state.userId === p.user.id);
    ws.push(c);
  }
  const done = () => ws.forEach((c) => c.ws.close());
  return { people, server, voice, ws, ids: people.map((p) => p.user.id as string), done };
}

/** Convida, aceita e devolve o id da partida já na primeira escolha. */
async function start(a: Client, b: Client, to: string, bestOf = 3) {
  for (const c of [a, b]) c.clear(); // só interessa a partida nova
  a.send({ op: 'rps.challenge', to, bestOf });
  const { id } = await state(b, (g) => g.phase === 'invite');
  b.send({ op: 'rps.answer', id, accept: true });
  await Promise.all([a, b].map((c) => state(c, (g) => g.id === id && g.phase === 'pick')));
  return id;
}

test('quem ganha de quem', () => {
  assert.equal(judge('rock', 'scissors'), 0);
  assert.equal(judge('scissors', 'paper'), 0);
  assert.equal(judge('paper', 'rock'), 0);
  assert.equal(judge('scissors', 'rock'), 1);
  assert.equal(judge('paper', 'paper'), null);
  assert.equal(judge(null, 'rock'), 1, 'quem não jogou perde');
  assert.equal(judge('rock', null), 0);
});

describe('partida', () => {
  test('a jogada fica em segredo até as duas chegarem; melhor de 3 acaba em 2 e tem revanche', async () => {
    const { ws, ids, done } = await room(3);
    const [a, b, c] = ws;
    a.send({ op: 'rps.challenge', to: ids[1], bestOf: 3 });
    const inv = await state(b, (g) => g.phase === 'invite');
    assert.deepEqual(inv.players, [ids[0], ids[1]]);
    assert.ok(inv.until > Date.now());
    await state(a, (g) => g.phase === 'invite');
    await sleep(50);
    assert.equal(c.games().length, 0, 'o convite é só entre os dois');

    a.send({ op: 'rps.answer', id: inv.id, accept: true });
    c.send({ op: 'rps.answer', id: inv.id, accept: true });
    await sleep(50);
    assert.equal(a.games().some((g) => g.phase === 'pick'), false, 'só quem foi chamado aceita');

    b.send({ op: 'rps.answer', id: inv.id, accept: true });
    const first = await state(c, (g) => g.phase === 'pick');
    assert.equal(first.picks, null, 'quem assiste vê a partida, não as mãos');

    a.send({ op: 'rps.pick', id: inv.id, move: 'rock' });
    const half = await state(b, (g) => g.ready[0]);
    assert.equal(half.picks, null);
    assert.equal(JSON.stringify(b.events).includes('"rock"'), false, 'a jogada não vaza para o outro');
    assert.equal(JSON.stringify(c.events).includes('"rock"'), false);

    a.send({ op: 'rps.pick', id: inv.id, move: 'paper' }); // não dá para trocar
    c.send({ op: 'rps.pick', id: inv.id, move: 'paper' }); // nem quem só assiste joga
    b.send({ op: 'rps.pick', id: inv.id, move: 'lagarto' }); // nem jogada inventada
    await sleep(50);
    b.send({ op: 'rps.pick', id: inv.id, move: 'scissors' });
    const shown = await state(c, (g) => g.phase === 'reveal');
    assert.deepEqual(shown.picks, ['rock', 'scissors']);
    assert.equal(shown.winner, 0);
    assert.deepEqual(shown.score, [1, 0]);

    // Empate repete a rodada.
    await state(a, (g) => g.phase === 'pick' && g.turn === 2);
    a.send({ op: 'rps.pick', id: inv.id, move: 'paper' });
    b.send({ op: 'rps.pick', id: inv.id, move: 'paper' });
    const tie = await state(a, (g) => g.phase === 'reveal' && g.turn === 2);
    assert.equal(tie.winner, null);
    assert.equal(tie.round, 2);
    const redo = await state(a, (g) => g.phase === 'pick' && g.turn === 3);
    assert.equal(redo.round, 2);
    assert.deepEqual(redo.ready, [false, false]);

    a.send({ op: 'rps.pick', id: inv.id, move: 'scissors' });
    b.send({ op: 'rps.pick', id: inv.id, move: 'paper' });
    const over = await state(b, (g) => g.phase === 'over');
    assert.deepEqual(over.score, [2, 0]);
    assert.equal(over.winner, 0);

    b.send({ op: 'rps.again', id: inv.id });
    const asked = await state(a, (g) => g.phase === 'over' && g.again[1]);
    assert.deepEqual(asked.again, [false, true]);
    a.send({ op: 'rps.again', id: inv.id });
    const rematch = await state(b, (g) => g.phase === 'pick' && g.turn === 4);
    assert.deepEqual([rematch.score, rematch.round, rematch.again], [[0, 0], 1, [false, false]]);
    done();
  });

  test('não escolheu a tempo perde a rodada; ninguém escolheu encerra; resultado some sozinho', async () => {
    const { ws, ids, done } = await room(2);
    const [a, b] = ws;
    const id = await start(a, b, ids[1], 1);
    b.send({ op: 'rps.pick', id, move: 'paper' });
    const r = await state(a, (g) => g.phase === 'reveal');
    assert.deepEqual([r.picks, r.winner], [[null, 'paper'], 1]);
    const over = await state(a, (g) => g.phase === 'over');
    assert.equal(over.winner, 1);
    const end = await a.wait('rps.end', (e) => e.id === id);
    assert.equal(end.reason, 'closed');

    const second = await start(a, b, ids[1], 1);
    const idle = await b.wait('rps.end', (e) => e.id === second);
    assert.equal(idle.reason, 'idle');
    done();
  });

  test('formato inválido vira melhor de 3', async () => {
    const { ws, ids, done } = await room(2);
    ws[0].send({ op: 'rps.challenge', to: ids[1], bestOf: 99 });
    assert.equal((await state(ws[1], () => true)).bestOf, 3);
    done();
  });
});

describe('desafio', () => {
  test('recusar, esperar para chamar de novo, não responder e retirar', async () => {
    const { ws, ids, done } = await room(2);
    const [a, b] = ws;
    a.send({ op: 'rps.challenge', to: ids[1], bestOf: 3 });
    const one = await state(b, () => true);
    b.send({ op: 'rps.answer', id: one.id, accept: false });
    const no = await a.wait('rps.end', (e) => e.id === one.id);
    assert.deepEqual([no.reason, no.by], ['declined', ids[1]]);

    a.send({ op: 'rps.challenge', to: ids[1], bestOf: 3 });
    await a.wait('error', (e) => /recusou agora há pouco/.test(e.message));
    await sleep(TIMES.cooldown + 30);

    a.send({ op: 'rps.challenge', to: ids[1], bestOf: 3 });
    const two = await state(b, (g) => g.id !== one.id);
    assert.equal((await b.wait('rps.end', (e) => e.id === two.id)).reason, 'expired');

    a.send({ op: 'rps.challenge', to: ids[1], bestOf: 3 });
    const three = await state(b, (g) => g.id !== one.id && g.id !== two.id);
    a.send({ op: 'rps.quit', id: three.id });
    assert.equal((await b.wait('rps.end', (e) => e.id === three.id)).reason, 'cancelled');
    done();
  });

  test('os dois se chamam ao mesmo tempo: começa na hora', async () => {
    const { ws, ids, done } = await room(2);
    ws[0].send({ op: 'rps.challenge', to: ids[1], bestOf: 5 });
    await state(ws[1], (g) => g.phase === 'invite');
    ws[1].send({ op: 'rps.challenge', to: ids[0], bestOf: 1 });
    const g = await state(ws[0], (x) => x.phase === 'pick');
    assert.equal(g.bestOf, 5);
    done();
  });

  test('uma partida por pessoa, mas a tela de resultado não prende ninguém', async () => {
    const { ws, ids, done } = await room(3);
    const [a, b, c] = ws;
    const id = await start(a, b, ids[1], 1);
    c.send({ op: 'rps.challenge', to: ids[0], bestOf: 3 });
    await c.wait('error', (e) => /já está numa partida/.test(e.message));
    a.send({ op: 'rps.challenge', to: ids[2], bestOf: 3 });
    await a.wait('error', (e) => /Termine a sua partida/.test(e.message));

    a.send({ op: 'rps.pick', id, move: 'rock' });
    b.send({ op: 'rps.pick', id, move: 'paper' });
    await state(c, (g) => g.phase === 'over');
    c.send({ op: 'rps.challenge', to: ids[0], bestOf: 3 });
    const next = await state(a, (g) => g.phase === 'invite' && g.players[0] === ids[2]);
    assert.notEqual(next.id, id);
    assert.equal((await b.wait('rps.end', (e) => e.id === id)).reason, 'closed');
    done();
  });

  test('só com quem está na mesma sala, e nunca comigo mesmo', async () => {
    const { ws, ids, voice, done } = await room(2);
    const [a, b] = ws;
    a.send({ op: 'rps.challenge', to: ids[0], bestOf: 3 });
    b.clear();
    b.send({ op: 'voice.join', channelId: voice[1].id });
    await b.wait('voice.state', (e) => e.state.channelId === voice[1].id);
    a.send({ op: 'rps.challenge', to: ids[1], bestOf: 3 });
    await a.wait('error', (e) => /não está nesta sala/.test(e.message));
    b.send({ op: 'voice.leave' });
    await b.wait('voice.leave', (e) => e.userId === ids[1]);
    b.send({ op: 'rps.challenge', to: ids[0], bestOf: 3 });
    await b.wait('error', (e) => /Entre na sala de voz/.test(e.message));
    assert.equal(a.games().length + b.games().length, 0);
    done();
  });

  test('bloqueio impede dos dois lados sem contar que é bloqueio', async () => {
    const { ws, ids, people, done } = await room(2);
    await call('PUT', `/blocks/${ids[1]}`, undefined, people[0].token);
    for (const [from, to] of [
      [0, 1],
      [1, 0],
    ]) {
      ws[from].send({ op: 'rps.challenge', to: ids[to], bestOf: 3 });
      const e = await ws[from].wait('error', (x) => /Não deu para desafiar/.test(x.message));
      assert.doesNotMatch(e.message, /bloque/i);
    }
    assert.equal(ws[1].games().length, 0);
    done();
  });
});

describe('quem sai', () => {
  test('sair da sala, cair ou trocar de sala encerra a partida', async () => {
    for (const how of ['leave', 'drop', 'move'] as const) {
      const { ws, ids, voice, done } = await room(2);
      const id = await start(ws[0], ws[1], ids[1]);
      if (how === 'leave') ws[1].send({ op: 'voice.leave' });
      else if (how === 'drop') ws[1].ws.close();
      else ws[1].send({ op: 'voice.join', channelId: voice[1].id });
      const end = await ws[0].wait('rps.end', (e) => e.id === id);
      assert.deepEqual([end.reason, end.by], ['left', ids[1]], how);
      if (how !== 'drop') await ws[1].wait('rps.end', (e) => e.id === id);
      done();
    }
  });

  test('desistir no meio encerra; quem só assiste não encerra nada', async () => {
    const { ws, ids, done } = await room(3);
    const [a, b, c] = ws;
    const id = await start(a, b, ids[1]);
    c.send({ op: 'rps.quit', id });
    await sleep(60);
    assert.equal(a.events.some((e) => e.t === 'rps.end'), false);
    a.send({ op: 'rps.quit', id });
    assert.deepEqual([(await c.wait('rps.end')).reason, (await b.wait('rps.end')).by], ['left', ids[0]]);
    done();
  });

  test('quem chega no meio vê a partida que está rolando', async () => {
    const { ws, ids, voice, done } = await room(3);
    const [a, b, c] = ws;
    c.send({ op: 'voice.leave' });
    await c.wait('voice.leave', (e) => e.userId === ids[2]);
    const id = await start(a, b, ids[1]);
    assert.equal(c.games().length, 0, 'fora da sala não recebe nada');
    c.send({ op: 'voice.join', channelId: voice[0].id });
    assert.equal((await state(c, () => true)).id, id);
    done();
  });

  test('apagar o servidor no meio não deixa partida presa', async () => {
    const { ws, ids, people, server, done } = await room(2);
    const id = await start(ws[0], ws[1], ids[1]);
    await call('DELETE', `/servers/${server.id}`, undefined, people[0].token);
    await ws[1].wait('rps.end', (e) => e.id === id);
    done();
  });
});

describe('apps antigos (3.5.0)', () => {
  test('não recebem nada do jogo, e desafiar um deles explica por quê', async () => {
    const { ws, ids, done } = await room(3, [2]);
    const [a, b, old] = ws;
    const seat = await a.wait('voice.state', (e) => e.state.userId === ids[2]);
    assert.equal('rps' in seat.state, false);
    const mine = await a.wait('voice.state', (e) => e.state.userId === ids[1]);
    assert.equal(mine.state.rps, true);

    a.send({ op: 'rps.challenge', to: ids[2], bestOf: 3 });
    await a.wait('error', (e) => /ainda não tem o jogo/.test(e.message));
    const id = await start(a, b, ids[1], 1);
    a.send({ op: 'rps.pick', id, move: 'rock' });
    b.send({ op: 'rps.pick', id, move: 'scissors' });
    await state(a, (g) => g.phase === 'over');
    assert.equal(old.events.some((e) => e.t.startsWith('rps')), false);
    done();
  });

  test('features estranhas não derrubam a conexão', async () => {
    const { people, done } = await room(1);
    const c = connect(people[0].token, { rps: 'sim' });
    await c.wait('ready');
    c.send({ op: 'rps.pick', id: { a: 1 }, move: null });
    c.send({ op: 'rps.challenge', to: 5 });
    c.send({ op: 'ping' });
    await c.wait('pong');
    c.ws.close();
    done();
  });
});
