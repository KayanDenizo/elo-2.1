// ============================================================================
// Pedra, papel e tesoura na sala de voz — o juiz.
//
//   desafio ──aceita──▶ escolher ──as duas jogadas (ou o tempo)──▶ mostrar
//                          ▲                                          │
//                          └────────── ninguém ganhou ainda ──────────┤
//                                                                     ▼
//                          escolher ◀──os dois pedem revanche── acabou
//
// As jogadas ficam aqui até as duas chegarem: nenhum app recebe a escolha do
// outro antes da hora, então não dá para espiar pela rede.
//
// Quem está em qual sala é assunto do hub. Vive só em memória, como a voz.
// ============================================================================

import { RPS_FORMATS, RPS_MOVES, RPS_TIMES, type ID, type RpsEnd, type RpsFormat, type RpsGame, type RpsMove } from '../../shared/protocol.ts';
import { newId } from './ids.ts';

export interface RpsTimes {
  invite: number;
  pick: number;
  reveal: number;
  over: number;
  /** quanto esperar para chamar de novo quem acabou de recusar */
  cooldown: number;
}

type Seat = 0 | 1;

interface Match extends Omit<RpsGame, 'ready' | 'picks'> {
  /** jogadas em segredo */
  hand: [RpsMove | null, RpsMove | null];
  timer: ReturnType<typeof setTimeout> | null;
}

const BEATS: Record<RpsMove, RpsMove> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };

/** Quem leva a rodada. Quem não jogou a tempo perde para quem jogou. */
export function judge(a: RpsMove | null, b: RpsMove | null): Seat | null {
  if (a === b) return null;
  if (!a) return 1;
  if (!b) return 0;
  return BEATS[a] === b ? 0 : 1;
}

export class Rps {
  private games = new Map<ID, Match>();
  private byUser = new Map<ID, ID>();
  /** "quem:recusado por quem" → até quando esperar */
  private cooldowns = new Map<string, number>();
  private times: RpsTimes;
  private emit: (game: RpsGame) => void;
  private onEnd: (game: RpsGame, reason: RpsEnd, by: ID | null) => void;

  constructor(emit: (game: RpsGame) => void, onEnd: (game: RpsGame, reason: RpsEnd, by: ID | null) => void, times: Partial<RpsTimes> = {}) {
    this.emit = emit;
    this.onEnd = onEnd;
    this.times = { ...RPS_TIMES, cooldown: 15_000, ...times };
  }

  /** Partidas rolando numa sala (convite não conta: é só entre os dois). */
  playingIn(channelId: ID): RpsGame[] {
    return [...this.games.values()].filter((m) => m.channelId === channelId && m.phase !== 'invite').map(publicView);
  }

  /** Está numa partida que ainda não acabou? */
  busy(userId: ID) {
    const m = this.of(userId);
    return Boolean(m && m.phase !== 'over');
  }

  /** Devolve por que não deu, ou null se o desafio saiu. */
  challenge(serverId: ID, channelId: ID, from: ID, to: ID, bestOf: unknown): 'me' | 'busy' | 'cooldown' | null {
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
    // A tela de resultado de uma partida que já acabou não segura ninguém.
    if (pending) this.end(pending, 'closed', from);
    if (theirs && this.games.has(theirs.id)) this.end(theirs, 'closed', null);

    const m: Match = {
      id: newId(),
      serverId,
      channelId,
      players: [from, to],
      bestOf: RPS_FORMATS.includes(bestOf as RpsFormat) ? (bestOf as RpsFormat) : 3,
      phase: 'invite',
      round: 1,
      turn: 0,
      score: [0, 0],
      hand: [null, null],
      winner: null,
      again: [false, false],
      until: 0,
      timer: null,
    };
    this.games.set(m.id, m);
    this.byUser.set(from, m.id);
    this.byUser.set(to, m.id);
    this.phase(m, 'invite');
    return null;
  }

  answer(id: ID, userId: ID, accept: boolean) {
    const m = this.games.get(id);
    if (!m || m.phase !== 'invite' || m.players[1] !== userId) return;
    if (!accept) return this.decline(m, userId);
    this.deal(m);
  }

