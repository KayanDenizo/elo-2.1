// Xadrez, do lado da interface: quem pode jogar, o que mandar para o servidor
// (que é o juiz e o dono do relógio) e os sons e avisos de cada momento.
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { inCheck, parseFen, type Color } from '../../shared/chess.ts';
import type { ChessClock, ChessGame, ID, VoiceState } from '../../shared/protocol.ts';
import { againBot, BOT_ID, BOT_NAME, closeBot, isBot, moveBot } from './chessBot.ts';
import { settings } from './settings.ts';
import { send } from './socket.ts';
import { editFx, play } from './sounds.ts';
import { get, onServerEvent, openModal, roomName, toast, useStore, voiceIn } from './store.ts';
import { bringToFront } from './window.ts';

type State = ReturnType<typeof get>;
type Seat = 0 | 1;

export const CLOCK_LABEL: Record<ChessClock, string> = { 0: 'Sem relógio', 3: '3 min', 5: '5 min', 10: '10 min' };

export const RESULT_TEXT: Record<string, string> = {
  mate: 'xeque-mate',
  resign: 'desistência',
  time: 'tempo esgotado',
  stalemate: 'afogamento',
  material: 'material insuficiente',
  fifty: 'regra dos 50 lances',
  repetition: 'repetição de posição',
  agreement: 'empate combinado',
  left: 'saiu da sala',
  idle: 'muito tempo sem jogar',
};

interface ChessUi {
  minutes: ChessClock;
  /** partida dos outros que estou assistindo no palco */
  watching: ID | null;
}
export const useChess = create<ChessUi>(() => ({ minutes: 10, watching: null }));

const serverNow = () => Date.now() + get().clockOffset;

// ------------------------------------------------------------- seletores --
const mySeat = (s: State) => {
  const v = s.sessionId ? s.voice[s.sessionId] : undefined;
  return v?.serverId ? v : undefined; // em ligação no privado não tem jogo
};

export const chessSupported = (s: State) => Boolean(mySeat(s)?.chess);

export function chessSeats(s: State): VoiceState[] {
  const mine = mySeat(s);
  return mine ? voiceIn(s, mine.channelId).filter((v) => v.userId !== mine.userId) : [];
}

export function myChessGame(s: State, busy = false): ChessGame | null {
  const mine = mySeat(s);
  if (!mine) return null;
  const g = Object.values(s.chess).find((x) => x.channelId === mine.channelId && x.players.includes(mine.userId));
  return g && !(busy && g.phase === 'over') ? g : null;
}

export const useChessOthers = (channelId: ID) =>
  useStore(useShallow((s) => Object.values(s.chess).filter((g) => g.channelId === channelId && g.phase !== 'invite' && !g.players.includes(s.me?.id ?? ''))));

export const chessFoe = (g: ChessGame, me: ID) => g.players[g.players[0] === me ? 1 : 0];
export const colorOfSeat = (g: ChessGame, seat: Seat): Color => (g.white === seat ? 'w' : 'b');
/** Nome de quem está na partida (o robô também tem um). */
export const playerName = (s: State, id: ID, fallback = 'Alguém') => (id === BOT_ID ? BOT_NAME : roomName(s, id, fallback));
/** De quem é a vez agora (0 ou 1). */
export function seatToMove(g: ChessGame): Seat {
  const turn = parseFen(g.fen)?.turn ?? 'w';
  return (turn === 'w') === (g.white === 0) ? 0 : 1;
}

/** Tempo que sobra (ms) para um jogador agora; null = sem relógio. */
export function clockLeft(g: ChessGame, seat: Seat): number | null {
  if (!g.clock) return null;
  const base = g.clock[seat];
  if (g.phase !== 'play' || seatToMove(g) !== seat) return base;
  return Math.max(0, base - (serverNow() - g.turnSince));
}

