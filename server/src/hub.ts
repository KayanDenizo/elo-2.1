// ============================================================================
// Tempo real — um WebSocket por janela aberta do app.
//
//   app ──auth──▶ hub ──ready──▶ app
//   app ──voice.join──▶ hub ──voice.state──▶ todos os membros do servidor
//   app A ──rtc.signal{to:B}──▶ hub ──rtc.signal{from:A}──▶ app B
//
// O hub nunca toca em áudio/vídeo: ele só apresenta as pessoas de um canal de
// voz umas às outras e repassa ofertas/respostas/candidatos ICE. A mídia vai
// direto entre os PCs (malha WebRTC).
//
// Estado de voz e presença vivem só em memória — se o servidor reiniciar,
// todo mundo reconecta e entra de novo; nada disso precisa sobreviver.
// ============================================================================

import type { IncomingMessage } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  LIMITS,
  type CallEnd,
  type CallLog,
  type ClientOp,
  type DmThread,
  type ID,
  type PresenceStatus,
  type Privacy,
  type ServerEvent,
  type VoiceState,
} from '../../shared/protocol.ts';
import { nextElo } from '../../shared/elo.ts';
import { hasPerm } from '../../shared/perms.ts';
import { allow, hashToken } from './auth.ts';
import { config, iceConfig } from './config.ts';
import { isAdmin, toMe, type Store } from './db.ts';
import { newId } from './ids.ts';
import { Calls, type CallTimes } from './calls.ts';
import { cleanTrack, Radio } from './music.ts';
import { Push, type PushOptions } from './push.ts';
import { Chess, type ChessTimes } from './chess.ts';
import { Rps, type RpsTimes } from './rps.ts';
import { cleanStroke } from '../../shared/board.ts';
import { SNAKE } from '../../shared/snake.ts';
import { Snake, type SnakeTimes } from './snake.ts';
import { Boards } from './board.ts';
import { catalogAvailable } from './spotify.ts';
import { readLatestVersion, watchLatest } from './updates.ts';

interface Session {
  id: ID;
  ws: WebSocket;
  userId: ID;
  alive: boolean;
  lastTyping: Map<ID, number>;
  /** este app sabe jogar pedra, papel e tesoura */
  rps: boolean;
  /** este app sabe jogar xadrez */
  chess: boolean;
  snake: boolean;
  board: boolean;
  /** este app refaz a conexão de voz quando recebe um pedido (sem fingir saída) */
  rtcReset: boolean;
  /** este app liga e atende no privado */
  calls: boolean;
  tokenHash: string;
  /** a pessoa está olhando para esta janela (o app antigo não conta: vale que sim) */
  here: boolean;
}

const AUTH_TIMEOUT_MS = 8000;
const HEARTBEAT_MS = 25_000;
const MAX_SESSIONS_PER_USER = 10;

export class Hub {
  private sessions = new Map<ID, Session>();
  private byUser = new Map<ID, Set<ID>>();
  private chosenStatus = new Map<ID, Exclude<PresenceStatus, 'offline'>>();
  private voice = new Map<ID, VoiceState>(); // sessionId → estado
  private pauses = new Map<ID, ReturnType<typeof setTimeout>>(); // acaba a pausa na hora certa
  readonly wss: WebSocketServer;
  readonly radio: Radio;
  readonly rps: Rps;
  readonly chess: Chess;
  readonly snake: Snake;
  readonly boards: Boards;
  readonly calls: Calls;
  /** notificação com a Sintonia fechada */
  readonly push: Push;
  private store: Store;
  private latestApp: string | null;
  private stopWatching: () => void;

