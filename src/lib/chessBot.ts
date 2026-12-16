// Xadrez contra o robô: a partida vive só neste aparelho (dá para fechar e
// voltar depois). Usa o mesmo formato das partidas da sala, para o tabuleiro
// ser o mesmo. Quando acaba, vai para "Minhas partidas" na conta da pessoa.
import { create } from 'zustand';
import { fromUci, inCheck, makeMove, outcome, parseFen, positionKey, START_FEN, toFen, type Color, type Position } from '../../shared/chess.ts';
import type { BotLevel } from '../../shared/chessBot.ts';
import { BOT_ELO, ELO_START } from '../../shared/elo.ts';
import type { ChessGame, ChessRecord, ChessResult, ID, PublicUser } from '../../shared/protocol.ts';
import { api } from './api.ts';
import type { BotAsk } from './chessWorker.ts';
import ChessWorker from './chessWorker.ts?worker&inline';
import { editFx, play } from './sounds.ts';
import { get, useStore } from './store.ts';

export const BOT_ID = 'robo';
export const BOT_NAME = 'Chiado';
export const BOT_LEVEL_LABEL: Record<BotLevel, string> = { easy: 'fácil', medium: 'médio', hard: 'difícil' };
/** o robô joga na hora, mas de um jeito que dá para acompanhar */
const PAUSE = 550;
const LS = 'sintonia.xadrez-robo';

interface Saved {
  level: BotLevel;
  white: 0 | 1;
  moves: string[];
  resigned?: true;
  /** quem jogava: outra conta no mesmo aparelho não herda a partida */
  me: ID;
  /** o Elo da pessoa e o do robô quando começou */
  elo?: [number, number];
  /** voltou lance: a partida não vale Elo */
  undo?: true;
}
interface BotUi {
  game: ChessGame | null;
  level: BotLevel;
  thinking: boolean;
  /** o Elo depois do fim, quando o servidor responde */
  eloAfter: [number, number] | null;
}
export const useBot = create<BotUi>(() => ({ game: null, level: 'medium', thinking: false, eloAfter: null }));

export const isBot = (g: Pick<ChessGame, 'id'>) => g.id === BOT_ID;
const botColor = (g: ChessGame): Color => (g.white === 1 ? 'w' : 'b');

