// O robô do xadrez e as partidas guardadas.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { fromUci, makeMove, outcome, parseFen, positionKey, replay, START_FEN } from '../../shared/chess.ts';
import { BOT_LEVELS, think } from '../../shared/chessBot.ts';
import { nextElo } from '../../shared/elo.ts';
import { LIMITS, TERMS_VERSION, type ChessRecord } from '../../shared/protocol.ts';
import { createEloServer } from '../src/app.ts';
import { Store } from '../src/db.ts';

const FOOL = ['f2f3', 'e7e5', 'g2g4', 'd8h4']; // mate em 2, das pretas
const pos = (fen: string) => parseFen(fen)!;

describe('o robô', () => {
  test('sempre joga um lance que vale, em todo nível', () => {
    let p = pos(START_FEN);
    let frozen = 0;
    // relógio que anda sozinho: o nível difícil não gasta 1,6 s por lance no teste
    const now = () => (frozen += 400);
    for (let i = 0; i < 40 && !outcome(p); i++) {
      const uci = think(p, BOT_LEVELS[i % 3]!, { now })!;
      const m = fromUci(p, uci);
      assert.ok(m, `${uci} não vale`);
      p = makeMove(p, m);
    }
    assert.equal(think(pos('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), 'medium'), null, 'afogado não tem o que jogar');
  });

  test('médio e difícil acham o mate e pegam peça de graça', () => {
    for (const level of ['medium', 'hard'] as const) {
      assert.equal(think(pos('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1'), level), 'd1d8');
      assert.equal(think(pos('rnb1kbnr/pppp1ppp/8/4p1q1/4P3/3P4/PPP2PPP/RNBQKBNR w KQkq - 0 3'), level), 'c1g5');
    }
  });

  test('ganhando, foge da repetição', () => {
    const p = pos('7k/8/8/8/8/8/4Q3/K7 w - - 0 1');
    const best = think(p, 'medium', { random: () => 0.5 })!;
    // a posição do melhor lance já apareceu duas vezes: repetir daria empate
    const seen = new Map([[positionKey(makeMove(p, fromUci(p, best)!)), 2]]);
    assert.notEqual(think(p, 'medium', { random: () => 0.5, seen }), best);
  });
});

test('rever confere a partida inteira', () => {
  assert.deepEqual(replay(FOOL), { turn: 'w', outcome: 'mate' });
  assert.deepEqual(replay(['e2e4']), { turn: 'b', outcome: null });
  assert.equal(replay(['e2e5']), null);
  assert.equal(replay([...FOOL, 'e2e4']), null, 'lance depois do fim');
});

// ------------------------------------------------------ partidas guardadas --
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
  return { status: res.status, json: (await res.json()) as any };
}
let seq = 0;
const person = async () => (await call('POST', '/auth/register', { username: `xadrez_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION })).json as { token: string; user: { id: string } };
const games = async (token: string) => (await call('GET', '/me/chess', undefined, token)).json as { games: ChessRecord[]; users: { id: string }[] };

test('contra o robô: confere os lances, decide quem ganhou e guarda só as últimas', async () => {
  const a = await person();
  const b = await person();
  const post = (body: unknown) => call('POST', '/me/chess', body, a.token);
  assert.equal((await post({ level: 'hard', color: 'w', moves: ['e2e5', 'e7e5'] })).status, 400);
  assert.equal((await post({ level: 'deus', color: 'w', moves: FOOL })).status, 400);
  assert.equal((await post({ level: 'easy', color: 'w', moves: FOOL })).status, 201); // levou mate
  assert.equal((await post({ level: 'hard', color: 'b', moves: FOOL })).status, 201); // deu mate
  assert.equal((await post({ level: 'medium', color: 'w', moves: ['e2e4', 'e7e5'] })).status, 201); // desistiu
  const mine = (await games(a.token)).games;
  assert.deepEqual(
    mine.map((g) => [g.level, g.white === a.user.id, g.winner, g.reason]),
    [
      ['medium', true, 'b', 'resign'],
      ['hard', false, 'b', 'mate'],
      ['easy', true, 'b', 'mate'],
    ],
  );
  assert.deepEqual(mine[1]!.moves, FOOL);
  assert.deepEqual((await games(b.token)).games, [], 'ninguém vê a partida dos outros');
  for (let i = 0; i < LIMITS.botGames + 5; i++) store.addChessGame({ ...mine[0]!, id: `z${String(i).padStart(5, '0')}` });
  assert.equal(store.chessGamesOf(a.user.id, 1000).length, LIMITS.botGames);
});

test('Elo contra o robô: ganhar do difícil vale mais, e voltar lance não vale', async () => {
  const a = await person();
  const post = async (body: object) => (await call('POST', '/me/chess', body, a.token)).json as { elo: { before: number; after: number } | null };
  assert.deepEqual((await post({ level: 'hard', color: 'b', moves: FOOL })).elo, { before: 1200, after: 1236 }); // deu mate no 1600
  assert.deepEqual((await post({ level: 'easy', color: 'w', moves: FOOL })).elo, { before: 1236, after: 1199 }); // levou mate do 800
  assert.equal((await post({ level: 'hard', color: 'b', moves: FOOL, rated: false })).elo, null);
  assert.equal(store.chessRating(a.user.id).elo, 1199);
  assert.equal(store.chessRating(a.user.id).games, 2);
  assert.equal(nextElo(2000, 1200, 1, 50), 2000, 'ganhar de quem tem muito menos quase não muda');
  assert.equal(nextElo(150, 2000, 0, 50), 150, 'não cai abaixo de 100... e quase nada contra quem é muito mais forte');
});

test('na sala: os dois ficam com a partida, e apagar a conta não leva a do outro', async () => {
  const [a, b] = [await person(), await person()];
  const server = (await call('POST', '/servers', { name: 'Xadrez', template: 'games' }, a!.token)).json;
  const invite = (await call('POST', `/servers/${server.id}/invites`, {}, a!.token)).json;
  await call('POST', `/invites/${invite.code}/join`, {}, b!.token);
  const voice = server.channels.find((c: any) => c.type === 'voice').id;
  const join = async (token: string) => {
    const ws = new WebSocket(wsBase);
    open.add(ws);
    const events: any[] = [];
    ws.onmessage = (m) => events.push(JSON.parse(String(m.data)));
    const wait = async (pred: (e: any) => boolean) => {
      for (let i = 0; i < 300; i++) {
        const e = events.findLast(pred);
        if (e) return e;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error('não chegou');
    };
    await new Promise((r) => (ws.onopen = r));
    ws.send(JSON.stringify({ op: 'auth', token, features: ['chess'] }));
    await wait((e) => e.t === 'ready');
    ws.send(JSON.stringify({ op: 'voice.join', channelId: voice }));
    return { wait, send: (op: unknown) => ws.send(JSON.stringify(op)) };
  };
  const wa = await join(a!.token);
  await wa.wait((e) => e.t === 'voice.state');
  const wb = await join(b!.token);
  await wa.wait((e) => e.t === 'voice.state' && e.state.userId === b!.user.id);
  wa.send({ op: 'chess.challenge', to: b!.user.id, minutes: 0 });
  const { game } = await wb.wait((e) => e.t === 'chess.state');
  wb.send({ op: 'chess.answer', id: game.id, accept: true });
  const started = (await wa.wait((e) => e.t === 'chess.state' && e.game.phase === 'play')).game;
  const white = started.players[started.white] === a!.user.id ? wa : wb;
  const black = white === wa ? wb : wa;
  for (const [i, uci] of FOOL.entries()) {
    (i % 2 ? black : white).send({ op: 'chess.move', id: game.id, uci });
    await wa.wait((e) => e.t === 'chess.state' && e.game.moves.length === i + 1);
  }
  // Elo: os dois começam em 1200; quem deu mate sobe 20 e quem levou cai 20
  const over = (await wa.wait((e) => e.t === 'chess.state' && e.game.phase === 'over')).game;
  const winnerSeat = over.result.winner as 0 | 1;
  assert.deepEqual(over.elo.before, [1200, 1200]);
  assert.equal(over.elo.after[winnerSeat], 1220);
  assert.equal(over.elo.after[winnerSeat === 0 ? 1 : 0], 1180);
  const update = await wa.wait((e) => e.t === 'user.update' && e.user.id === over.players[winnerSeat]);
  assert.equal(update.user.chessElo, 1220, 'quem está no servidor vê o Elo novo');

  const [mineA, mineB] = [await games(a!.token), await games(b!.token)];
  assert.deepEqual(mineA.games, mineB.games);
  const g = mineA.games[0]!;
  assert.deepEqual([g.moves, g.winner, g.reason, g.level], [FOOL, 'b', 'mate', null]);
  assert.deepEqual(new Set([g.white, g.black]), new Set([a!.user.id, b!.user.id]));
  assert.equal(mineA.users.length, 2);

  store.deleteUser(b!.user.id);
  const left = (await games(a!.token)).games[0]!;
  assert.ok([left.white, left.black].includes(null) && [left.white, left.black].includes(a!.user.id));
  await call('DELETE', `/servers/${server.id}`, undefined, a!.token);
  store.deleteUser(a!.user.id);
  assert.equal((store.db.prepare('SELECT count(*) AS n FROM chess_games WHERE level IS NULL').get() as { n: number }).n, 0);
  // conta apagada no meio da partida não derruba o servidor
  store.addChessGame({ ...g, id: 'fantasma' });
});