  constructor(store: Store, opts: { watchUpdates?: boolean; rpsTimes?: Partial<RpsTimes>; chessTimes?: Partial<ChessTimes> & { minute?: number }; snakeTimes?: Partial<SnakeTimes>; callTimes?: Partial<CallTimes>; push?: PushOptions } = {}) {
    this.store = store;
    this.push = new Push(store, { here: (id) => this.isHere(id), status: (id) => this.presenceOf(id) }, opts.push);
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });
    this.wss.on('connection', (ws, req) => this.onConnection(ws, req));
    setInterval(() => this.heartbeat(), HEARTBEAT_MS).unref();
    for (const p of store.pausedUsers()) this.schedulePause(p.id, p.until);

    this.radio = new Radio(
      (state, by, did) => this.toChannel(state.channelId, { t: 'music.state', state, now: Date.now(), by, did }),
      (_serverId, channelId) => this.toChannel(channelId, { t: 'music.clear', channelId }),
    );

    this.rps = new Rps(
      (game) => this.toRoom(game, { t: 'rps.state', game }),
      (game, reason, by) => this.toRoom(game, { t: 'rps.end', id: game.id, channelId: game.channelId, players: game.players, reason, by }),
      opts.rpsTimes,
    );

    this.chess = new Chess(
      (game) => this.toRoom(game, { t: 'chess.state', game }, 'chess'),
      (game, reason, by) => this.toRoom(game, { t: 'chess.end', id: game.id, channelId: game.channelId, players: game.players, reason, by }, 'chess'),
      opts.chessTimes,
      (game) => {
        if (game.moves.length < 2 || !game.result) return; // nem os dois jogaram: não é partida para guardar
        const { winner, reason } = game.result;
        this.store.addChessGame({
          id: newId(),
          endedAt: Date.now(),
          minutes: game.minutes,
          white: game.players[game.white],
          black: game.players[game.white === 0 ? 1 : 0],
          level: null,
          winner: winner === null ? null : winner === game.white ? 'w' : 'b',
          reason,
          moves: game.moves,
        });
      },
      {
        get: (players) => [this.store.chessRating(players[0]).elo, this.store.chessRating(players[1]).elo],
        settle: (game) => {
          const [a, b] = [this.store.chessRating(game.players[0]), this.store.chessRating(game.players[1])];
          const w = game.result?.winner ?? null;
          const score = (seat: 0 | 1) => (w === null ? 0.5 : w === seat ? 1 : 0);
          const after: [number, number] = [nextElo(a.elo, b.elo, score(0), a.games), nextElo(b.elo, a.elo, score(1), b.games)];
          game.players.forEach((id, i) => {
            this.store.setChessRating(id, after[i]!);
            this.userChanged(id);
          });
          return after;
        },
      },
    );

    this.boards = new Boards(store);
    this.snake = new Snake(
      (game) => this.toArena(game.channelId, { t: 'snake.state', game }),
      (game, step) => this.toArena(game.channelId, { t: 'snake.tick', id: game.id, step }),
      (game) => this.toArena(game.channelId, { t: 'snake.end', id: game.id, channelId: game.channelId }),
      opts.snakeTimes,
    );

    this.calls = new Calls(
      {
        emit: (threadId, event) => this.toCall(threadId, event),
        present: (threadId, userId) => Boolean(this.inVoiceChannel(userId, threadId)),
        hangUp: (threadId) => {
          for (const [sid, v] of [...this.voice]) if (v.channelId === threadId) this.leaveVoice(sid);
        },
        log: (threadId, from, call) => this.logCall(threadId, from, call),
      },
      opts.callTimes,
    );

    // Versão nova publicada em /updates: avisa todo mundo que está com o app aberto.
    this.latestApp = readLatestVersion(config.updatesDir);
    this.stopWatching =
      opts.watchUpdates === false
        ? () => {}
        : watchLatest(config.updatesDir, (version) => {
            this.latestApp = version;
            this.broadcast({ t: 'app.update', version });
          });
  }

  close() {
    this.stopWatching();
  }

  private broadcast(event: ServerEvent) {
    const payload = JSON.stringify(event);
    for (const s of this.sessions.values()) if (s.ws.readyState === WebSocket.OPEN) s.ws.send(payload);
  }

  get latestAppVersion() {
    return this.latestApp;
  }

  // ------------------------------------------------------------ envio -----
  private send(ws: WebSocket, event: ServerEvent) {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(event));
  }

  toUser(userId: ID, event: ServerEvent) {
    const ids = this.byUser.get(userId);
    if (!ids) return;
    const payload = JSON.stringify(event);
    for (const sid of ids) {
      const s = this.sessions.get(sid);
      if (s && s.ws.readyState === WebSocket.OPEN) s.ws.send(payload);
    }
  }

  toUsers(userIds: Iterable<ID>, event: ServerEvent, exceptSession?: ID) {
    const payload = JSON.stringify(event);
    for (const uid of new Set(userIds)) {
      const ids = this.byUser.get(uid);
      if (!ids) continue;
      for (const sid of ids) {
        if (sid === exceptSession) continue;
        const s = this.sessions.get(sid);
        if (s && s.ws.readyState === WebSocket.OPEN) s.ws.send(payload);
      }
    }
  }

  toServer(serverId: ID, event: ServerEvent, exceptSession?: ID) {
    this.toUsers(this.store.memberIds(serverId), event, exceptSession);
  }

  /** Só quem enxerga o canal (num canal aberto, o servidor inteiro). */
  toChannel(channelId: ID, event: ServerEvent, exceptSession?: ID) {
    const ch = this.store.channel(channelId);
    if (ch) this.toUsers(this.store.channelAudience(ch), event, exceptSession);
  }

  /**
   * Faz uma mudança que pode abrir ou fechar canais para alguém (cargo dado,
   * canal fechado…) e conta para cada pessoa só o que mudou para ela: quem
   * perdeu vê o canal sumir (e sai da sala, se estava nela); quem ganhou vê o
   * canal aparecer, com quem já está na voz.
   */
  changeAccess<T>(serverId: ID, change: () => T): T {
    const before = this.store.privateAudiences(serverId);
    const result = change();
    const after = this.store.privateAudiences(serverId);
    const members = this.store.memberIds(serverId);
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const ch = this.store.channel(id);
      if (!ch) continue;
      // canal que era (ou ficou) aberto não está na lista: todo mundo via (ou vê)
      const had = before.get(id);
      const has = after.get(id);
      const lost = members.filter((u) => (had ? had.has(u) : true) && has && !has.has(u));
      const won = members.filter((u) => had && !had.has(u) && (has ? has.has(u) : true));
      for (const userId of lost) this.kickVoice((v) => v.channelId === id && v.userId === userId);
      this.toUsers(lost, { t: 'channel.delete', serverId, channelId: id });
      this.toUsers(won, { t: 'channel.create', channel: ch });
      if (ch.type !== 'voice' || !won.length) continue;
      for (const state of this.voice.values()) if (state.channelId === id) this.toUsers(won, { t: 'voice.state', state });
      const music = this.radio.get(id);
      if (music) this.toUsers(won, { t: 'music.state', state: music, now: Date.now() });
    }
    return result;
  }

  /** As duas pessoas de uma conversa privada, só nos apps que conhecem ligação. */
  private toCall(threadId: ID, event: ServerEvent) {
    const t = this.store.dmThreadRow(threadId);
    if (!t) return;
    const payload = JSON.stringify(event);
    for (const s of this.sessions.values()) {
      if (s.calls && (s.userId === t.user_a || s.userId === t.user_b) && s.ws.readyState === WebSocket.OPEN) s.ws.send(payload);
    }
  }

  /** Quem precisa saber da voz desta pessoa: o servidor, ou só a outra ponta da ligação. */
  private toVoice(v: Pick<VoiceState, 'serverId' | 'channelId'>, event: ServerEvent) {
    if (v.serverId) this.toChannel(v.channelId, event);
    else this.toCall(v.channelId, event);
  }

  // --------------------------------------------------------- presença -----
  presenceOf(userId: ID): PresenceStatus {
    if (!this.byUser.get(userId)?.size) return 'offline';
    return this.chosenStatus.get(userId) ?? 'online';
  }

  /** Alguma janela da pessoa está na frente dela agora? Então não precisa de notificação. */
  private isHere(userId: ID) {
    for (const sid of this.byUser.get(userId) ?? []) if (this.sessions.get(sid)?.here) return true;
    return false;
  }

  /** O que `viewer` pode saber: quem pausou ou não quer ser visto aparece offline. */
  presenceFor(userId: ID, viewer: ID): PresenceStatus {
    const real = this.presenceOf(userId);
    return real === 'offline' || this.isSeenBy(userId, viewer) ? real : 'offline';
  }

  private isSeenBy(userId: ID, viewer: ID) {
    if (userId === viewer) return true;
    const p = this.store.privacyOf(userId);
    return !p.pausedUntil && this.store.reaches(p.seen, userId, viewer);
  }

  /** Quem me vê no ar agora (eu sempre me vejo). */
  private viewersOf(userId: ID): ID[] {
    const p = this.store.privacyOf(userId);
    if (p.pausedUntil || p.seen === 'none') return [userId];
    const audience = this.store.audienceOf(userId);
    if (p.seen === 'all') return audience;
    const known = new Set(this.store.knownBy(userId));
    return audience.filter((id) => id === userId || known.has(id));
  }

  /** O perfil público mudou (nome, foto, Elo...): avisa quem conhece a pessoa. */
  userChanged(userId: ID) {
    const user = this.store.publicUser(userId);
    if (user) this.toUsers(this.store.audienceOf(userId), { t: 'user.update', user });
  }

  /** Quem não pode me ver não recebe nada: nem "offline", que já diria que eu mexi no app. */
  broadcastPresence(userId: ID) {
    this.toUsers(this.viewersOf(userId), { t: 'presence', userId, status: this.presenceOf(userId) });
  }

  // --------------------------------------------- quem me vê e me chama ---
  setPrivacy(userId: ID, patch: Partial<Privacy>) {
    const before = this.viewersOf(userId);
    this.store.setPrivacy(userId, patch);
    const privacy = this.store.privacyOf(userId);
    this.schedulePause(userId, privacy.pausedUntil);
    if (privacy.pausedUntil) this.calls.silence(userId);
    this.viewersChanged(userId, before);
    this.toUser(userId, { t: 'privacy.update', privacy });
    return privacy;
  }

  /** Some para quem deixou de me ver e aparece para quem passou a ver. */
  private viewersChanged(userId: ID, before: ID[]) {
    const status = this.presenceOf(userId);
    if (status === 'offline') return;
    const now = this.viewersOf(userId);
    this.toUsers(before.filter((id) => !now.includes(id)), { t: 'presence', userId, status: 'offline' });
    this.toUsers(now.filter((id) => !before.includes(id)), { t: 'presence', userId, status });
  }

  private schedulePause(userId: ID, until: number | null) {
    clearTimeout(this.pauses.get(userId));
    this.pauses.delete(userId);
    if (!until) return;
    const timer = setTimeout(() => {
      this.pauses.delete(userId);
      if (!this.store.userById(userId)) return; // a conta foi apagada no meio
      this.store.setPrivacy(userId, { pausedUntil: null });
      this.viewersChanged(userId, [userId]);
      this.toUser(userId, { t: 'privacy.update', privacy: this.store.privacyOf(userId) });
    }, Math.max(0, until - Date.now()) + 20);
    timer.unref();
    this.pauses.set(userId, timer);
  }

  /** Escrevi para alguém no privado pela primeira vez: agora ela está no meu alcance. */
  becameKnown(userId: ID, other: ID) {
    if (this.store.privacyOf(userId).seen === 'known') this.toUser(other, { t: 'presence', userId, status: this.presenceFor(userId, other) });
  }

  /** Não dá para chamar: bloqueio de um dos lados, ou a pessoa pausou tudo. A resposta é a mesma. */
  private cantInvite(from: ID, to: ID) {
    return this.store.isBlocking(from, to) || this.store.isBlocking(to, from) || Boolean(this.store.privacyOf(to).pausedUntil);
  }

  // ----------------------------------------------------------- conexão ----
  private onConnection(ws: WebSocket, _req: IncomingMessage) {
    let session: Session | null = null;
    const authTimer = setTimeout(() => {
      if (!session) ws.close(4001, 'auth-timeout');
    }, AUTH_TIMEOUT_MS);

    ws.on('message', (raw) => {
      let op: ClientOp;
      try {
        op = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!session) {
        if (op?.op !== 'auth' || typeof op.token !== 'string') return ws.close(4001, 'auth-required');
        const user = this.store.sessionUser(hashToken(op.token), config.sessionDays * 86_400_000);
        if (!user) return ws.close(4003, 'invalid-token');
        clearTimeout(authTimer);
        session = this.register(ws, user.id, hashToken(op.token));
        const features: unknown[] = Array.isArray(op.features) ? op.features : [];
        session.rps = features.includes('rps');
        session.chess = features.includes('chess');
        session.snake = features.includes('snake');
        session.board = features.includes('board');
        session.rtcReset = features.includes('rtc-reset');
        session.calls = features.includes('calls');
        this.sendReady(session);
        return;
      }
      if (!allow(`ws:${session.id}`, 120, 60)) return; // rajada de candidatos ICE cabe aqui
      try {
        this.onOp(session, op);
      } catch (err) {
        console.error('[hub] op falhou', op?.op, err);
      }
    });

    ws.on('pong', () => {
      if (session) session.alive = true;
    });

    ws.on('close', () => {
      clearTimeout(authTimer);
      if (session) this.unregister(session, true);
    });
    ws.on('error', () => {});
  }

  private register(ws: WebSocket, userId: ID, tokenHash: string): Session {
    const s: Session = { id: newId(), ws, userId, alive: true, lastTyping: new Map(), rps: false, chess: false, snake: false, board: false, rtcReset: false, calls: false, tokenHash, here: true };
    // Uma conta não ocupa todas as conexões do servidor: sai a janela mais antiga.
    const open = this.byUser.get(userId);
    if (open && open.size >= MAX_SESSIONS_PER_USER) this.sessions.get([...open][0])?.ws.close(4000, 'too-many-sessions');
    this.sessions.set(s.id, s);
    const set = this.byUser.get(userId) ?? new Set();
    const wasOffline = set.size === 0;
    set.add(s.id);
    this.byUser.set(userId, set);
    if (wasOffline) this.broadcastPresence(userId);
    return s;
  }

  /** dropped = a conexão caiu (numa ligação, a outra pessoa espera um pouco ela voltar). */
  private unregister(s: Session, dropped = false) {
    if (!this.sessions.has(s.id)) return;
    this.leaveVoice(s.id, dropped);
    this.sessions.delete(s.id);
    const set = this.byUser.get(s.userId);
    set?.delete(s.id);
    if (!set?.size) {
      this.byUser.delete(s.userId);
      this.chosenStatus.delete(s.userId);
      this.broadcastPresence(s.userId);
    }
  }

  private heartbeat() {
    for (const s of this.sessions.values()) {
      if (!s.alive) {
        s.ws.terminate();
        continue;
      }
      s.alive = false;
      try {
        s.ws.ping();
      } catch {}
    }
  }

  private sendReady(s: Session) {
    const user = this.store.userById(s.userId)!;
    const servers = this.store.serversOf(s.userId);
    const users = this.store.usersSharingServersWith(s.userId);
    const serverIds = new Set(servers.map((x) => x.id));
    // canal fechado que a pessoa não enxerga: nem quem está na voz dele, nem a rádio
    const visible = new Set(servers.flatMap((x) => x.channels.map((ch) => ch.id)));
    const presence: Record<ID, PresenceStatus> = {};
    for (const u of users) presence[u.id] = this.presenceFor(u.id, s.userId);
    presence[s.userId] = this.presenceOf(s.userId);
    const dms = this.store.dmThreadsOf(s.userId);
    const myCalls = new Set(s.calls ? dms.map((t) => t.id) : []);
    this.send(s.ws, {
      t: 'ready',
      sessionId: s.id,
      user: toMe(user),
      servers,
      members: this.store.membersForUser(s.userId),
      users,
      presence,
      voice: [...this.voice.values()].filter((v) => visible.has(v.channelId) || myCalls.has(v.channelId)),
      ice: iceConfig(),
      music: this.radio.statesFor(serverIds).filter((m) => visible.has(m.channelId)),
      now: Date.now(),
      spotify: config.spotifyClientId ? { clientId: config.spotifyClientId, search: catalogAvailable() } : null,
      latestApp: this.latestApp,
      dms,
      // só fixados de canais que a pessoa ainda enxerga
      pins: this.store.pinsOf(s.userId).filter((id) => visible.has(id)),
      updatesChannel: config.updatesChannel && visible.has(config.updatesChannel) ? config.updatesChannel : null,
      blocked: this.store.blockedBy(s.userId),
      privacy: this.store.privacyOf(s.userId),
      openReports: isAdmin(user) ? this.store.openReports() : 0,
      gifs: config.klipyKey ? { key: config.klipyKey } : null,
    });
    if (s.calls) for (const ring of this.calls.ringingFor(s.userId)) this.send(s.ws, ring);
  }

  /** Só quem está NA sala de voz mexe na rádio dela. */
  private inVoiceChannel(userId: ID, channelId: ID) {
    for (const v of this.voice.values()) if (v.userId === userId && v.channelId === channelId) return v;
    return null;
  }

  /**
   * Quem acompanha um duelo: os dois jogadores e quem está na sala (só apps que
   * conhecem o jogo). Convite é só entre os dois; a sala vê a partida.
   */
  private toRoom(game: { players: ID[]; channelId: ID; phase: string }, event: ServerEvent, kind: 'rps' | 'chess' = 'rps') {
    const payload = JSON.stringify(event);
    const isEnd = event.t === 'rps.end' || event.t === 'chess.end';
    for (const s of this.sessions.values()) {
      if (!s[kind] || s.ws.readyState !== WebSocket.OPEN) continue;
      const player = game.players.includes(s.userId);
      // O fim vai para todas as janelas dos jogadores: quem saiu da sala também precisa saber.
      const here = this.voice.get(s.id)?.channelId === game.channelId;
      if (player ? here || isEnd : here && game.phase !== 'invite') s.ws.send(payload);
    }
  }

  /** A sala inteira vê a cobrinha: quem joga e quem assiste. */
  private toArena(channelId: ID, event: ServerEvent) {
    const payload = JSON.stringify(event);
    for (const s of this.sessions.values()) {
      if (s.snake && s.ws.readyState === WebSocket.OPEN && this.voice.get(s.id)?.channelId === channelId) s.ws.send(payload);
    }
  }

  // -------------------------------------------------- quadro de ideias ---
  private toBoard(channelId: ID, event: ServerEvent, exceptSession?: ID) {
    const payload = JSON.stringify(event);
    for (const s of this.sessions.values()) {
      if (s.board && s.id !== exceptSession && s.ws.readyState === WebSocket.OPEN && this.voice.get(s.id)?.channelId === channelId) s.ws.send(payload);
    }
  }
  private boardRule(channelId: ID) {
    const b = this.boards.get(channelId);
    if (b) this.toBoard(channelId, { t: 'board.rule', channelId, host: b.host, rule: b.rule, allowed: b.allowed });
  }

  private onBoard(s: Session, op: Extract<ClientOp, { op: `board.${string}` }>) {
    const at = this.voice.get(s.id);
    if (!at?.serverId || !s.board) return;
    const { channelId, serverId } = at;
    const fail = (message: string) => this.send(s.ws, { t: 'error', message });
    if (op.op === 'board.open') {
      if (!allow(`board-open:${s.userId}`, 5, 0.2)) return fail('Calma! Espere um pouquinho.');
      const opened = this.boards.start(serverId, channelId, s.userId);
      const event: ServerEvent = { t: 'board.state', board: this.boards.get(channelId)! };
      return opened ? this.toBoard(channelId, event) : this.send(s.ws, event);
    }
    if (!this.boards.get(channelId)) return;
    const boss = this.boards.isHost(channelId, s.userId) || hasPerm(this.store.permsOf(serverId, s.userId), 'manageChannels');
    switch (op.op) {
      case 'board.live':
      case 'board.add': {
        if (!this.boards.canDraw(channelId, s.userId, boss)) return;
        // muita coisa de uma vez: o rascunho se perde sem aviso, o traço pronto avisa
        if (!allow(`board:${s.userId}`, 60, 30)) return op.op === 'board.add' ? fail('Calma! Você está desenhando rápido demais.') : undefined;
        if (op.op === 'board.live') {
          const stroke = cleanStroke(op.stroke);
          if (stroke && stroke.tool !== 'text') this.toBoard(channelId, { t: 'board.live', channelId, stroke: { ...stroke, by: s.userId } }, s.id);
          return;
        }
        const stroke = this.boards.add(channelId, s.userId, op.stroke);
        if (stroke === 'full') return fail('A folha encheu. Apague alguma coisa para continuar.');
        if (stroke) this.toBoard(channelId, { t: 'board.add', channelId, stroke });
        return;
      }
      case 'board.erase': {
        if (!Array.isArray(op.ids) || op.ids.length > 200 || !this.boards.canDraw(channelId, s.userId, boss) || !allow(`board:${s.userId}`, 60, 30)) return;
        const ids = this.boards.erase(channelId, s.userId, boss, op.ids);
        if (ids.length) this.toBoard(channelId, { t: 'board.erase', channelId, ids });
        return;
      }
      case 'board.rule': {
        if (!boss || (op.rule !== 'all' && op.rule !== 'some') || !Array.isArray(op.allowed)) return;
        const here = new Set(this.roomUsers(channelId));
        this.boards.setRule(channelId, op.rule, op.allowed.filter((id) => here.has(id)));
        return this.boardRule(channelId);
      }
      case 'board.clear':
        if (!boss || !allow(`board-open:${s.userId}`, 5, 0.2)) return;
        this.boards.clear(channelId);
        return this.toBoard(channelId, { t: 'board.clear', channelId });
      case 'board.close':
        if (boss && this.boards.close(channelId)) this.toBoard(channelId, { t: 'board.end', channelId });
        return;
    }
  }

  // --------------------------------------------------- efeitos sonoros ---
  /** Toca um efeito para quem está na mesma sala (inclusive quem tocou: é assim que ele ouve). */
  private playBoardSound(s: Session, soundId: unknown) {
    const at = this.voice.get(s.id);
    if (!at?.serverId || typeof soundId !== 'string') return;
    const fail = (message: string) => this.send(s.ws, { t: 'error', message });
    if (!hasPerm(this.store.permsOf(at.serverId, s.userId), 'soundboard')) return fail('Seu cargo não deixa tocar efeitos sonoros.');
    if (!this.store.boardSound(at.serverId, soundId)) return fail('Esse som não existe mais.');
    // um a cada pouco, com uma pequena folga para apertar dois seguidos
    if (!allow(`soundboard:${s.userId}`, 3, 0.4)) return fail('Calma! Espere um pouquinho entre um som e outro.');
    const payload = JSON.stringify({ t: 'soundboard.play', channelId: at.channelId, soundId, userId: s.userId } satisfies ServerEvent);
    for (const other of this.sessions.values()) {
      if (other.ws.readyState === WebSocket.OPEN && this.voice.get(other.id)?.channelId === at.channelId) other.ws.send(payload);
    }
  }

  /** Quem está na sala, na ordem em que entrou. */
  private roomUsers(channelId: ID): ID[] {
    return [...this.voice.values()].filter((v) => v.channelId === channelId).sort((a, b) => a.joinedAt - b.joinedAt).map((v) => v.userId);
  }

  private leftBoard(v: VoiceState) {
    if (v.serverId && this.boards.left(v.channelId, v.userId, this.roomUsers(v.channelId)) === 'host') this.boardRule(v.channelId);
  }

  private enterSnake(s: Session) {
    const fail = (message: string) => this.send(s.ws, { t: 'error', message });
    const mine = this.voice.get(s.id);
    if (!mine?.serverId) return fail('Entre na sala de voz para jogar.');
    if (!allow(`snake:${s.userId}`, 8, 0.5)) return fail('Calma! Espere um pouquinho.');
    if (this.chess.busy(s.userId)) return fail('Termine a sua partida de xadrez antes de entrar na cobrinha.');
    if (this.rps.busy(s.userId)) return fail('Termine o pedra, papel e tesoura antes de entrar na cobrinha.');
    const err = this.snake.enter(mine.serverId, mine.channelId, s.userId);
    if (err === 'full') return fail(`A arena está cheia (${SNAKE.players} pessoas).`);
    if (err === 'playing') return fail('A partida já começou. Assista e entre na próxima.');
  }

  /** Estado de voz de alguém numa sala, se o app dessa pessoa sabe jogar. */
  private rpsSeat(userId: ID, channelId: ID) {
    const v = this.inVoiceChannel(userId, channelId);
    return v?.rps ? v : null;
  }

  private challenge(s: Session, to: ID, bestOf: unknown) {
    const fail = (message: string) => this.send(s.ws, { t: 'error', message });
    const mine = this.voice.get(s.id);
    if (!mine?.serverId) return fail('Entre na sala de voz para jogar.');
    if (typeof to !== 'string' || to === s.userId) return;
    if (!allow(`rps:${s.userId}`, 6, 0.2)) return fail('Calma! Muitos desafios de uma vez.');
    const name = this.store.userById(to)?.display_name ?? 'Essa pessoa';
    if (!this.inVoiceChannel(to, mine.channelId)) return fail(`${name} não está nesta sala.`);
    if (!this.rpsSeat(to, mine.channelId)) return fail(`O app de ${name} ainda não tem o jogo.`);
    // Quem foi bloqueado recebe a mesma resposta de quem só não pode agora: o bloqueio não aparece.
    if (this.cantInvite(s.userId, to)) return fail(`Não deu para desafiar ${name} agora.`);
    if (this.chess.busy(s.userId)) return fail('Termine a sua partida de xadrez antes de chamar outra pessoa.');
    if (this.chess.busy(to)) return fail(`${name} está jogando xadrez agora.`);
    if (this.snake.busy(s.userId)) return fail('Termine a cobrinha antes de chamar outra pessoa.');
    if (this.snake.busy(to)) return fail(`${name} está jogando cobrinha agora.`);
    const err = this.rps.challenge(mine.serverId, mine.channelId, s.userId, to, bestOf);
    if (err === 'me') return fail('Termine a sua partida antes de chamar outra pessoa.');
    if (err === 'busy') return fail(`${name} já está numa partida.`);
    if (err === 'cooldown') return fail(`${name} recusou agora há pouco. Espere um pouquinho.`);
  }

  private challengeChess(s: Session, to: ID, minutes: unknown) {
    const fail = (message: string) => this.send(s.ws, { t: 'error', message });
    const mine = this.voice.get(s.id);
    if (!mine?.serverId) return fail('Entre na sala de voz para jogar.');
    if (typeof to !== 'string' || to === s.userId) return;
    if (!allow(`chess:${s.userId}`, 6, 0.2)) return fail('Calma! Muitos convites de uma vez.');
    const name = this.store.userById(to)?.display_name ?? 'Essa pessoa';
    const seat = this.inVoiceChannel(to, mine.channelId);
    if (!seat) return fail(`${name} não está nesta sala.`);
    if (!seat.chess) return fail(`O app de ${name} ainda não tem o xadrez.`);
    if (this.cantInvite(s.userId, to)) return fail(`Não deu para chamar ${name} agora.`);
    if (this.rps.busy(s.userId)) return fail('Termine o pedra, papel e tesoura antes de chamar outra pessoa.');
    if (this.rps.busy(to)) return fail(`${name} está jogando pedra, papel e tesoura agora.`);
    if (this.snake.busy(s.userId)) return fail('Termine a cobrinha antes de chamar outra pessoa.');
    if (this.snake.busy(to)) return fail(`${name} está jogando cobrinha agora.`);
    const err = this.chess.challenge(mine.serverId, mine.channelId, s.userId, to, minutes);
    if (err === 'me') return fail('Termine a sua partida antes de chamar outra pessoa.');
    if (err === 'busy') return fail(`${name} já está numa partida.`);
    if (err === 'cooldown') return fail(`${name} recusou agora há pouco. Espere um pouquinho.`);
  }

  // ------------------------------------------------------- operações ------
  private onOp(s: Session, op: ClientOp) {
    switch (op.op) {
      case 'ping':
        return this.send(s.ws, { t: 'pong' });

      case 'presence': {
        if (!['online', 'idle', 'dnd'].includes(op.status)) return;
        this.chosenStatus.set(s.userId, op.status);
        this.store.setPushQuiet(s.tokenHash, op.status === 'dnd'); // vale também depois de fechar
        return this.broadcastPresence(s.userId);
      }

      case 'attention':
        s.here = op.here !== false;
        return;

      case 'typing': {
        // Conversa privada: avisa só a outra pessoa.
        const dm = this.store.dmThreadFor(op.channelId, s.userId);
        if (dm) {
          if (this.store.isBlocking(dm.userId, s.userId) || this.store.isBlocking(s.userId, dm.userId)) return;
          if (!this.isSeenBy(s.userId, dm.userId)) return; // "digitando" diria que estou no ar
          const last = s.lastTyping.get(dm.id) ?? 0;
          if (Date.now() - last < 2500) return;
          s.lastTyping.set(dm.id, Date.now());
          return this.toUser(dm.userId, { t: 'typing', channelId: dm.id, userId: s.userId });
        }
        const ch = this.store.channel(op.channelId);
        if (!ch || !this.store.canSee(ch, s.userId)) return;
        const last = s.lastTyping.get(ch.id) ?? 0;
        if (Date.now() - last < 2500) return;
        s.lastTyping.set(ch.id, Date.now());
        // só para quem enxerga o canal e me vê no ar
        const here = new Set(this.store.channelAudience(ch));
        return this.toUsers(this.viewersOf(s.userId).filter((id) => here.has(id)), { t: 'typing', channelId: ch.id, userId: s.userId }, s.id);
      }

      case 'voice.join': {
        const dm = s.calls && typeof op.channelId === 'string' ? this.store.dmThreadFor(op.channelId, s.userId) : null;
        return dm ? this.joinCall(s, dm, op.call) : this.joinVoice(s, op.channelId);
      }

      case 'call.decline':
        if (typeof op.threadId === 'string') this.calls.decline(op.threadId, s.userId);
        return;

      case 'voice.leave':
        return this.leaveVoice(s.id);

      case 'voice.update': {
        const v = this.voice.get(s.id);
        if (!v) return;
        v.muted = Boolean(op.muted);
        v.deafened = Boolean(op.deafened);
        v.camera = Boolean(op.camera);
        v.streaming = Boolean(op.streaming);
        return this.toVoice(v, { t: 'voice.state', state: v });
      }

      case 'voice.move':
        return this.moveVoice(s, op.sessionId, op.channelId);

      case 'rtc.signal': {
        const from = this.voice.get(s.id);
        const to = this.voice.get(op.to);
        // Só repassa entre duas pessoas que estão no MESMO canal de voz.
        if (!from || !to || from.channelId !== to.channelId) return;
        const target = this.sessions.get(op.to);
        if (target) this.send(target.ws, { t: 'rtc.signal', from: s.id, fromUser: s.userId, data: op.data });
        return;
      }

      case 'rtc.reset': {
        // A ligação entre duas pessoas travou em "conectando". O app de quem
        // pediu já jogou a dele fora; o outro lado tem que fazer o mesmo.
        const from = this.voice.get(s.id);
        const to = this.voice.get(op.to);
        if (!from || !to || op.to === s.id || from.channelId !== to.channelId) return;
        if (!allow(`rtc-reset:${s.id}`, 10, 0.5)) return;
        const target = this.sessions.get(op.to);
        if (!target) return;
        if (target.rtcReset) {
          this.send(target.ws, { t: 'rtc.signal', from: s.id, fromUser: s.userId, data: { kind: 'reset' } });
        } else {
          // App antigo não conhece o pedido: para ele, a pessoa saiu e voltou,
          // e ele refaz a conexão do zero (é o que sair e entrar resolvia).
          this.send(target.ws, { t: 'voice.leave', sessionId: s.id, userId: s.userId, channelId: from.channelId });
          this.send(target.ws, { t: 'voice.state', state: from });
        }
        return;
      }

      case 'music.add': {
        const v = this.inVoiceChannel(s.userId, op.channelId);
        if (!v?.serverId) return this.send(s.ws, { t: 'error', message: 'Entre na sala de voz para pôr música.' });
        if (!allow(`music:${s.userId}`, 10, 0.5)) return this.send(s.ws, { t: 'error', message: 'Calma! Muitas músicas de uma vez.' });
        const track = cleanTrack(op.track);
        if (!track) return this.send(s.ws, { t: 'error', message: 'Essa música não veio direito do Spotify.' });
        const err = this.radio.add(v.serverId, op.channelId, s.userId, track, Boolean(op.next));
        if (err) this.send(s.ws, { t: 'error', message: err });
        return;
      }

      case 'music.control': {
        const v = this.inVoiceChannel(s.userId, op.channelId);
        if (!v?.serverId) return this.send(s.ws, { t: 'error', message: 'Entre na sala de voz para controlar a rádio.' });
        if (!allow(`music-ctl:${s.userId}`, 20, 4)) return;
        const { op: _op, channelId: _ch, ...action } = op;
        const err = this.radio.control(v.serverId, op.channelId, s.userId, action);
        if (err) this.send(s.ws, { t: 'error', message: err });
        return;
      }

      case 'music.dj': {
        const v = this.inVoiceChannel(s.userId, op.channelId);
        if (!v?.serverId) return this.send(s.ws, { t: 'error', message: 'Entre na sala de voz para ser o DJ.' });
        if (!config.spotifyClientId) return this.send(s.ws, { t: 'error', message: 'Este servidor não tem o Spotify configurado.' });
        if (!allow(`music-dj:${s.userId}`, 6, 0.2)) return;
        const current = this.radio.get(op.channelId)?.dj ?? null;
        if (op.on) {
          // Um DJ por sala. Quem já é continua até sair ou desligar.
          if (current && current !== s.userId && this.inVoiceChannel(current, op.channelId)) {
            const name = this.store.userById(current)?.display_name ?? 'Alguém';
            return this.send(s.ws, { t: 'error', message: `${name} já é o DJ desta sala.` });
          }
          this.radio.setDj(v.serverId, op.channelId, s.userId, s.userId);
        } else if (current === s.userId) {
          this.radio.setDj(v.serverId, op.channelId, null, s.userId);
        }
        return;
      }

      case 'rps.challenge':
        return this.challenge(s, op.to, op.bestOf);

      // O resto só vale da janela que está na sala: o jogo confere quem é quem.
      case 'rps.answer':
        if (this.voice.has(s.id)) this.rps.answer(op.id, s.userId, Boolean(op.accept));
        return;

      case 'rps.pick':
        if (this.voice.has(s.id)) this.rps.pick(op.id, s.userId, op.move);
        return;

      case 'rps.again':
        if (this.voice.has(s.id)) this.rps.again(op.id, s.userId);
        return;

      case 'rps.quit':
        if (this.voice.has(s.id)) this.rps.quit(op.id, s.userId);
        return;

      case 'board.open':
      case 'board.close':
      case 'board.rule':
      case 'board.add':
      case 'board.live':
      case 'board.erase':
      case 'board.clear':
        return this.onBoard(s, op);

      case 'snake.enter':
        return this.enterSnake(s);

      case 'soundboard.play':
        return this.playBoardSound(s, op.soundId);

      case 'snake.start': {
        const at = this.voice.get(s.id);
        if (at && allow(`snake:${s.userId}`, 8, 0.5)) this.snake.start(at.channelId, s.userId);
        return;
      }

      case 'snake.turn': {
        const at = this.voice.get(s.id);
        if (at && allow(`snake-turn:${s.userId}`, 30, 20)) this.snake.turn(at.channelId, s.userId, op.dir);
        return;
      }

      case 'snake.quit':
        if (this.voice.has(s.id)) this.snake.leave(s.userId);
        return;

      case 'chess.challenge':
        return this.challengeChess(s, op.to, op.minutes);

      case 'chess.answer':
        if (this.voice.has(s.id)) this.chess.answer(op.id, s.userId, Boolean(op.accept));
        return;

      case 'chess.move':
        if (this.voice.has(s.id) && allow(`chess-move:${s.userId}`, 10, 4)) this.chess.move(op.id, s.userId, op.uci);
        return;

      case 'chess.resign':
        if (this.voice.has(s.id)) this.chess.resign(op.id, s.userId);
        return;

      case 'chess.draw':
        if (this.voice.has(s.id)) this.chess.draw(op.id, s.userId, Boolean(op.offer));
        return;

      case 'chess.again':
        if (this.voice.has(s.id)) this.chess.again(op.id, s.userId);
        return;

      case 'chess.quit':
        if (this.voice.has(s.id)) this.chess.quit(op.id, s.userId);
        return;
    }
  }

  private joinVoice(s: Session, channelId: ID) {
    const ch = this.store.channel(channelId);
    // sala fechada: a mesma resposta de uma que não existe
    if (!ch || ch.type !== 'voice' || !this.store.canSee(ch, s.userId)) return this.send(s.ws, { t: 'error', message: 'Esse canal de voz não existe.' });
    if (!hasPerm(this.store.permsOf(ch.serverId, s.userId), 'connect')) {
      return this.send(s.ws, { t: 'error', message: 'Seu cargo não deixa entrar nas salas de voz deste servidor.' });
    }

    const current = this.voice.get(s.id);
    if (current?.channelId === channelId) return;

    const occupants = [...this.voice.values()].filter((v) => v.channelId === channelId && v.userId !== s.userId);
    if (occupants.length >= LIMITS.voicePerChannel) {
      return this.send(s.ws, {
        t: 'error',
        message: `Esse canal está cheio (${LIMITS.voicePerChannel} pessoas). A malha ponto a ponto não aguenta mais que isso com qualidade.`,
      });
    }

    this.enterVoice(s, ch.serverId, channelId);
    // Chegou no meio de um duelo: acompanha a partida que está rolando.
    if (s.rps) for (const game of this.rps.playingIn(channelId)) this.send(s.ws, { t: 'rps.state', game });
    if (s.chess) for (const game of this.chess.playingIn(channelId)) this.send(s.ws, { t: 'chess.state', game });
    const arena = s.snake && this.snake.in(channelId);
    if (arena) this.send(s.ws, { t: 'snake.state', game: arena });
    const board = s.board && this.boards.get(channelId);
    if (board) this.send(s.ws, { t: 'board.state', board });
  }

  /** Sai de onde estava e entra (serverId '' = ligação no privado). */
  private enterVoice(s: Session, serverId: ID, channelId: ID) {
    this.leaveVoice(s.id);
    const state: VoiceState = {
      sessionId: s.id,
      userId: s.userId,
      serverId,
      channelId,
      muted: false,
      deafened: false,
      camera: false,
      streaming: false,
      joinedAt: Date.now(),
      // jogos são das salas dos servidores
      ...(s.rps && serverId ? { rps: true as const } : {}),
      ...(s.chess && serverId ? { chess: true as const } : {}),
      ...(s.snake && serverId ? { snake: true as const } : {}),
      ...(s.board && serverId ? { board: true as const } : {}),
    };
    // Registra a sessão nova ANTES de tirar as outras: senão a sala fica vazia
    // por um instante e a rádio dela seria apagada.
    this.voice.set(s.id, state);
    // A mesma conta em outra janela/PC sai da voz — uma voz por pessoa.
    for (const [sid, v] of this.voice) {
      if (v.userId === s.userId && sid !== s.id) {
        this.leaveVoice(sid);
        const other = this.sessions.get(sid);
        if (other) this.send(other.ws, { t: 'voice.kicked', reason: 'moved' });
      }
    }
    this.toVoice(state, { t: 'voice.state', state });
  }

  /** Ligar, atender ou voltar (depois de uma queda) para uma ligação no privado. */
  private joinCall(s: Session, dm: DmThread, how: unknown) {
    const refuse = (reason: CallEnd) => this.send(s.ws, { t: 'call.end', threadId: dm.id, reason });
    if (this.voice.get(s.id)?.channelId === dm.id) return;
    // Quem foi bloqueado recebe a mesma resposta de quem só não pode agora.
    if (this.store.isBlocking(s.userId, dm.userId) || this.store.isBlocking(dm.userId, s.userId)) return refuse('unavailable');
    const otherHere = Boolean(this.inVoiceChannel(dm.userId, dm.id));
    if (how === 'answer' && !otherHere) return refuse('cancelled'); // desistiu bem na hora
    const ring = how === 'ring' && !otherHere;
    if (ring) {
      if (!allow(`call:${s.userId}`, 6, 1 / 15)) {
        this.send(s.ws, { t: 'error', message: 'Muitas ligações seguidas. Espere um pouco.' });
        return refuse('unavailable');
      }
      const p = this.store.privacyOf(dm.userId);
      // Fora do alcance: igual a quem foi bloqueado, e sem deixar registro.
      if (!this.store.reaches(p.call, dm.userId, s.userId)) return refuse('unavailable');
      const apps = [...(this.byUser.get(dm.userId) ?? [])].map((sid) => this.sessions.get(sid));
      // com a Sintonia fechada, mas com aviso ligado no celular, toca lá: dá tempo de abrir e atender
      if (p.pausedUntil || (!apps.some((x) => x?.calls) && !this.push.reaches(dm.userId))) {
        // Fica o registro: ela vê que ligaram quando voltar.
        this.logCall(dm.id, s.userId, { answered: false, seconds: 0 });
        return refuse(apps.length && this.isSeenBy(dm.userId, s.userId) ? 'outdated' : 'offline');
      }
    }
    this.enterVoice(s, '', dm.id);
    if (!this.calls.has(dm.id)) {
      const until = this.calls.start(dm.id, s.userId, dm.userId, ring);
      if (until) this.push.ring(dm.id, s.userId, dm.userId, until);
    }
    this.calls.joined(dm.id);
  }

  /** O registro fica na conversa, como mensagem de quem ligou (o app antigo lê o texto). */
  private logCall(threadId: ID, from: ID, call: CallLog) {
    const t = this.store.dmThreadRow(threadId);
    const author = this.store.publicUser(from);
    if (!t || !author) return; // a conta foi apagada no meio
    const min = Math.max(1, Math.round(call.seconds / 60));
    const message = this.store.createDmMessage(threadId, from, call.answered ? `📞 Ligação de ${min} min` : '📞 Ligação perdida', { call });
    this.toUsers([t.user_a, t.user_b], { t: 'message.create', message, author });
    this.push.message(message, author);
    this.becameKnown(from, t.user_a === from ? t.user_b : t.user_a);
  }

  /** Bloqueou no meio da ligação: ela acaba ali. */
  endCallBetween(a: ID, b: ID) {
    const t = this.store.findDm(a, b);
    if (t) this.calls.end(t.id, 'ended');
  }

  /**
   * Arrastar alguém para outra sala. O servidor não mexe na mídia: ele confere
   * a permissão e manda o app da pessoa entrar na sala nova (ele sai da antiga,
   * entra na outra e a malha WebRTC se refaz sozinha).
   */
  private moveVoice(s: Session, sessionId: ID, channelId: ID) {
    const target = this.voice.get(sessionId);
    if (!target) return this.send(s.ws, { t: 'error', message: 'Essa pessoa já saiu da voz.' });
    const ch = this.store.channel(channelId);
    if (!ch || ch.type !== 'voice' || ch.serverId !== target.serverId || !this.store.canSee(ch, s.userId)) {
      return this.send(s.ws, { t: 'error', message: 'Só dá para mover para outra sala de voz do mesmo servidor.' });
    }
    if (target.channelId === ch.id) return;
    const self = target.userId === s.userId;
    if (!self && !hasPerm(this.store.permsOf(target.serverId, s.userId), 'moveMembers')) {
      return this.send(s.ws, { t: 'error', message: 'Seu cargo não deixa mover outras pessoas.' });
    }
    if (!this.store.canSee(ch, target.userId)) {
      const name = this.store.userById(target.userId)?.display_name ?? 'Essa pessoa';
      return this.send(s.ws, { t: 'error', message: `${name} não tem cargo para entrar em ${ch.name}.` });
    }
    if (!allow(`voice-move:${s.userId}`, 10, 1)) return;
    const occupants = [...this.voice.values()].filter((v) => v.channelId === ch.id && v.userId !== target.userId);
    if (occupants.length >= LIMITS.voicePerChannel) {
      return this.send(s.ws, { t: 'error', message: `${ch.name} está cheia (${LIMITS.voicePerChannel} pessoas).` });
    }
    const app = this.sessions.get(sessionId);
    if (app) this.send(app.ws, { t: 'voice.move', channelId: ch.id, by: s.userId });
  }

  leaveVoice(sessionId: ID, dropped = false) {
    const v = this.voice.get(sessionId);
    if (!v) return;
    this.voice.delete(sessionId);
    this.rps.leave(v.userId);
    this.chess.leave(v.userId);
    this.snake.leave(v.userId);
    this.leftBoard(v);
    this.toVoice(v, { t: 'voice.leave', sessionId, userId: v.userId, channelId: v.channelId });
    if (!v.serverId) return this.calls.left(v.channelId, v.userId, dropped);
    // Último a sair apaga a luz: a rádio da sala acaba junto.
    if (![...this.voice.values()].some((o) => o.channelId === v.channelId)) this.radio.clear(v.channelId);
    // O DJ saiu (ou foi para outra janela/PC, onde a captura não existe): sem DJ.
    else if (this.radio.get(v.channelId)?.dj === v.userId) this.radio.setDj(v.serverId, v.channelId, null, v.userId);
  }

  // ------------------------------------------- ganchos chamados pela API ---
  /** Alguém saiu ou foi removido de um servidor. */
  kickFromServerVoice(serverId: ID, userId: ID) {
    this.kickVoice((v) => v.serverId === serverId && v.userId === userId);
  }

  kickChannelVoice(channelId: ID) {
    this.kickVoice((v) => v.channelId === channelId);
  }

  private kickVoice(who: (v: VoiceState) => boolean) {
    for (const [sid, v] of [...this.voice]) {
      if (!who(v)) continue;
      this.leaveVoice(sid);
      const s = this.sessions.get(sid);
      if (s) this.send(s.ws, { t: 'voice.kicked', reason: 'removed' });
    }
  }

  /** Servidor apagado: o evento vai para quem ERA membro (lista capturada antes). */
  serverDeleted(serverId: ID, formerMembers: ID[]) {
    for (const [sid, v] of this.voice) {
      if (v.serverId === serverId) {
        this.voice.delete(sid);
        this.rps.leave(v.userId);
        this.chess.leave(v.userId);
        this.snake.leave(v.userId);
        this.leftBoard(v);
        const s = this.sessions.get(sid);
        if (s) this.send(s.ws, { t: 'voice.kicked', reason: 'removed' });
      }
    }
    this.radio.clearServer(serverId);
    this.toUsers(formerMembers, { t: 'server.delete', serverId });
  }

  /** Ao entrar num servidor novo, a pessoa precisa saber quem está online e em voz. */
  snapshotFor(serverId: ID, viewer: ID) {
    const users = this.store.usersOfServer(serverId);
    const presence: Record<ID, PresenceStatus> = {};
    for (const u of users) presence[u.id] = this.presenceFor(u.id, viewer);
    const visible = new Set(this.store.channelsFor(serverId, viewer).map((ch) => ch.id));
    const voice = [...this.voice.values()].filter((v) => v.serverId === serverId && visible.has(v.channelId));
    return { presence, voice };
  }

  closeAllFor(userId: ID, reason = 'signed-out') {
    for (const sid of [...(this.byUser.get(userId) ?? [])]) {
      const s = this.sessions.get(sid);
      if (!s) continue;
      s.ws.close(4003, reason);
      // Sai da voz e da presença já, sem esperar o navegador confirmar.
      this.unregister(s);
    }
  }

  /** Avisa quem cuida das denúncias quantas estão esperando. */
  notifyAdmins() {
    const open = this.store.openReports();
    for (const name of config.adminUsers) {
      const u = this.store.userByUsername(name);
      if (u) this.toUser(u.id, { t: 'reports.update', open });
    }
  }

  get stats() {
    return { sessions: this.sessions.size, users: this.byUser.size, inVoice: this.voice.size };
  }
}