export function fmtClock(ms: number) {
  const total = Math.ceil(ms / 1000);
  if (ms < 10_000) return `0:${(ms / 1000).toFixed(1).padStart(4, '0')}`;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// ----------------------------------------------------------------- ações --
function tell(op: Parameters<typeof send>[0]) {
  const ok = send(op);
  if (!ok) toast('Sem conexão agora. Espere um instante.', 'error');
  return ok;
}

export function challengeChess(userId: ID, minutes = useChess.getState().minutes) {
  tell({ op: 'chess.challenge', to: userId, minutes });
}
export const answerChess = (g: ChessGame, accept: boolean) => tell({ op: 'chess.answer', id: g.id, accept });
export const moveChess = (g: ChessGame, uci: string) => (isBot(g) ? moveBot(g, uci) : tell({ op: 'chess.move', id: g.id, uci }));
export const drawChess = (g: ChessGame, offer: boolean) => tell({ op: 'chess.draw', id: g.id, offer });

let askedAgain: ID | null = null;
export function againChess(g: ChessGame) {
  if (isBot(g)) return againBot(g);
  askedAgain = g.id;
  tell({ op: 'chess.again', id: g.id });
}

export function resignChess(g: ChessGame) {
  openModal({
    kind: 'confirm',
    title: 'Desistir da partida?',
    body: 'Desistir conta como derrota.',
    confirm: 'Desistir',
    danger: true,
    onConfirm: () => tell({ op: 'chess.resign', id: g.id }),
  });
}

/** Fecha o resultado ou retira o convite; no meio da partida, é desistir. */
export function quitChess(g: ChessGame) {
  if (isBot(g)) return closeBot();
  if (g.phase === 'play') return resignChess(g);
  tell({ op: 'chess.quit', id: g.id });
}

// -------------------------------------------------------- sons e avisos ----
export function startChess() {
  const seenMoves = new Map<ID, { n: number; pieces: number }>();
  let lastPhase = '';
  const pieces = (fen: string) => fen.split(' ')[0].replace(/[^a-zA-Z]/g, '').length;

  return onServerEvent((e) => {
    const s = get();
    const me = s.me?.id;
    if (!me) return;

    if (e.t === 'chess.state') {
      const g = e.game;
      const seat = g.players.indexOf(me);
      const key = `${g.id}:${g.phase}:${g.result?.reason ?? ''}`;
      // lance novo: a madeira bate (para quem joga e para quem assiste)
      const before = seenMoves.get(g.id);
      const now = { n: g.moves.length, pieces: pieces(g.fen) };
      seenMoves.set(g.id, now);
      if (before && now.n > before.n && g.phase !== 'invite') {
        const pos = parseFen(g.fen);
        play(g.result?.reason === 'mate' ? 'chessMate' : pos && inCheck(pos) ? 'chessCheck' : now.pieces < before.pieces ? 'chessCapture' : 'chessMove');
      }
      if (key === lastPhase || seat < 0) return;
      lastPhase = key;
      if (g.phase === 'play' && g.moves.length === 0) askedAgain = null;
      if (g.phase === 'invite' && seat === 1) return invited(g);
      if (g.phase === 'over' && g.result) {
        const { winner } = g.result;
        // no mate, o rei cai primeiro
        setTimeout(() => {
          if (performance.now() < editFx.until) return;
          play(winner === null ? 'rpsDraw' : winner === seat ? 'rpsChampion' : 'rpsDefeat');
        }, g.result.reason === 'mate' ? 900 : 0);
      }
      return;
    }

    if (e.t === 'chess.end') {
      seenMoves.delete(e.id);
      const again = askedAgain === e.id;
      if (again) askedAgain = null;
      if (!e.players.includes(me) || e.by === me || mySeat(s)?.channelId !== e.channelId) return;
      const challenger = e.players[0] === me;
      const name = roomName(s, e.players[challenger ? 1 : 0], 'A pessoa');
      if (e.reason === 'declined') toast(`${name} não quis jogar xadrez agora.`);
      else if (e.reason === 'expired' && challenger) toast(`${name} não respondeu ao convite.`);
      else if (e.reason === 'cancelled') toast(`${name} retirou o convite.`);
      else if (e.reason === 'left') toast(`${name} saiu da sala.`);
      else if (e.reason === 'closed' && again) toast(`${name} não quis revanche.`);
    }
  });
}

/** Chegou um convite: toca, pisca a barra de tarefas e notifica. */
function invited(g: ChessGame) {
  const s = get();
  if (s.presence[s.me!.id] === 'dnd') return;
  play('rpsInvite');
  if (document.hasFocus() && !document.hidden) return;
  const cfg = settings();
  if (cfg.flashTaskbar) window.eloDesktop?.flashFrame();
  if (!cfg.desktopNotifications || !('Notification' in window) || Notification.permission !== 'granted') return;
  const from = s.users[g.players[0]];
  const n = new Notification(`${roomName(s, g.players[0], 'Alguém')} te chamou para o xadrez`, {
    body: g.minutes ? `${g.minutes} minutos para cada um` : 'Sem relógio',
    silent: true,
    tag: 'chess',
    icon: from?.avatar || undefined,
  });
  n.onclick = () => bringToFront();
}