  pick(id: ID, userId: ID, move: unknown) {
    const { m, seat } = this.seat(id, userId);
    // A primeira escolha vale: não dá para trocar depois de ver o outro pronto.
    if (!m || m.phase !== 'pick' || m.hand[seat] || !RPS_MOVES.includes(move as RpsMove)) return;
    m.hand[seat] = move as RpsMove;
    if (m.hand[0] && m.hand[1]) this.reveal(m);
    else this.emit(publicView(m));
  }

  again(id: ID, userId: ID) {
    const { m, seat } = this.seat(id, userId);
    if (!m || m.phase !== 'over' || m.again[seat]) return;
    m.again[seat] = true;
    if (!m.again[0] || !m.again[1]) return this.emit(publicView(m));
    m.score = [0, 0];
    m.round = 1;
    this.deal(m);
  }

  /** Fechou, desistiu ou retirou o convite. */
  quit(id: ID, userId: ID) {
    const { m, seat } = this.seat(id, userId);
    if (!m) return;
    if (m.phase === 'invite') return seat === 0 ? this.end(m, 'cancelled', userId) : this.decline(m, userId);
    this.end(m, m.phase === 'over' ? 'closed' : 'left', userId);
  }

  /** Saiu da sala de voz (ou caiu). */
  leave(userId: ID) {
    const m = this.of(userId);
    if (m) this.end(m, m.phase === 'over' ? 'closed' : 'left', userId);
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

  /** Começa uma rodada: mãos vazias e o relógio correndo. */
  private deal(m: Match) {
    m.hand = [null, null];
    m.winner = null;
    m.again = [false, false];
    m.turn++;
    this.phase(m, 'pick');
  }

  private reveal(m: Match) {
    m.winner = judge(m.hand[0], m.hand[1]);
    if (m.winner !== null) m.score[m.winner]++;
    this.phase(m, 'reveal');
  }

  private decline(m: Match, by: ID) {
    this.cooldowns.set(`${m.players[0]}:${m.players[1]}`, Date.now() + this.times.cooldown);
    this.end(m, 'declined', by);
  }

  private phase(m: Match, phase: RpsGame['phase']) {
    if (m.timer) clearTimeout(m.timer);
    m.phase = phase;
    m.until = Date.now() + this.times[phase];
    m.timer = setTimeout(() => this.timeUp(m), this.times[phase]);
    m.timer.unref?.();
    this.emit(publicView(m));
  }

  private timeUp(m: Match) {
    m.timer = null;
    if (!this.games.has(m.id)) return;
    switch (m.phase) {
      case 'invite':
        return this.end(m, 'expired', null);
      case 'pick':
        // Ninguém escolheu: os dois largaram o jogo.
        if (!m.hand[0] && !m.hand[1]) return this.end(m, 'idle', null);
        return this.reveal(m);
      case 'reveal': {
        const need = (m.bestOf + 1) / 2;
        const champion = m.score.findIndex((s) => s >= need);
        if (champion >= 0) {
          m.winner = champion as Seat;
          return this.phase(m, 'over');
        }
        if (m.winner !== null) m.round++; // empate repete a rodada
        return this.deal(m);
      }
      case 'over':
        return this.end(m, 'closed', null);
    }
  }

  private end(m: Match, reason: RpsEnd, by: ID | null) {
    if (!this.games.delete(m.id)) return;
    if (m.timer) clearTimeout(m.timer);
    for (const p of m.players) if (this.byUser.get(p) === m.id) this.byUser.delete(p);
    this.onEnd(publicView(m), reason, by);
  }
}

/** O que os apps podem ver. As mãos só saem daqui depois da revelação. */
function publicView(m: Match): RpsGame {
  const { hand, timer: _timer, ...rest } = m;
  const shown = m.phase === 'reveal' || m.phase === 'over';
  return {
    ...rest,
    players: [...m.players],
    score: [...m.score],
    again: [...m.again],
    ready: [hand[0] !== null, hand[1] !== null],
    picks: shown ? [...hand] : null,
  };
}
