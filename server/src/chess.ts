// ============================================================================
// Xadrez na sala de voz — o juiz e o relógio.
//
//   desafio ──aceita──▶ jogando ──mate, afogamento, tempo, desistência...──▶ acabou
//                         ▲                                                    │
//                         └──────── os dois pedem revanche (cores trocam) ─────┘
//
// Cada lance que chega é conferido com as regras (shared/chess.ts): app
// mexido não consegue jogar lance ilegal nem jogar na vez do outro. O relógio
// também é daqui: o tempo que o app mostra é só uma conta em cima disto.
//
// Quem está em qual sala é assunto do hub. Vive só em memória, como a voz.
// ============================================================================

import { fromUci, makeMove, outcome, parseFen, positionKey, START_FEN, toFen } from '../../shared/chess.ts';
import { CHESS_CLOCKS, CHESS_TIMES, type ChessClock, type ChessEnd, type ChessGame, type ChessResult, type ID } from '../../shared/protocol.ts';
import { newId } from './ids.ts';

export interface ChessTimes {
  invite: number;
  over: number;
  idle: number;
  /** quanto esperar para chamar de novo quem acabou de recusar */
  cooldown: number;
}

type Seat = 0 | 1;

/** De onde vem o Elo (o hub liga isto ao banco). */
export interface ChessRatings {
  /** o Elo de agora de cada um */
  get(players: [ID, ID]): [number, number];
  /** a partida acabou valendo: calcula, guarda e devolve o Elo novo de cada um */
  settle(game: ChessGame): [number, number];
}

interface Match extends ChessGame {
  /** quantas vezes cada posição apareceu (empate por repetição) */
  seen: Map<string, number>;
  timer: ReturnType<typeof setTimeout> | null;
}

const other = (s: Seat): Seat => (s === 0 ? 1 : 0);

export class Chess {
  private games = new Map<ID, Match>();
  private byUser = new Map<ID, ID>();
  private cooldowns = new Map<string, number>();
  private times: ChessTimes;
  private emit: (game: ChessGame) => void;
  private onEnd: (game: ChessGame, reason: ChessEnd, by: ID | null) => void;
  /** acabou de verdade (mate, tempo, empate...): para guardar a partida */
  private onOver: (game: ChessGame) => void;
  /** ms por minuto de relógio (os testes encurtam) */
  private minute: number;
  private ratings: ChessRatings | null;

  constructor(
    emit: (game: ChessGame) => void,
    onEnd: (game: ChessGame, reason: ChessEnd, by: ID | null) => void,
    times: Partial<ChessTimes> & { minute?: number } = {},
    onOver: (game: ChessGame) => void = () => {},
    ratings: ChessRatings | null = null,
  ) {
    this.ratings = ratings;
    this.onOver = onOver;
    this.emit = emit;
    this.onEnd = onEnd;
    const { minute = 60_000, ...rest } = times;
    this.minute = minute;
    this.times = { ...CHESS_TIMES, cooldown: 15_000, ...rest };
  }

  /** Partidas rolando numa sala (convite não conta: é só entre os dois). */
  playingIn(channelId: ID): ChessGame[] {
    return [...this.games.values()].filter((m) => m.channelId === channelId && m.phase !== 'invite').map(publicView);
  }

  /** Está numa partida que ainda não acabou (o resultado na tela não prende ninguém)? */
  busy(userId: ID) {
    const m = this.of(userId);
    return Boolean(m && m.phase !== 'over');
  }

