// Elo do xadrez: começa em 1200, sobe ao ganhar e cai ao perder. Ganhar de
// quem tem mais pontos vale mais; perder para quem tem menos custa mais.
import type { BotLevel } from './chessBot.ts';

export const ELO_START = 1200;
/** O robô tem Elo fixo: ganhar do difícil vale mais que do fácil. */
export const BOT_ELO: Record<BotLevel, number> = { easy: 800, medium: 1200, hard: 1600 };
/** Nas primeiras partidas o Elo anda mais rápido, até achar o lugar da pessoa. */
const NEW_GAMES = 30;
const FLOOR = 100;

/** A chance de `a` ganhar de `b` (de 0 a 1). */
export const expected = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400));

/**
 * O Elo novo de quem tinha `mine`, depois de jogar contra quem tinha `theirs`.
 * `score`: 1 ganhou, 0,5 empatou, 0 perdeu. `games`: quantas já tinha jogado valendo Elo.
 */
export function nextElo(mine: number, theirs: number, score: 0 | 0.5 | 1, games: number): number {
  const k = games < NEW_GAMES ? 40 : 20;
  return Math.max(FLOOR, Math.round(mine + k * (score - expected(mine, theirs))));
}
