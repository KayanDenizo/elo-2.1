// A Academia de xadrez: todo o conteúdo tem que valer (posição certa, lance
// que existe, mate que é mate, estrela que dá para pegar).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { freeAfter, freeMoves, isMate, LESSONS, OPENINGS, openingMoves, PUZZLES, sameMove, startOf, type Step } from '../../shared/academy.ts';
import { fromSan, inCheck, legalMoves, makeMove, squareIndex, squareName, toFen, type Position } from '../../shared/chess.ts';

/** Menor número de lances para cumprir um passo livre (estrelas ou capturar tudo), ou -1. */
function shortest(start: Position, done: (p: Position, got: Set<number>) => boolean, collect: (p: Position) => number[], max: number): number {
  type Node = { p: Position; got: Set<number> };
  let layer: Node[] = [{ p: start, got: new Set(collect(start)) }];
  const seen = new Set<string>();
  for (let depth = 0; depth <= max; depth++) {
    const next: Node[] = [];
    for (const n of layer) {
      if (done(n.p, n.got)) return depth;
      for (const m of freeMoves(n.p)) {
        const p = freeAfter(n.p, m);
        const got = new Set(n.got);
        for (const x of collect(p)) got.add(x);
        const key = `${toFen(p)}|${[...got].sort().join(',')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({ p, got });
      }
    }
    layer = next;
  }
  return -1;
}

function checkStep(where: string, step: Step) {
  const p = startOf(step);
  assert.ok(p, `${where}: posição não abre`);
  const t = step.task;
  if (t.kind === 'stars') {
    const stars = t.stars.map(squareIndex);
    const mover = p.turn === 'w' ? /[PNBRQK]/ : /[pnbrqk]/;
    const n = shortest(p, (_, got) => stars.every((s) => got.has(s)), (q) => stars.filter((s) => q.board[s] && mover.test(q.board[s]!)), t.max);
    assert.ok(n > 0 && n <= t.max, `${where}: estrelas em ${n} (máximo ${t.max})`);
  } else if (t.kind === 'clear') {
    const foe = p.turn === 'w' ? /[pnbrqk]/ : /[PNBRQK]/;
    const n = shortest(p, (q) => !q.board.some((x) => x && foe.test(x)), () => [], t.max);
    assert.ok(n > 0 && n <= t.max, `${where}: capturar tudo em ${n} (máximo ${t.max})`);
  } else {
    assert.ok(legalMoves(p).length > 0, `${where}: ninguém pode jogar`);
    assert.ok(p.board.includes('K') && p.board.includes('k'), `${where}: falta rei`);
    assert.ok(!inCheck(p, p.turn === 'w' ? 'b' : 'w'), `${where}: quem não joga está em xeque`);
  }
  if (t.kind === 'move') for (const san of t.accept) assert.ok(fromSan(p, san), `${where}: ${san} não vale`);
  if (t.kind === 'mate') assert.ok(legalMoves(p).some((m) => isMate(makeMove(p, m))), `${where}: não tem mate em 1`);
  if (t.kind === 'check') assert.ok(legalMoves(p).some((m) => inCheck(makeMove(p, m))), `${where}: não tem xeque`);
  if (t.kind === 'line') {
    let q = p;
    for (const san of t.moves) {
      const m = fromSan(q, san);
      assert.ok(m, `${where}: ${san} não vale em ${toFen(q)}`);
      assert.ok(sameMove(q, san, m));
      q = makeMove(q, m);
    }
    if (t.moves.at(-1)!.endsWith('#')) assert.ok(isMate(q), `${where}: devia acabar em mate`);
  }
  for (const a of step.arrows ?? []) assert.match(a, /^[a-h][1-8][a-h][1-8]$/);
  for (const sq of step.marks ?? []) assert.equal(squareName(squareIndex(sq)), sq);
}

describe('Academia de xadrez', () => {
  test('cada passo de cada aula vale', () => {
    const ids = new Set<string>();
    for (const l of LESSONS) {
      assert.ok(!ids.has(l.id), `aula repetida: ${l.id}`);
      ids.add(l.id);
      assert.ok(l.steps.length > 0);
      l.steps.forEach((s, i) => checkStep(`${l.id} #${i + 1}`, s));
    }
  });

  test('as aberturas são lances que valem, e os comentários caem em lances que existem', () => {
    for (const o of OPENINGS) {
      const moves = openingMoves(o);
      assert.equal(moves.length, o.moves.split(/\s+/).length, `${o.id}: lance que não vale`);
      for (const n of Object.keys(o.notes).map(Number)) assert.ok(n >= 1 && n <= moves.length, `${o.id}: comentário no lance ${n}`);
    }
  });

  test('os exercícios: a solução vale e o mate é mate', () => {
    for (const pz of PUZZLES) {
      let p = startOf(pz);
      assert.ok(p, pz.id);
      for (const san of pz.moves) {
        const m = fromSan(p!, san);
        assert.ok(m, `${pz.id}: ${san}`);
        p = makeMove(p!, m);
      }
      if (pz.moves.at(-1)!.endsWith('#')) assert.ok(isMate(p!), `${pz.id}: devia ser mate`);
      assert.equal(pz.moves.length % 2, 1, `${pz.id}: a solução acaba num lance de quem resolve`);
    }
  });
});