  /** Devolve por que não deu, ou null se o desafio saiu. */
  challenge(serverId: ID, channelId: ID, from: ID, to: ID, minutes: unknown): 'me' | 'busy' | 'cooldown' | null {
    const pending = this.of(from);
    // Os dois se chamaram ao mesmo tempo: é um "sim".
    if (pending?.phase === 'invite' && pending.players[0] === to && pending.players[1] === from) {
      this.answer(pending.id, from, true);
      return null;
    }
    const theirs = this.of(to);
    if (pending && pending.phase !== 'over') return 'me';
    if (theirs && theirs.phase !== 'over') return 'busy';
    const now = Date.now();
    for (const [k, t] of this.cooldowns) if (t <= now) this.cooldowns.delete(k);
    if (this.cooldowns.has(`${from}:${to}`)) return 'cooldown';
    if (pending) this.end(pending, 'closed', from);
    if (theirs && this.games.has(theirs.id)) this.end(theirs, 'closed', null);

    const m: Match = {
      id: newId(),
      serverId,
      channelId,
      players: [from, to],
      white: Math.random() < 0.5 ? 0 : 1,
      minutes: CHESS_CLOCKS.includes(minutes as ChessClock) ? (minutes as ChessClock) : 0,
      phase: 'invite',
      fen: START_FEN,
      moves: [],
      clock: null,
      turnSince: 0,
      drawOffer: null,
      result: null,
      again: [false, false],
      until: 0,
      seen: new Map(),
      timer: null,
    };
    this.games.set(m.id, m);
    this.byUser.set(from, m.id);
    this.byUser.set(to, m.id);
    m.until = now + this.times.invite;
    this.arm(m, this.times.invite, () => this.end(m, 'expired', null));
    this.emit(publicView(m));
    return null;
  }

  answer(id: ID, userId: ID, accept: boolean) {
    const m = this.games.get(id);
    if (!m || m.phase !== 'invite' || m.players[1] !== userId) return;
    if (!accept) return this.decline(m, userId);
    this.start(m);
  }

  move(id: ID, userId: ID, uci: unknown) {
    const { m, seat } = this.seat(id, userId);
    if (!m || m.phase !== 'play' || typeof uci !== 'string') return;
    const pos = parseFen(m.fen)!;
    // só na própria vez
    if ((pos.turn === 'w') !== (m.white === seat)) return;
    const mv = fromUci(pos, uci);
    if (!mv) return;
    const now = Date.now();
    if (m.clock) {
      m.clock[seat] -= now - m.turnSince;
      if (m.clock[seat] <= 0) return this.finish(m, other(seat), 'time');
    }
    const next = makeMove(pos, mv);
    m.fen = toFen(next);
    m.moves.push(uci);
    m.drawOffer = null;
    const key = positionKey(next);
    m.seen.set(key, (m.seen.get(key) ?? 0) + 1);
    const how = outcome(next, m.seen);
    if (how === 'mate') return this.finish(m, seat, 'mate');
    if (how) return this.finish(m, null, how);
    m.turnSince = now;
    this.armTurn(m);
    this.emit(publicView(m));
  }

  resign(id: ID, userId: ID) {
    const { m, seat } = this.seat(id, userId);
    if (m?.phase === 'play') this.finish(m, other(seat), 'resign');
  }

  draw(id: ID, userId: ID, offer: boolean) {
    const { m, seat } = this.seat(id, userId);
    if (!m || m.phase !== 'play') return;
    if (offer) {
      if (m.drawOffer === other(seat)) return this.finish(m, null, 'agreement');
      if (m.drawOffer === seat) return;
      m.drawOffer = seat;
    } else {
      if (m.drawOffer === null) return;
      m.drawOffer = null; // recusou a do outro ou retirou a sua
    }
    this.emit(publicView(m));
  }

  again(id: ID, userId: ID) {
    const { m, seat } = this.seat(id, userId);
    if (!m || m.phase !== 'over' || m.again[seat]) return;
    m.again[seat] = true;
    if (!m.again[0] || !m.again[1]) return this.emit(publicView(m));
    m.white = other(m.white); // revanche: as cores trocam
    this.start(m);
  }

  /** Fechou, desistiu ou retirou o convite. No meio da partida, vale como desistência. */
  quit(id: ID, userId: ID) {
    const { m, seat } = this.seat(id, userId);
    if (!m) return;
    if (m.phase === 'invite') return seat === 0 ? this.end(m, 'cancelled', userId) : this.decline(m, userId);
    if (m.phase === 'play') return this.finish(m, other(seat), 'resign');
    this.end(m, 'closed', userId);
  }

