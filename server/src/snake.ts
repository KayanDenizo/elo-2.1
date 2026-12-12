// ============================================================================
// Cobrinha na sala de voz — a arena.
//
//   abrir ──▶ esperando ──começar──▶ contagem ──▶ andando ──▶ placar
//                                        ▲                      │
//                                        └────── de novo ───────┘
//
// Uma arena por sala. Quem está na sala entra enquanto ela espera (ou no
// placar), e assiste quando está andando. Joga de 1 a 6 pessoas. As regras
// moram em shared/snake.ts; aqui ficam o relógio e quem está dentro.
// ============================================================================
import { feed, opposite, placeSnakes, SNAKE, step, stepMs, type SnakeDir, type SnakeGame, type SnakeTick } from '../../shared/snake.ts';
import type { ID } from '../../shared/protocol.ts';
import { newId } from './ids.ts';

export interface SnakeTimes {
  count: number;
  idle: number;
  max: number;
  /** ms por passo (os testes andam rápido) */
  step: (n: number) => number;
}

interface Arena extends SnakeGame {
  timer: ReturnType<typeof setTimeout> | null;
  startedAt: number;
  /** curvas que ainda vão acontecer: duas teclas rápidas viram dois passos */
  turns: Map<ID, SnakeDir[]>;
  /** saiu no meio da partida: some da lista na próxima */
  gone: Set<ID>;
}

export class Snake {
  private arenas = new Map<ID, Arena>(); // por sala
  private times: SnakeTimes;
  private emit: (game: SnakeGame) => void;
  private tick: (game: SnakeGame, t: SnakeTick) => void;
  private onEnd: (game: SnakeGame) => void;

  constructor(emit: (game: SnakeGame) => void, tick: (game: SnakeGame, t: SnakeTick) => void, onEnd: (game: SnakeGame) => void, times: Partial<SnakeTimes> = {}) {
    this.emit = emit;
    this.tick = tick;
    this.onEnd = onEnd;
    this.times = { count: SNAKE.count, idle: SNAKE.idle, max: SNAKE.max, step: stepMs, ...times };
  }

  in(channelId: ID): SnakeGame | null {
    const a = this.arenas.get(channelId);
    return a ? publicView(a) : null;
  }

  /** Está numa arena com a partida valendo? */
  busy(userId: ID) {
    const a = this.of(userId);
    return a?.phase === 'count' || a?.phase === 'play';
  }

  /** Abre a arena da sala, ou entra na que já está aberta. */
  enter(serverId: ID, channelId: ID, userId: ID): 'full' | 'playing' | null {
    let a = this.arenas.get(channelId);
    if (!a) {
      a = { id: newId(), serverId, channelId, phase: 'wait', players: [], food: [], n: 0, until: 0, winner: null, timer: null, startedAt: 0, turns: new Map(), gone: new Set() };
      this.arenas.set(channelId, a);
    }
    if (a.players.some((p) => p.userId === userId) && !a.gone.has(userId)) return null;
    if (a.phase === 'count' || a.phase === 'play') return 'playing';
    if (a.players.filter((p) => !a.gone.has(p.userId)).length >= SNAKE.players) return 'full';
    if (a.phase === 'over') this.drop(a); // quem já saiu dá lugar
    a.players = a.players.filter((p) => p.userId !== userId);
    a.players.push({ userId, body: [], dir: 1, alive: false, size: 0 });
    if (a.phase === 'wait') this.seat(a);
    this.rest(a, a.phase);
    return null;
  }

  /** Qualquer pessoa de dentro começa (ou pede outra rodada). */
  start(channelId: ID, userId: ID) {
    const a = this.arenas.get(channelId);
    if (!a || (a.phase !== 'wait' && a.phase !== 'over') || !a.players.some((p) => p.userId === userId) || a.gone.has(userId)) return;
    this.drop(a);
    this.seat(a);
    a.n = 0;
    a.winner = null;
    a.turns.clear();
    feed(a, Math.random);
    a.phase = 'count';
    a.until = Date.now() + this.times.count;
    this.wake(a, this.times.count, () => {
      a.phase = 'play';
      a.startedAt = Date.now();
      a.until = a.startedAt + this.times.max;
      this.emit(publicView(a));
      this.walk(a);
    });
    this.emit(publicView(a));
  }

