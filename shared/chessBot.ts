// O robô do xadrez: escolhe um lance, no nível que a pessoa pediu. Só conta:
// roda num worker do app (src/lib/chessWorker.ts) para a tela não travar.
import { inCheck, legalMoves, makeMove, positionKey, pseudoMoves, toUci, type Move, type Position } from './chess.ts';

export const BOT_LEVELS = ['easy', 'medium', 'hard'] as const;
export type BotLevel = (typeof BOT_LEVELS)[number];

/**
 * depth: quantos lances à frente · calm: continua as trocas até a poeira baixar
 * · noise: o quanto erra a conta (em centésimos de peão) · ms: tempo máximo
 */
const STYLE: Record<BotLevel, { depth: number; calm: boolean; noise: number; ms: number }> = {
  easy: { depth: 1, calm: false, noise: 130, ms: 300 },
  medium: { depth: 2, calm: true, noise: 35, ms: 800 },
  hard: { depth: 6, calm: true, noise: 6, ms: 1600 },
};

const VALUE: Record<string, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20_000 };
const MATE = 15_000;

// Onde cada peça gosta de ficar, do ponto de vista das brancas (a1 embaixo).
// prettier-ignore
const PLACE: Record<string, number[]> = {
  p: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  n: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  b: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  r: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  k: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
};
// no fim da partida o rei sai do canto
// prettier-ignore
const KING_END = [-50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30, -30,-10,20,30,30,20,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30, -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50];

/** Quanto a posição vale para quem vai jogar. */
function weigh(p: Position): number {
  let score = 0;
  let heavy = 0;
  let wk = -1;
  let bk = -1;
  for (let i = 0; i < 64; i++) {
    const x = p.board[i];
    if (!x) continue;
    const kind = x.toLowerCase();
    const white = x !== kind;
    if (kind === 'k') {
      if (white) wk = i;
      else bk = i;
      continue;
    }
    if (kind !== 'p') heavy += VALUE[kind]!;
    const v = VALUE[kind]! + PLACE[kind]![white ? i : i ^ 56]!;
    score += white ? v : -v;
  }
  const king = heavy < 2600 ? KING_END : PLACE.k!;
  if (wk >= 0) score += king[wk]!;
  if (bk >= 0) score -= king[bk ^ 56]!;
  return p.turn === 'w' ? score : -score;
}

const gain = (m: Move) => (m.captured ? 10 * VALUE[m.captured.toLowerCase()]! - VALUE[m.piece.toLowerCase()]! / 10 : 0) + (m.promo ? VALUE[m.promo]! : 0);
const sorted = (moves: Move[]) => moves.sort((a, b) => gain(b) - gain(a));

class OutOfTime extends Error {}

/** O lance escolhido, em UCI; null se não há o que jogar. */
export function think(pos: Position, level: BotLevel, opts: { seen?: Map<string, number>; random?: () => number; now?: () => number } = {}): string | null {
  const { seen, random = Math.random, now = Date.now } = opts;
  const style = STYLE[level];
  const until = now() + style.ms;
  let nodes = 0;
  let hurry = false;

  /** só trocas, até ninguém mais ter o que capturar */
  const calm = (p: Position, alpha: number, beta: number, left: number): number => {
    const still = weigh(p);
    if (still >= beta || left === 0) return still;
    let best = Math.max(alpha, still);
    for (const m of sorted(pseudoMoves(p).filter((x) => x.captured || x.promo === 'q'))) {
      if (m.captured?.toLowerCase() === 'k') return MATE * 2;
      const v = -calm(makeMove(p, m), -beta, -best, left - 1);
      if (v >= beta) return v;
      if (v > best) best = v;
    }
    return best;
  };

  const search = (p: Position, depth: number, alpha: number, beta: number, ply: number): number => {
    if (hurry && (++nodes & 255) === 0 && now() > until) throw new OutOfTime();
    if (depth === 0) return style.calm ? calm(p, alpha, beta, 6) : weigh(p);
    let best = -Infinity;
    for (const m of sorted(pseudoMoves(p))) {
      // deu para capturar o rei: o lance anterior não valia
      if (m.captured?.toLowerCase() === 'k') return MATE * 2;
      const v = -search(makeMove(p, m), depth - 1, -beta, -Math.max(alpha, best), ply + 1);
      if (v > best) best = v;
      if (best >= beta) return best;
    }
    // todo lance deixa o rei cair: mate (quanto antes, pior) ou afogamento
    if (best <= -MATE * 2) return inCheck(p) ? -MATE + ply : 0;
    return best;
  };

  const root = legalMoves(pos).map((m) => {
    const next = makeMove(pos, m);
    return { m, next, score: -gain(m), error: (random() - 0.5) * 2 * style.noise, again: (seen?.get(positionKey(next)) ?? 0) >= 2 };
  });
  if (!root.length) return null;
  for (let depth = 1; depth <= style.depth; depth++) {
    hurry = depth > 1; // a primeira olhada sempre termina
    const scores: number[] = [];
    try {
      for (const r of root) scores.push(r.again ? 0 : -search(r.next, depth - 1, -Infinity, Infinity, 1));
    } catch (e) {
      if (e instanceof OutOfTime) break; // fica com a conta da profundidade anterior
      throw e;
    }
    root.forEach((r, i) => (r.score = scores[i]!));
    root.sort((a, b) => b.score - a.score);
    if (root[0]!.score > MATE - 100) break; // já achou o mate
  }
  // mate na mão não se perde por distração, nem no nível médio
  if (level !== 'easy' && root[0]!.score > MATE - 100) return toUci(root[0]!.m);
  root.sort((a, b) => b.score + b.error - (a.score + a.error));
  return toUci(root[0]!.m);
}
