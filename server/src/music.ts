// ============================================================================
// Rádio da sala de voz — a fila compartilhada de músicas do Spotify.
//
// O servidor é o "relógio" da rádio: guarda a fila, qual faixa está tocando e
// desde quando. Cada app calcula a posição a partir disso e manda o Spotify da
// própria pessoa tocar a mesma coisa. Quando a faixa acaba, o servidor avança
// sozinho (respeitando o repetir), então todo mundo troca junto.
//
// Se a sala tem DJ, só o Spotify dele toca — e o som vai pela chamada. O
// servidor só guarda QUEM é o DJ; a regra de "o DJ saiu da sala, acabou o DJ"
// fica no hub, que sabe quem está em cada sala.
//
// Vive só em memória, como a voz: esvaziou a sala, a rádio some.
// ============================================================================

import { MUSIC_LIMITS, type ID, type MusicAction, type MusicState, type QueueItem, type RepeatMode, type Track } from '../../shared/protocol.ts';
import { newId } from './ids.ts';

interface Room {
  state: MusicState;
  timer: ReturnType<typeof setTimeout> | null;
}

export type MusicEmit = (state: MusicState, by: ID | undefined, did: string) => void;

const URI = /^spotify:track:[A-Za-z0-9]{22}$/;
const IMAGE = /^https:\/\/i\.scdn\.co\/image\/[A-Za-z0-9]+$/;

/** A faixa vem do app (que buscou no Spotify); o servidor só confere o formato. */
export function cleanTrack(raw: unknown): Track | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const uri = str(t.uri, 40);
  const name = str(t.name, 200);
  const duration = Number(t.durationMs);
  if (!URI.test(uri) || !name || !Number.isInteger(duration) || duration < 1000 || duration > 3_600_000) return null;
  const image = typeof t.image === 'string' && IMAGE.test(t.image) ? t.image : null;
  return { uri, name, artists: str(t.artists, 300), album: str(t.album, 200), image, durationMs: duration };
}

export class Radio {
  private rooms = new Map<ID, Room>();
  private emit: MusicEmit;
  private onClear: (serverId: ID, channelId: ID) => void;

  constructor(emit: MusicEmit, onClear: (serverId: ID, channelId: ID) => void) {
    this.emit = emit;
    this.onClear = onClear;
  }

  /** Todas as rádios dos servidores dados (para o "ready"). */
  statesFor(serverIds: Set<ID>): MusicState[] {
    return [...this.rooms.values()].map((r) => r.state).filter((s) => serverIds.has(s.serverId));
  }

  get(channelId: ID): MusicState | null {
    return this.rooms.get(channelId)?.state ?? null;
  }

  // ------------------------------------------------------------ tempo ----
  private position(s: MusicState, now = Date.now()) {
    if (s.index < 0) return 0;
    const pos = s.playing ? s.positionMs + (now - s.at) : s.positionMs;
    return Math.max(0, Math.min(pos, s.queue[s.index]?.durationMs ?? 0));
  }

  private schedule(room: Room) {
    if (room.timer) clearTimeout(room.timer);
    room.timer = null;
    const s = room.state;
    const current = s.queue[s.index];
    if (!s.playing || !current) return;
    const left = current.durationMs - this.position(s);
    // Uma folguinha para o Spotify de todo mundo terminar a faixa antes de trocar.
    room.timer = setTimeout(() => this.ended(room), Math.max(0, left) + 400);
    room.timer.unref?.();
  }

  private start(s: MusicState, index: number, positionMs = 0) {
    s.index = index;
    s.positionMs = positionMs;
    s.at = Date.now();
    s.playing = index >= 0;
  }

  private stop(s: MusicState) {
    s.index = -1;
    s.positionMs = 0;
    s.at = Date.now();
    s.playing = false;
  }

  private ended(room: Room) {
    const s = room.state;
    if (s.repeat === 'one') this.start(s, s.index);
    else if (s.index + 1 < s.queue.length) this.start(s, s.index + 1);
    else if (s.repeat === 'all' && s.queue.length) this.start(s, 0);
    else this.stop(s);
    this.commit(room, undefined, 'auto');
  }

  private commit(room: Room, by: ID | undefined, did: string) {
    this.schedule(room);
    this.emit(room.state, by, did);
  }

  private room(serverId: ID, channelId: ID): Room {
    let room = this.rooms.get(channelId);
    if (!room) {
      room = {
        state: { channelId, serverId, queue: [], index: -1, playing: false, positionMs: 0, at: Date.now(), repeat: 'off', dj: null },
        timer: null,
      };
      this.rooms.set(channelId, room);
    }
    return room;
  }