  /** Saiu da sala de voz (ou caiu): no meio da partida, o outro ganha. */
  leave(userId: ID) {
    const m = this.of(userId);
    if (!m) return;
    if (m.phase === 'play') {
      this.finish(m, other(m.players.indexOf(userId) as Seat), 'left');
      // quem saiu não vê mais a sala: a partida sai da lista dele
      if (this.byUser.get(userId) === m.id) this.byUser.delete(userId);
      return;
    }
    this.end(m, m.phase === 'invite' ? 'left' : 'closed', userId);
  }

  // ------------------------------------------------------------ interno ---
  private of(userId: ID) {
    const id = this.byUser.get(userId);
    return id ? (this.games.get(id) ?? null) : null;
  }

  private seat(id: ID, userId: ID): { m: Match; seat: Seat } | { m: null; seat: Seat } {
    const m = typeof id === 'string' ? this.games.get(id) : undefined;
    const i = m ? m.players.indexOf(userId) : -1;
    return m && i >= 0 ? { m, seat: i as Seat } : { m: null, seat: 0 };
  }

  private arm(m: Match, ms: number, fn: () => void) {
    if (m.timer) clearTimeout(m.timer);
    m.timer = setTimeout(() => {
      m.timer = null;
      if (this.games.has(m.id)) fn();
    }, Math.max(0, ms));
    m.timer.unref?.();
  }

  /** O relógio de quem tem a vez (ou o limite de inatividade, sem relógio). */
  private armTurn(m: Match) {
    const pos = parseFen(m.fen)!;
    const toMove: Seat = (pos.turn === 'w') === (m.white === 0) ? 0 : 1;
    if (m.clock) this.arm(m, m.clock[toMove], () => this.finish(m, other(toMove), 'time'));
    else this.arm(m, this.times.idle, () => this.finish(m, other(toMove), 'idle'));
  }

  private start(m: Match) {
    m.phase = 'play';
    m.fen = START_FEN;
    m.moves = [];
    m.seen = new Map([[positionKey(parseFen(START_FEN)!), 1]]);
    m.clock = m.minutes ? [m.minutes * this.minute, m.minutes * this.minute] : null;
    m.turnSince = Date.now();
    m.drawOffer = null;
    m.result = null;
    m.again = [false, false];
    m.until = 0;
    m.elo = this.ratings ? { before: this.ratings.get(m.players), after: null } : null;
    this.armTurn(m);
    this.emit(publicView(m));
  }

  private finish(m: Match, winner: Seat | null, reason: ChessResult) {
    if (m.clock && m.phase === 'play') {
      // congela o relógio de quem estava com a vez
      const pos = parseFen(m.fen)!;
      const toMove: Seat = (pos.turn === 'w') === (m.white === 0) ? 0 : 1;
      if (reason !== 'time') m.clock[toMove] = Math.max(0, m.clock[toMove] - (Date.now() - m.turnSince));
      else m.clock[toMove] = 0;
    }
    m.phase = 'over';
    m.result = { winner, reason };
    // vale Elo quando os dois jogaram (como para guardar a partida)
    if (this.ratings && m.elo && m.moves.length >= 2) m.elo = { ...m.elo, after: this.ratings.settle(publicView(m)) };
    m.drawOffer = null;
    m.again = [false, false];
    m.until = Date.now() + this.times.over;
    this.arm(m, this.times.over, () => this.end(m, 'closed', null));
    this.emit(publicView(m));
    this.onOver(publicView(m));
  }

  private decline(m: Match, by: ID) {
    this.cooldowns.set(`${m.players[0]}:${m.players[1]}`, Date.now() + this.times.cooldown);
    this.end(m, 'declined', by);
  }

  private end(m: Match, reason: ChessEnd, by: ID | null) {
    if (!this.games.delete(m.id)) return;
    if (m.timer) clearTimeout(m.timer);
    for (const p of m.players) if (this.byUser.get(p) === m.id) this.byUser.delete(p);
    this.onEnd(publicView(m), reason, by);
  }
}

function publicView(m: Match): ChessGame {
  const { seen: _seen, timer: _timer, ...rest } = m;
  return {
    ...rest,
    players: [...m.players],
    moves: [...m.moves],
    clock: m.clock ? [...m.clock] : null,
    again: [...m.again],
    result: m.result ? { ...m.result } : null,
  };
}
