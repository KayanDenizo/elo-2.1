// Cobrinha, do lado do app: guarda a arena da sala, aplica o resumo de cada
// passo, manda as curvas e cuida dos sons. O servidor é quem anda o jogo.
import { create } from 'zustand';
import type { ID } from '../../shared/protocol.ts';
import { applyTick, opposite, SNAKE, type SnakeDir, type SnakeGame } from '../../shared/snake.ts';
import { send } from './socket.ts';
import { play } from './sounds.ts';
import { get, onServerEvent, roomName, toast } from './store.ts';

interface SnakeUi {
  game: SnakeGame | null;
  /** fechei a arena no meu palco (sem sair dela, se eu não estava jogando) */
  hidden: ID | null;
  /** meu maior tamanho neste aparelho */
  best: number;
  /** acabei de bater meu recorde */
  record: boolean;
}
const LS_BEST = 'sintonia.cobrinha';
export const useSnake = create<SnakeUi>(() => ({ game: null, hidden: null, best: Number(localStorage.getItem(LS_BEST)) || 0, record: false }));

const meIn = (g: SnakeGame | null) => g?.players.find((p) => p.userId === get().me?.id) ?? null;
/** Estou dentro da arena? (`busy`: com a partida valendo) */
export const inSnake = (g: SnakeGame | null, busy = false) => Boolean(meIn(g)) && (!busy || g!.phase === 'count' || g!.phase === 'play');

const tell = (op: Parameters<typeof send>[0]) => {
  if (!send(op)) toast('Sem conexão com o servidor agora.', 'error');
};
export function enterSnake() {
  useSnake.setState({ hidden: null });
  tell({ op: 'snake.enter' });
}
export const startSnakeRound = () => tell({ op: 'snake.start' });
export function leaveSnake() {
  const g = useSnake.getState().game;
  if (!g) return;
  useSnake.setState({ hidden: g.id });
  if (meIn(g)) tell({ op: 'snake.quit' });
}

/** A última curva pedida, para não mandar a mesma tecla de novo enquanto ela está apertada. */
let asked: SnakeDir | null = null;
export function turnSnake(dir: SnakeDir) {
  const g = useSnake.getState().game;
  const p = meIn(g);
  if (!p?.alive || (g!.phase !== 'play' && g!.phase !== 'count')) return;
  if (asked === dir || (asked !== null && opposite(asked, dir))) return;
  asked = dir;
  send({ op: 'snake.turn', dir });
}

export const snakeSecondsLeft = (g: SnakeGame) => Math.max(0, Math.ceil((g.until - (Date.now() + get().clockOffset)) / 1000));

export function startSnake() {
  return onServerEvent((e) => {
    const cur = useSnake.getState().game;
    if (e.t === 'snake.state') {
      const g = e.game;
      const me = get().me?.id;
      const mine = meIn(g);
      useSnake.setState({ game: g });
      const turned = cur?.id !== g.id || cur.phase !== g.phase;
      if (!turned) return;
      if (g.phase === 'wait' && !mine && g.players[0]) {
        play('rpsInvite');
        toast(`${roomName(get(), g.players[0].userId, 'Alguém')} abriu a cobrinha na sala de voz.`);
      }
      if (g.phase === 'count') {
        asked = mine?.dir ?? null;
        useSnake.setState({ record: false });
      }
      if (g.phase === 'over' && mine) {
        const { best } = useSnake.getState();
        if (mine.size > best && mine.size > SNAKE.start) {
          localStorage.setItem(LS_BEST, String(mine.size));
          useSnake.setState({ best: mine.size, record: best > 0 });
        }
        play(g.players.length === 1 ? 'snakeCrash' : g.winner === me ? 'rpsChampion' : g.winner ? 'rpsDefeat' : 'rpsDraw');
      }
      return;
    }
    if (e.t === 'snake.tick') {
      if (!cur || cur.id !== e.id) return;
      const next = applyTick(cur, e.step);
      const i = next.players.findIndex((p) => p.userId === get().me?.id);
      useSnake.setState({ game: next });
      if (i < 0) return;
      if (e.step.grew.includes(i)) play('snakeEat');
      else if (cur.players[i]!.alive && !next.players[i]!.alive) play('snakeCrash');
      return;
    }
    if (e.t === 'snake.end' && cur?.id === e.id) useSnake.setState({ game: null });
    // saí da sala ou a conexão recomeçou: a arena de lá não é mais comigo
    if (e.t === 'ready' || e.t === 'voice.kicked' || (e.t === 'voice.leave' && e.sessionId === get().sessionId)) useSnake.setState({ game: null });
  });
}