  // ---------------------------------------------------------- comandos ---
  /** Devolve uma mensagem de erro para a pessoa, ou null se deu certo. */
  add(serverId: ID, channelId: ID, userId: ID, track: Track, next = false): string | null {
    const room = this.room(serverId, channelId);
    const s = room.state;
    if (s.queue.length >= MUSIC_LIMITS.queueMax) {
      // Abre espaço jogando fora o que já tocou.
      const played = Math.max(0, s.index);
      if (played === 0) return `A fila já tem ${MUSIC_LIMITS.queueMax} músicas.`;
      const drop = Math.min(played, s.queue.length - MUSIC_LIMITS.queueMax + 1);
      s.queue.splice(0, drop);
      s.index -= drop;
    }
    const item: QueueItem = { ...track, qid: newId(), addedBy: userId };
    const idle = s.index < 0;
    if (next && !idle) s.queue.splice(s.index + 1, 0, item);
    else s.queue.push(item);
    // Rádio parada (ou fila acabou): a música nova começa na hora.
    if (idle) this.start(s, s.queue.indexOf(item));
    this.commit(room, userId, next ? 'add-next' : 'add');
    return null;
  }

  control(serverId: ID, channelId: ID, userId: ID, a: MusicAction): string | null {
    const room = this.rooms.get(channelId);
    if (!room || room.state.serverId !== serverId) return a.action === 'clear' ? null : 'A fila está vazia.';
    const s = room.state;
    const now = Date.now();
    const find = (qid: unknown) => s.queue.findIndex((q) => q.qid === qid);

    switch (a.action) {
      case 'play':
        if (!s.queue.length) return 'A fila está vazia.';
        if (s.index < 0) this.start(s, 0);
        else if (!s.playing) {
          s.at = now;
          s.playing = true;
        }
        break;
      case 'pause':
        if (!s.playing) return null;
        s.positionMs = this.position(s, now);
        s.at = now;
        s.playing = false;
        break;
      case 'next':
        if (s.index < 0) return null;
        if (s.index + 1 < s.queue.length) this.start(s, s.index + 1);
        else if (s.repeat === 'all') this.start(s, 0);
        else this.stop(s);
        break;
      case 'prev':
        if (s.index < 0) {
          if (!s.queue.length) return null;
          this.start(s, s.queue.length - 1);
        } else if (this.position(s, now) > 3000 || s.index === 0) this.start(s, s.index);
        else this.start(s, s.index - 1);
        break;
      case 'seek': {
        const cur = s.queue[s.index];
        if (!cur) return null;
        s.positionMs = Math.max(0, Math.min(Number(a.positionMs) || 0, cur.durationMs - 500));
        s.at = now;
        break;
      }
      case 'jump': {
        const i = find(a.qid);
        if (i < 0) return null;
        this.start(s, i);
        break;
      }
      case 'remove': {
        const i = find(a.qid);
        if (i < 0) return null;
        s.queue.splice(i, 1);
        if (i < s.index) s.index--;
        else if (i === s.index) {
          // Tirou a que estava tocando: segue para a próxima (que agora ocupa o mesmo lugar).
          if (s.index < s.queue.length) this.start(s, s.index);
          else if (s.repeat === 'all' && s.queue.length) this.start(s, 0);
          else this.stop(s);
        }
        break;
      }
      case 'move': {
        const i = find(a.qid);
        if (i < 0) return null;
        const to = Math.max(0, Math.min(Math.trunc(Number(a.to) || 0), s.queue.length - 1));
        const current = s.queue[s.index];
        const [item] = s.queue.splice(i, 1);
        s.queue.splice(to, 0, item);
        if (current) s.index = s.queue.indexOf(current);
        break;
      }
      case 'repeat':
        if (!(['off', 'all', 'one'] as RepeatMode[]).includes(a.repeat)) return null;
        s.repeat = a.repeat;
        break;
      case 'clear':
        s.queue = [];
        this.stop(s);
        break;
      default:
        return null;
    }
    this.commit(room, userId, a.action);
    return null;
  }

  /** Troca o DJ da sala (null = volta cada um a ouvir no próprio Spotify). */
  setDj(serverId: ID, channelId: ID, dj: ID | null, by: ID) {
    if (!dj && !this.rooms.has(channelId)) return;
    const room = this.room(serverId, channelId);
    if (room.state.dj === dj) return;
    room.state.dj = dj;
    this.commit(room, by, dj ? 'dj-on' : 'dj-off');
  }

  /** A sala esvaziou (ou o canal sumiu): a rádio acaba. */
  clear(channelId: ID) {
    const room = this.rooms.get(channelId);
    if (!room) return;
    if (room.timer) clearTimeout(room.timer);
    this.rooms.delete(channelId);
    this.onClear(room.state.serverId, channelId);
  }

  clearServer(serverId: ID) {
    for (const [channelId, room] of this.rooms) if (room.state.serverId === serverId) this.clear(channelId);
  }
}
