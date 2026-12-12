// Cobrinha da sala: as regras. O servidor anda o jogo, e o app repete os mesmos
// passos com o resumo que chega a cada batida (para onde foi cada cabeça e onde
// está a comida), então os dois lados usam este arquivo.
//
// Uma casa do visor é um número só: linha × largura + coluna.
import type { ID } from './protocol.ts';

export const SNAKE = {
  w: 28,
  h: 18,
  players: 6,
  start: 3,
  /** ms por passo no começo e no mais rápido */
  tick: 140,
  fastest: 80,
  /** contagem antes de sair andando */
  count: 3000,
  /** arena parada (esperando ou no placar) fecha sozinha */
  idle: 120_000,
  /** partida que não acaba nunca: fecha e vale quem está maior */
  max: 5 * 60_000,
  foodMax: 40,
} as const;

/** cima, direita, baixo, esquerda */
export type SnakeDir = 0 | 1 | 2 | 3;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
export const opposite = (a: SnakeDir, b: SnakeDir) => (a + 2) % 4 === b;

export interface SnakePlayer {
  userId: ID;
  /** da cabeça para o rabo; vazio = já virou comida */
  body: number[];
  dir: SnakeDir;
  alive: boolean;
  /** o maior tamanho a que chegou */
  size: number;
}

export interface SnakeGame {
  id: ID;
  serverId: ID;
  channelId: ID;
  phase: 'wait' | 'count' | 'play' | 'over';
  players: SnakePlayer[];
  food: number[];
  /** passos dados */
  n: number;
  /** quando a fase acaba, no relógio do servidor */
  until: number;
  /** quem sobrou (com duas pessoas ou mais); null = empate ou jogo solo */
  winner: ID | null;
}

/** O que muda num passo. `heads[i]` null = essa cobra caiu agora ou já tinha caído. */
export interface SnakeTick {
  n: number;
  heads: (number | null)[];
  /** índices de quem comeu (o rabo não anda) */
  grew: number[];
  /** a comida toda, quando mudou */
  food?: number[];
}

/** Uma casa adiante, ou null se bateu na parede. */
export function ahead(cell: number, dir: SnakeDir): number | null {
  const x = (cell % SNAKE.w) + DX[dir]!;
  const y = Math.floor(cell / SNAKE.w) + DY[dir]!;
  return x < 0 || y < 0 || x >= SNAKE.w || y >= SNAKE.h ? null : y * SNAKE.w + x;
}

/** Todo mundo no seu lugar: metade sai da esquerda, metade da direita. */
export function placeSnakes(ids: ID[]): SnakePlayer[] {
  const left = Math.ceil(ids.length / 2);
  return ids.map((userId, i) => {
    const onLeft = i % 2 === 0;
    const rows = onLeft ? left : ids.length - left;
    const y = Math.round(((Math.floor(i / 2) + 1) * SNAKE.h) / (rows + 1)) - 1;
    const dir: SnakeDir = onLeft ? 1 : 3;
    const body = Array.from({ length: SNAKE.start }, (_, k) => y * SNAKE.w + (onLeft ? 4 - k : SNAKE.w - 5 + k));
    return { userId, body, dir, alive: true, size: SNAKE.start };
  });
}

/** Quanto dura o próximo passo: começa calmo e aperta aos poucos. */
export const stepMs = (n: number) => Math.max(SNAKE.fastest, SNAKE.tick - Math.floor(n / 40) * 4);

const free = (game: Pick<SnakeGame, 'players' | 'food'>) => {
  const used = new Set([...game.food, ...game.players.flatMap((p) => p.body)]);
  const cells: number[] = [];
  for (let c = 0; c < SNAKE.w * SNAKE.h; c++) if (!used.has(c)) cells.push(c);
  return cells;
};

/** Põe comida até ter uma por cobra viva, mais uma. */
export function feed(game: Pick<SnakeGame, 'players' | 'food'>, random: () => number) {
  const want = 1 + game.players.filter((p) => p.alive).length;
  while (game.food.length < want) {
    const cells = free(game);
    if (!cells.length) return;
    game.food.push(cells[Math.floor(random() * cells.length)]!);
  }
}

/**
 * Anda um passo e devolve o resumo. As cabeças andam todas ao mesmo tempo:
 * duas na mesma casa caem as duas, e quem bate num corpo (o próprio também) cai.
 */
export function step(game: SnakeGame, random: () => number): SnakeTick {
  game.n++;
  const heads = game.players.map((p) => (p.alive ? ahead(p.body[0]!, p.dir) : null));
  const eats = heads.map((h) => h !== null && game.food.includes(h));
  // o corpo depois do passo, sem as cabeças novas: o rabo de quem não comeu já saiu da casa
  const walls = new Set(game.players.flatMap((p, i) => (p.alive ? (eats[i] ? p.body : p.body.slice(0, -1)) : [])));
  const dead = heads.map((h, i) => game.players[i]!.alive && (h === null || walls.has(h) || heads.some((o, j) => j !== i && o === h)));

  const grew: number[] = [];
  let changed = false;
  game.players.forEach((p, i) => {
    if (!p.alive || dead[i]) return;
    p.body.unshift(heads[i]!);
    if (!eats[i]) return void p.body.pop();
    grew.push(i);
    p.size = Math.max(p.size, p.body.length);
    game.food = game.food.filter((f) => f !== heads[i]);
    changed = true;
  });
  // quem caiu vira comida (uma casa sim, outra não)
  game.players.forEach((p, i) => {
    if (!dead[i]) return;
    const left = p.body.filter((_, k) => k % 2 === 0);
    p.alive = false;
    p.body = [];
    const busy = new Set([...game.food, ...game.players.flatMap((o) => o.body)]);
    for (const c of left) if (!busy.has(c) && game.food.length < SNAKE.foodMax) game.food.push(c);
    changed = true;
  });
  const before = game.food.length;
  feed(game, random);
  return {
    n: game.n,
    heads: game.players.map((p) => (p.alive ? p.body[0]! : null)),
    grew,
    ...(changed || game.food.length !== before ? { food: [...game.food] } : {}),
  };
}

/** O app aplica o resumo e chega no mesmo desenho do servidor, sem recalcular nada. */
export function applyTick(game: SnakeGame, t: SnakeTick): SnakeGame {
  return {
    ...game,
    n: t.n,
    food: t.food ?? game.food,
    players: game.players.map((p, i) => {
      const head = t.heads[i];
      if (!p.alive) return p;
      if (head === null || head === undefined) return { ...p, alive: false, body: [] };
      const body = [head, ...(t.grew.includes(i) ? p.body : p.body.slice(0, -1))];
      return { ...p, body, size: Math.max(p.size, body.length) };
    }),
  };
}