/** Monta a partida a partir dos lances (a pessoa é sempre o lugar 0). */
function build({ level, white, moves, resigned, me, elo }: Saved): { game: ChessGame; pos: Position; seen: Map<string, number> } {
  let pos = parseFen(START_FEN)!;
  const seen = new Map([[positionKey(pos), 1]]);
  for (const uci of moves) {
    pos = makeMove(pos, fromUci(pos, uci)!);
    const key = positionKey(pos);
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const how: ChessResult | null = outcome(pos, seen) ?? (resigned ? 'resign' : null);
  const loser = pos.turn === 'w' ? white : white === 0 ? 1 : 0;
  const winner = how === 'resign' ? 1 : how === 'mate' ? (loser === 0 ? 1 : 0) : null;
  return {
    pos,
    seen,
    game: {
      id: BOT_ID,
      serverId: '',
      channelId: '',
      players: [me, BOT_ID],
      white,
      minutes: 0,
      phase: how ? 'over' : 'play',
      fen: toFen(pos),
      moves,
      clock: null,
      turnSince: 0,
      drawOffer: null,
      result: how ? { winner, reason: how } : null,
      again: [false, false],
      until: 0,
      elo: { before: elo ?? [get().me?.chessElo ?? ELO_START, BOT_ELO[level]], after: how ? useBot.getState().eloAfter : null },
    },
  };
}

const saved = (g: ChessGame): Saved => ({
  level: useBot.getState().level,
  white: g.white,
  moves: g.moves,
  me: g.players[0],
  ...(g.elo ? { elo: g.elo.before } : {}),
  ...(g.result?.reason === 'resign' ? { resigned: true as const } : {}),
  ...(undone ? { undo: true as const } : {}),
});
/** voltou lance nesta partida */
let undone = false;

function show(next: Saved) {
  const before = useBot.getState().game;
  const { game, pos, seen } = build(next);
  useBot.setState({ game, level: next.level, thinking: false });
  localStorage.setItem(LS, JSON.stringify(next));
  if (before && game.moves.length > before.moves.length) {
    const count = (fen: string) => fen.split(' ')[0]!.replace(/[^a-zA-Z]/g, '').length;
    play(game.result?.reason === 'mate' ? 'chessMate' : inCheck(pos) ? 'chessCheck' : count(game.fen) < count(before.fen) ? 'chessCapture' : 'chessMove');
  }
  if (game.phase === 'over') {
    if (before?.phase === 'play') finished(game, next.level);
    return;
  }
  if (pos.turn === botColor(game)) ask({ fen: game.fen, level: next.level, seen: [...seen] });
}

// ------------------------------------------------------------------ robô --
let worker: Worker | null = null;
let n = 0;
let since = 0;
function ask(q: Omit<BotAsk, 'n'>) {
  if (!worker) {
    worker = new ChessWorker();
    worker.onmessage = (e: MessageEvent<{ n: number; uci: string | null }>) => {
      const { n: id, uci } = e.data;
      setTimeout(() => {
        const g = useBot.getState().game;
        if (id !== n || !g || g.phase !== 'play' || !uci) return; // a partida mudou enquanto ele pensava
        show({ ...saved(g), moves: [...g.moves, uci] });
      }, Math.max(0, PAUSE - (performance.now() - since)));
    };
  }
  since = performance.now();
  useBot.setState({ thinking: true });
  worker.postMessage({ ...q, n: ++n } satisfies BotAsk);
}

// ----------------------------------------------------------------- ações --
export function startBot(level: BotLevel, color: Color | 'any') {
  n++;
  const white = color === 'any' ? (Math.random() < 0.5 ? 0 : 1) : color === 'w' ? 0 : 1;
  undone = false;
  useBot.setState({ game: null, eloAfter: null });
  show({ level, white, moves: [], me: get().me!.id, elo: [get().me?.chessElo ?? ELO_START, BOT_ELO[level]] });
}
export function moveBot(g: ChessGame, uci: string) {
  if (g.phase !== 'play') return false;
  show({ ...saved(g), moves: [...g.moves, uci] });
  return true;
}
export const resignBot = (g: ChessGame) => {
  n++;
  show({ ...saved(g), resigned: true });
};
/** Outra, no mesmo nível, com as cores trocadas. */
export const againBot = (g: ChessGame) => startBot(useBot.getState().level, g.white === 0 ? 'b' : 'w');
/** Volta o meu último lance (e a resposta do robô, se ele já jogou). */
export function undoBot(g: ChessGame) {
  const mine = parseFen(g.fen)!.turn !== botColor(g);
  const moves = g.moves.slice(0, mine ? -2 : -1);
  if (moves.length === g.moves.length || g.moves.length < (g.white === 0 ? 1 : 2)) return;
  n++;
  undone = true;
  show({ ...saved(g), moves, resigned: undefined });
}
export function closeBot() {
  n++;
  localStorage.removeItem(LS);
  useBot.setState({ game: null, thinking: false });
}
/** Volta para a partida que ficou no meio, se tem uma. */
export function resumeBot() {
  const me = get().me?.id;
  const cur = useBot.getState().game;
  if (cur && cur.players[0] === me) return;
  useBot.setState({ game: null, thinking: false, eloAfter: null });
  try {
    const old = JSON.parse(localStorage.getItem(LS) ?? 'null') as Saved | null;
    undone = Boolean(old?.undo);
    if (old && old.me === me) show(old);
  } catch {
    localStorage.removeItem(LS); // ficou ilegível: começa do zero
  }
}

/** Acabou: toca e guarda na conta (desistir antes de jogar não conta). */
function finished(g: ChessGame, level: BotLevel) {
  const { winner } = g.result!;
  setTimeout(() => {
    if (performance.now() < editFx.until) return; // o edit do mate já é a trilha
    play(winner === null ? 'rpsDraw' : winner === 0 ? 'rpsChampion' : 'rpsDefeat');
  }, g.result!.reason === 'mate' ? 900 : 0);
  if (g.moves.length < 2) return;
  api<{ elo: { before: number; after: number } | null }>('POST', '/me/chess', { level, color: g.white === 0 ? 'w' : 'b', moves: g.moves, rated: !undone })
    .then(({ elo }) => {
      if (!elo) return;
      const after: [number, number] = [elo.after, BOT_ELO[level]];
      useBot.setState((s) => ({
        eloAfter: after,
        game: s.game && s.game.moves.length === g.moves.length && s.game.elo ? { ...s.game, elo: { ...s.game.elo, after } } : s.game,
      }));
      useStore.setState((s) => ({ me: s.me && { ...s.me, chessElo: elo.after } }));
    })
    .catch(() => {});
}

// ------------------------------------------------------- minhas partidas --
export async function loadChessGames(): Promise<ChessRecord[]> {
  const r = await api<{ games: ChessRecord[]; users: PublicUser[] }>('GET', '/me/chess');
  // quem já saiu dos meus servidores também precisa de nome e foto
  useStore.setState((s) => ({ users: { ...Object.fromEntries(r.users.map((u) => [u.id, u])), ...s.users } }));
  return r.games;
}

/** A partida que acabou de acabar, no formato das guardadas. */
export function recordOf(g: ChessGame): ChessRecord {
  const winner = g.result?.winner ?? null;
  const id = (i: 0 | 1) => (g.players[i] === BOT_ID ? null : g.players[i]);
  return {
    id: g.id,
    endedAt: Date.now(),
    minutes: g.minutes,
    white: id(g.white),
    black: id(g.white === 0 ? 1 : 0),
    level: isBot(g) ? useBot.getState().level : null,
    winner: winner === null ? null : winner === g.white ? 'w' : 'b',
    reason: g.result?.reason ?? 'resign',
    moves: g.moves,
  };
}
