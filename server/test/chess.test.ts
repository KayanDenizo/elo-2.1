// Regras do xadrez (shared/chess.ts) conferidas com "perft": quantas posições
// existem depois de N lances a partir de posições clássicas. Os números são os
// de referência do mundo do xadrez por computador; qualquer erro em roque, en
// passant, promoção ou xeque muda a contagem.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ChessEnd, ChessGame } from '../../shared/protocol.ts';
import { Chess } from '../src/chess.ts';
import { fromUci, insufficient, legalMoves, makeMove, outcome, parseFen, perft, positionKey, san, START_FEN, toFen, type Position } from '../../shared/chess.ts';

const pos = (fen: string) => {
  const p = parseFen(fen);
  assert.ok(p, `FEN inválida: ${fen}`);
  return p!;
};

function play(fen: string, ...ucis: string[]): Position {
  let p = pos(fen);
  for (const u of ucis) {
    const m = fromUci(p, u);
    assert.ok(m, `lance ilegal: ${u} em ${toFen(p)}`);
    p = makeMove(p, m!);
  }
  return p;
}

describe('xadrez: contagem de lances (perft)', () => {
  it('posição inicial', () => {
    const p = pos(START_FEN);
    assert.equal(perft(p, 1), 20);
    assert.equal(perft(p, 2), 400);
    assert.equal(perft(p, 3), 8902);
    assert.equal(perft(p, 4), 197281);
  });
  it('"kiwipete": roques, en passant e promoções misturados', () => {
    const p = pos('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
    assert.equal(perft(p, 1), 48);
    assert.equal(perft(p, 2), 2039);
    assert.equal(perft(p, 3), 97862);
  });
  it('posição 3: en passant que descobre xeque', () => {
    const p = pos('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1');
    assert.equal(perft(p, 1), 14);
    assert.equal(perft(p, 2), 191);
    assert.equal(perft(p, 3), 2812);
    assert.equal(perft(p, 4), 43238);
  });
  it('posição 4: promoção com captura e roque perdido', () => {
    const p = pos('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1');
    assert.equal(perft(p, 1), 6);
    assert.equal(perft(p, 2), 264);
    assert.equal(perft(p, 3), 9467);
  });
  it('posição 5', () => {
    const p = pos('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8');
    assert.equal(perft(p, 1), 44);
    assert.equal(perft(p, 2), 1486);
    assert.equal(perft(p, 3), 62379);
  });
});

describe('xadrez: lances e fim de partida', () => {
  it('FEN vai e volta igual', () => {
    for (const f of [START_FEN, 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', '8/8/8/8/8/8/8/K6k b - - 12 40']) {
      assert.equal(toFen(pos(f)), f);
    }
  });
  it('recusa lance ilegal e lixo', () => {
    const p = pos(START_FEN);
    assert.equal(fromUci(p, 'e2e5'), null);
    assert.equal(fromUci(p, 'e7e5'), null); // é a vez das brancas
    assert.equal(fromUci(p, 'zz'), null);
    assert.equal(fromUci(p, 42 as unknown as string), null);
    assert.ok(fromUci(p, 'g1f3'));
  });
  it('mate do pastor', () => {
    const p = play(START_FEN, 'e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7');
    assert.equal(outcome(p), 'mate');
    assert.equal(legalMoves(p).length, 0);
  });
  it('afogamento', () => {
    assert.equal(outcome(pos('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')), 'stalemate');
  });
  it('material insuficiente', () => {
    assert.ok(insufficient(pos('8/8/8/8/8/8/8/K6k w - - 0 1')));
    assert.ok(insufficient(pos('8/8/8/8/8/8/8/KN5k w - - 0 1')));
    assert.ok(insufficient(pos('8/8/8/8/8/8/8/KB3b1k w - - 0 1'))); // bispos da mesma cor
    assert.ok(!insufficient(pos('8/8/8/8/8/8/8/KB4bk w - - 0 1'))); // cores diferentes
    assert.ok(!insufficient(pos('8/8/8/8/8/8/P7/K6k w - - 0 1')));
  });
  it('regra dos 50 lances e repetição', () => {
    assert.equal(outcome(pos('8/8/8/8/8/8/R7/K6k w - - 100 80')), 'fifty');
    let p = pos(START_FEN);
    const seen = new Map<string, number>([[positionKey(p), 1]]);
    for (const u of ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8']) {
      p = makeMove(p, fromUci(p, u)!);
      seen.set(positionKey(p), (seen.get(positionKey(p)) ?? 0) + 1);
    }
    assert.equal(outcome(p, seen), 'repetition');
  });
  it('notação em português', () => {
    const p = pos(START_FEN);
    assert.equal(san(p, fromUci(p, 'g1f3')!), 'Cf3');
    assert.equal(san(p, fromUci(p, 'e2e4')!), 'e4');
    const q = play(START_FEN, 'e2e4', 'd7d5');
    assert.equal(san(q, fromUci(q, 'e4d5')!), 'exd5');
    const castle = pos('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    assert.equal(san(castle, fromUci(castle, 'e1g1')!), 'O-O');
    assert.equal(san(castle, fromUci(castle, 'e1c1')!), 'O-O-O');
    const promo = pos('8/P6k/8/8/8/8/8/K7 w - - 0 1');
    assert.equal(san(promo, fromUci(promo, 'a7a8q')!), 'a8=D');
    const two = pos('k7/8/8/8/8/8/8/KN3N2 w - - 0 1');
    assert.equal(san(two, fromUci(two, 'b1d2')!), 'Cbd2');
    const mate = play(START_FEN, 'e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6');
    assert.equal(san(mate, fromUci(mate, 'h5f7')!), 'Dxf7#');
  });
});

// ---------------------------------------------------------------- o juiz ---

function judge(times: Record<string, number> = {}) {
  const states: ChessGame[] = [];
  const ends: { game: ChessGame; reason: ChessEnd }[] = [];
  const chess = new Chess(
    (g) => states.push(g),
    (game, reason) => ends.push({ game, reason }),
    { invite: 1000, over: 1000, idle: 1000, cooldown: 1000, ...times },
  );
  const last = () => states[states.length - 1];
  return { chess, states, ends, last };
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Começa uma partida entre "a" (desafiou) e "b"; devolve quem é brancas. */
function started(j: ReturnType<typeof judge>, minutes = 0) {
  assert.equal(j.chess.challenge('s', 'c', 'a', 'b', minutes), null);
  j.chess.answer(j.last().id, 'b', true);
  const g = j.last();
  const white = g.players[g.white];
  const black = g.players[g.white === 0 ? 1 : 0];
  return { id: g.id, white, black };
}

describe('xadrez: o juiz no servidor', () => {
  it('só aceita lance legal e na vez certa', () => {
    const j = judge();
    const { id, white, black } = started(j);
    j.chess.move(id, black, 'e7e5'); // não é a vez das pretas
    j.chess.move(id, white, 'e2e5'); // ilegal
    j.chess.move(id, 'intruso', 'e2e4'); // nem está na partida
    assert.deepEqual(j.last().moves, []);
    j.chess.move(id, white, 'e2e4');
    assert.deepEqual(j.last().moves, ['e2e4']);
    assert.match(j.last().fen, / b KQkq e3 0 1$/);
  });

  it('mate acaba a partida com o vencedor', () => {
    const j = judge();
    const { id, white, black } = started(j);
    const seq = ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'];
    seq.forEach((u, i) => j.chess.move(id, i % 2 ? black : white, u));
    const g = j.last();
    assert.equal(g.phase, 'over');
    assert.deepEqual(g.result, { winner: g.white, reason: 'mate' });
  });

  it('desistir, empate combinado e recusar empate', () => {
    const j = judge();
    let { id, white, black } = started(j);
    j.chess.resign(id, white);
    assert.equal(j.last().result?.reason, 'resign');
    assert.equal(j.last().players[j.last().result!.winner!], black);

    // revanche: cores trocam
    const before = j.last().white;
    j.chess.again(id, 'a');
    j.chess.again(id, 'b');
    assert.equal(j.last().phase, 'play');
    assert.notEqual(j.last().white, before);
    ({ white, black } = { white: j.last().players[j.last().white], black: j.last().players[j.last().white === 0 ? 1 : 0] });

    j.chess.draw(id, white, true);
    assert.equal(j.last().drawOffer, j.last().white);
    j.chess.draw(id, black, false); // recusou
    assert.equal(j.last().drawOffer, null);
    j.chess.draw(id, black, true);
    j.chess.draw(id, white, true); // aceitou
    assert.deepEqual(j.last().result, { winner: null, reason: 'agreement' });
  });

  it('o tempo acaba e o outro ganha', async () => {
    const j = judge({});
    const chess = new Chess(
      (g) => j.states.push(g),
      (game, reason) => j.ends.push({ game, reason }),
      { invite: 1000, over: 1000, idle: 1000, cooldown: 1000, minute: 40 },
    );
    j.chess = chess;
    const { id, white } = started(j, 3); // 3 "minutos" de 40 ms = 120 ms
    j.chess.move(id, white, 'e2e4');
    await wait(200);
    const g = j.last();
    assert.equal(g.result?.reason, 'time');
    assert.equal(g.players[g.result!.winner!], white);
  });

  it('quem sai da sala no meio perde', () => {
    const j = judge();
    const { white, black } = started(j);
    j.chess.leave(black);
    const g = j.last();
    assert.equal(g.result?.reason, 'left');
    assert.equal(g.players[g.result!.winner!], white);
    assert.equal(j.chess.busy(white), false);
  });

  it('convite recusado e ocupado', () => {
    const j = judge();
    assert.equal(j.chess.challenge('s', 'c', 'a', 'b', 5), null);
    assert.equal(j.chess.challenge('s', 'c', 'x', 'b', 5), 'busy');
    assert.equal(j.chess.busy('a'), true);
    j.chess.answer(j.last().id, 'b', false);
    assert.equal(j.ends.at(-1)?.reason, 'declined');
    assert.equal(j.chess.challenge('s', 'c', 'a', 'b', 5), 'cooldown');
  });
});
