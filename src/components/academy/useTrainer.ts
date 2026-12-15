// O "professor" dos passos da Academia: recebe uma posição e uma tarefa
// (pegar estrelas, achar o mate, seguir a linha da abertura, ganhar do
// Stockfish…) e diz se a pessoa acertou. Lance errado não entra no
// tabuleiro: ele balança e aparece o porquê.
import { useEffect, useRef, useState } from 'react';
import { freeAfter, isMate, isStalemate, givesCheck, type Task } from '../../../shared/academy.ts';
import { think } from '../../../shared/chessBot.ts';
import { fromSan, fromUci, legalMoves, makeMove, outcome, squareIndex, toFen, toUci, type Color, type Move, type Position } from '../../../shared/chess.ts';
import { analyse, bestMove, type EngineLine } from '../../lib/engine.ts';
import { play } from '../../lib/sounds.ts';
import type { Arrow } from '../voice/ChessBoard.tsx';

const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
/** Um lance escrito em UCI ("e2e4") ou em notação inglesa ("Nf3"). */
export const resolve = (p: Position, s: string) => (UCI.test(s) ? fromUci(p, s) : fromSan(p, s.replace(/[+#]$/, '')));
const same = (a: Move | null, b: Move) => Boolean(a && a.from === b.from && a.to === b.to && (a.promo ?? 'q') === (b.promo ?? 'q'));

export interface Challenge {
  start: Position;
  task: Task;
  /** com que cor a pessoa joga */
  side: Color;
}

export interface Run {
  pos: Position;
  last: { from: number; to: number } | null;
  /** lances feitos (estrelas/captura/contra o motor) ou posição na linha */
  idx: number;
  stars: number[];
  status: 'play' | 'think' | 'done' | 'fail';
  note: string | null;
  wrong: number;
  mistakes: number;
  hint: Arrow[];
}

const fresh = (c: Challenge): Run => ({ pos: c.start, last: null, idx: 0, stars: [], status: c.task.kind === 'read' ? 'done' : 'play', note: null, wrong: 0, mistakes: 0, hint: [] });

const score = (l: EngineLine | undefined, side: Color) => {
  if (!l) return 0;
  const s = l.mate !== null ? (l.mate > 0 ? 100_000 - l.mate : -100_000 - l.mate) : (l.cp ?? 0);
  return side === 'w' ? s : -s;
};

function moveSound(before: Position, m: Move, after: Position) {
  play(isMate(after) ? 'chessMate' : givesCheck(before, m) ? 'chessCheck' : m.captured ? 'chessCapture' : 'chessMove');
}

/** Lances do Stockfish para a tarefa "jogar contra ele" (sem ele, o Chiado no difícil). */
async function reply(pos: Position): Promise<string | null> {
  const best = await bestMove({ fen: toFen(pos), movetime: 450 });
  if (best) return best;
  return think(pos, 'hard');
}

export function useTrainer(ch: Challenge, onDone?: (r: Run) => void) {
  const [run, setRun] = useState<Run>(() => fresh(ch));
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const t = ch.task;

  useEffect(() => setRun(fresh(ch)), [ch]);
  const finish = (r: Run): Run => {
    if (r.status === 'done') setTimeout(() => doneRef.current?.(r), 0);
    return r;
  };

  const wrong = (note: string, hint: Arrow[] = []) => setRun((r) => ({ ...r, note, wrong: r.wrong + 1, mistakes: r.mistakes + 1, hint }));
  const apply = (r: Run, m: Move, extra: Partial<Run> = {}): Run => {
    const pos = makeMove(r.pos, m);
    moveSound(r.pos, m, pos);
    return { ...r, pos, last: { from: m.from, to: m.to }, note: null, hint: [], ...extra };
  };

  const move = (m: Move) => {
    if (run.status !== 'play') return;
    const p = run.pos;
    switch (t.kind) {
      case 'stars':
      case 'clear': {
        const pos = freeAfter(p, m);
        play(m.captured ? 'chessCapture' : 'chessMove');
        const used = run.idx + 1;
        const targets = t.kind === 'stars' ? t.stars.map(squareIndex) : [];
        const stars = targets.includes(m.to) && !run.stars.includes(m.to) ? [...run.stars, m.to] : run.stars;
        const foe = p.turn === 'w' ? /[pnbrqk]/ : /[PNBRQK]/;
        const done = t.kind === 'stars' ? targets.every((s) => stars.includes(s)) : !pos.board.some((x) => x && foe.test(x));
        const out = used >= t.max && !done;
        setRun(finish({ ...run, pos, last: { from: m.from, to: m.to }, idx: used, stars, status: done ? 'done' : out ? 'fail' : 'play', note: out ? 'Acabaram os lances. Vamos de novo.' : null }));
        if (out) setTimeout(() => setRun(fresh(ch)), 1400);
        return;
      }
      case 'move': {
        if (t.accept.some((s) => same(resolve(p, s), m))) setRun(finish(apply(run, m, { status: 'done' })));
        else wrong(t.tryAgain ?? 'Não é esse. Tente de novo.');
        return;
      }
      case 'mate': {
        const after = makeMove(p, m);
        if (isMate(after)) setRun(finish(apply(run, m, { status: 'done' })));
        else if (isStalemate(after)) wrong('Afogou! Sem lance e sem xeque é empate. Procure o mate.');
        else wrong(givesCheck(p, m) ? 'É xeque, mas o rei ainda escapa.' : 'Isso não é mate.');
        return;
      }
      case 'check': {
        if (givesCheck(p, m)) setRun(finish(apply(run, m, { status: 'done' })));
        else wrong('Esse lance não ataca o rei.');
        return;
      }
      case 'any':
        setRun(finish(apply(run, m, { status: 'done' })));
        return;
      case 'line': {
        const want = resolve(p, t.moves[run.idx]!);
        const last = run.idx === t.moves.length - 1;
        const mates = last && t.moves[run.idx]!.endsWith('#') && isMate(makeMove(p, m));
        if (same(want, m) || mates) {
          const idx = run.idx + 1;
          setRun(finish(apply(run, m, { idx, status: idx >= t.moves.length ? 'done' : 'play' })));
        } else {
          const tries = run.wrong + 1;
          wrong(tries >= 2 && want ? 'Não é esse. A seta mostra o caminho.' : 'Não é esse lance. Tente de novo.', tries >= 2 && want ? [{ from: want.from, to: want.to, tone: 'hint' }] : []);
        }
        return;
      }
      case 'play': {
        const after = makeMove(p, m);
        const used = run.idx + 1;
        const end = outcome(after);
        if ((t.goal === 'mate' && end === 'mate') || (t.goal === 'promote' && m.promo)) {
          setRun(finish(apply(run, m, { idx: used, status: 'done' })));
        } else if (end) {
          setRun(apply(run, m, { idx: used, status: 'fail', note: end === 'stalemate' ? 'Afogou: empate. Vamos de novo.' : 'Empatou. Vamos de novo.' }));
        } else if (used >= t.max) {
          setRun(apply(run, m, { idx: used, status: 'fail', note: 'Acabaram os lances. Vamos de novo.' }));
        } else setRun(apply(run, m, { idx: used, status: 'think' }));
        return;
      }
      case 'best': {
        const before = run;
        setRun({ ...run, status: 'think', note: 'O Stockfish está conferindo…', hint: [] });
        const fen = toFen(p);
        analyse({ fen, depth: 14, lines: 4 }, undefined, (_, lines) => {
          const top = score(lines[0], ch.side);
          const mine = lines.find((l) => l.pv[0] === toUci(m));
          const judge = (got: number) => {
            const best = lines[0]?.pv[0];
            const bm = best ? fromUci(p, best) : null;
            if (top - got <= 50 || !bm) setRun(finish(apply(before, m, { status: 'done' })));
            else setRun({ ...before, note: `O Stockfish acha que tem coisa melhor (perde ${((top - got) / 100).toFixed(1).replace('.', ',')} peão). Tente outro.`, wrong: before.wrong + 1, mistakes: before.mistakes + 1, hint: before.wrong >= 1 ? [{ from: bm.from, to: bm.to, tone: 'hint' }] : [] });
          };
          if (mine) return judge(score(mine, ch.side));
          analyse({ fen: toFen(makeMove(p, m)), depth: 12 }, undefined, (_, after) => judge(score(after[0], ch.side)));
        });
        return;
      }
    }
  };

  // linha: os lances do outro lado entram sozinhos
  useEffect(() => {
    if (t.kind !== 'line' || run.status !== 'play' || run.pos.turn === ch.side || run.idx >= t.moves.length) return;
    const timer = setTimeout(() => {
      setRun((r) => {
        const m = resolve(r.pos, t.moves[r.idx]!);
        if (!m || r.pos.turn === ch.side) return r;
        const idx = r.idx + 1;
        return finish(apply(r, m, { idx, status: idx >= t.moves.length ? 'done' : 'play', note: r.note }));
      });
    }, 520);
    return () => clearTimeout(timer);
  }, [run, t, ch.side]);

  // contra o Stockfish: a vez dele
  useEffect(() => {
    if (t.kind !== 'play' || run.status !== 'think') return;
    let off = false;
    reply(run.pos).then((uci) => {
      if (off) return;
      const m = uci ? fromUci(run.pos, uci) : null;
      if (!m) return setRun((r) => ({ ...r, status: 'fail', note: 'O Stockfish não respondeu. Vamos de novo.' }));
      const after = makeMove(run.pos, m);
      const end = outcome(after);
      // o motor joga com uma cor; o peão que tem que chegar é o da outra
      const mine = run.pos.turn === 'w' ? 'p' : 'P';
      const lostPawn = t.goal === 'promote' && !after.board.includes(mine);
      setRun((r) =>
        apply(r, m, {
          status: end || lostPawn ? 'fail' : 'play',
          note: lostPawn ? 'O peão caiu. Vamos de novo.' : end ? 'Empatou. Vamos de novo.' : null,
        }),
      );
    });
    return () => {
      off = true;
    };
  }, [run.status, run.pos, t]);

  const reset = () => setRun(fresh(ch));
  /** Dica: a seta do lance esperado (linha) ou do motor. */
  const hint = () => {
    if (t.kind === 'line') {
      const want = resolve(run.pos, t.moves[run.idx] ?? '');
      if (want) setRun((r) => ({ ...r, hint: [{ from: want.from, to: want.to, tone: 'hint' }], mistakes: r.mistakes + 1 }));
      return;
    }
    if (t.kind === 'move') {
      const want = resolve(run.pos, t.accept[0]!);
      if (want) setRun((r) => ({ ...r, hint: [{ from: want.from, to: want.to, tone: 'hint' }] }));
      return;
    }
    if (t.kind === 'mate') {
      const m = legalMoves(run.pos).find((x) => isMate(makeMove(run.pos, x)));
      if (m) setRun((r) => ({ ...r, hint: [{ from: m.from, to: m.to, tone: 'hint' }] }));
      return;
    }
    analyse({ fen: toFen(run.pos), depth: 14 }, undefined, (best) => {
      const m = best ? fromUci(run.pos, best) : null;
      if (m) setRun((r) => ({ ...r, hint: [{ from: m.from, to: m.to, tone: 'hint' }] }));
    });
  };
  /** Mostra a solução da linha, lance por lance. */
  const solve = () => {
    if (t.kind !== 'line') return hint();
    setRun((r) => ({ ...r, mistakes: r.mistakes + 1 }));
    const step = () =>
      setRun((r) => {
        if (r.idx >= t.moves.length) return r;
        const m = resolve(r.pos, t.moves[r.idx]!);
        if (!m) return r;
        const idx = r.idx + 1;
        if (idx < t.moves.length) setTimeout(step, 650);
        return apply(r, m, { idx, status: idx >= t.moves.length ? 'fail' : 'think', note: idx >= t.moves.length ? 'Essa era a solução.' : null });
      });
    step();
  };

  return { run, move, reset, hint, solve };
}