  turn(channelId: ID, userId: ID, dir: unknown) {
    const a = this.arenas.get(channelId);
    if (!a || (a.phase !== 'play' && a.phase !== 'count') || (dir !== 0 && dir !== 1 && dir !== 2 && dir !== 3)) return;
    const p = a.players.find((x) => x.userId === userId);
    if (!p?.alive) return;
    const queue = a.turns.get(userId) ?? [];
    const last = queue.at(-1) ?? p.dir;
    if (queue.length >= 2 || last === dir || opposite(last, dir)) return; // não dá para voltar por cima de si
    a.turns.set(userId, [...queue, dir]);
  }

  /** Fechou a arena ou saiu da sala. */
  leave(userId: ID) {
    const a = this.of(userId);
    if (!a) return;
    const p = a.players.find((x) => x.userId === userId)!;
    if (a.phase === 'play' || a.phase === 'count') {
      a.gone.add(userId);
      if (a.players.every((x) => a.gone.has(x.userId))) return this.close(a);
      if (a.phase === 'count') {
        // ainda dá tempo: arruma os lugares sem essa pessoa
        this.drop(a);
        this.seat(a);
        feed(a, Math.random);
      } else {
        p.alive = false;
        p.body = [];
      }
      return this.emit(publicView(a));
    }
    a.players = a.players.filter((x) => x.userId !== userId);
    if (!a.players.some((x) => !a.gone.has(x.userId))) return this.close(a);
    if (a.phase === 'wait') this.seat(a);
    this.rest(a, a.phase);
  }

  // ------------------------------------------------------------ interno ---
  private of(userId: ID) {
    for (const a of this.arenas.values()) if (!a.gone.has(userId) && a.players.some((p) => p.userId === userId)) return a;
    return null;
  }

  private seat(a: Arena) {
    a.players = placeSnakes(a.players.map((p) => p.userId));
    a.food = [];
  }

  private drop(a: Arena) {
    a.players = a.players.filter((p) => !a.gone.has(p.userId));
    a.gone.clear();
  }

  /** Esperando gente ou mostrando o placar: fecha se ninguém mexer. */
  private rest(a: Arena, phase: 'wait' | 'over') {
    a.phase = phase;
    a.until = Date.now() + this.times.idle;
    this.wake(a, this.times.idle, () => this.close(a));
    this.emit(publicView(a));
  }

  private walk(a: Arena) {
    this.wake(a, this.times.step(a.n), () => {
      for (const p of a.players) {
        const next = a.turns.get(p.userId)?.shift();
        if (next !== undefined) p.dir = next;
      }
      const t = step(a, Math.random);
      const alive = a.players.filter((p) => p.alive);
      const solo = a.players.length === 1;
      const late = Date.now() - a.startedAt >= this.times.max;
      if (alive.length > (solo ? 0 : 1) && !late) {
        this.tick(a, t);
        return this.walk(a);
      }
      // um de pé ganha; se caíram juntos (ou o tempo acabou), vale o maior
      const pool = alive.length ? alive : a.players;
      const top = Math.max(...pool.map((p) => p.size));
      const best = pool.filter((p) => p.size === top);
      a.winner = solo ? null : alive.length === 1 ? alive[0]!.userId : best.length === 1 ? best[0]!.userId : null;
      this.rest(a, 'over');
    });
  }

  private wake(a: Arena, ms: number, fn: () => void) {
    if (a.timer) clearTimeout(a.timer);
    a.timer = setTimeout(() => {
      a.timer = null;
      if (this.arenas.get(a.channelId) === a) fn();
    }, ms);
    a.timer.unref?.();
  }

  private close(a: Arena) {
    if (a.timer) clearTimeout(a.timer);
    this.arenas.delete(a.channelId);
    this.onEnd(publicView(a));
  }
}

const publicView = ({ timer: _t, startedAt: _s, turns: _q, gone: _g, ...game }: Arena): SnakeGame => ({
  ...game,
  players: game.players.map((p) => ({ ...p, body: [...p.body] })),
  food: [...game.food],
});
