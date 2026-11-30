// ============================================================================
// Contrato entre o app (src/) e o servidor (server/).
// Só tipos e constantes — importado pelos dois lados.
// ============================================================================

export type ID = string;

export const LIMITS = {
  usernameMin: 3,
  usernameMax: 24,
  displayNameMax: 32,
  passwordMin: 8,
  serverNameMax: 48,
  channelNameMax: 32,
  topicMax: 160,
  messageMax: 2000,
  bioMax: 190,
  statusTextMax: 60,
  imageBytesMax: 96 * 1024,
  serversPerUser: 50,
  channelsPerServer: 60,
  voicePerChannel: 8,
} as const;

/** Cores de destaque que a pessoa pode escolher. Quentes e frias, nada neon. */
export const ACCENTS = [
  '#FFB020', // âmbar
  '#F2784B', // tijolo
  '#E5484D', // sinal
  '#D6409F', // magenta
  '#8E7CF0', // lavanda
  '#4C8DF6', // cobalto
  '#2FB7C4', // petróleo
  '#3DDC97', // fósforo
  '#9BC53D', // musgo
  '#C9B68C', // areia
] as const;

/**
 * Cores do portal de cada pessoa — é dele que ela "sai" quando entra numa
 * sala de voz. Verde portal é o padrão.
 */
export const PORTAL_COLORS = [
  '#8BE04E', // verde portal
  '#45D4C8', // ciano
  '#4C8DF6', // azul
  '#8E7CF0', // roxo
  '#D6409F', // magenta
  '#E5484D', // vermelho
  '#F2784B', // laranja
  '#FFB020', // âmbar
] as const;
export const DEFAULT_PORTAL_COLOR = PORTAL_COLORS[0];

export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'offline';
export type ChannelType = 'text' | 'voice';
export type Role = 'owner' | 'admin' | 'member';

export interface PublicUser {
  id: ID;
  username: string;
  displayName: string;
  accent: string;
  avatar: string | null;
  bio: string;
  /** Recado curto ao lado do nome ("jogando CS", "de volta às 22h"). Vazio = nenhum. */
  statusText: string;
  /** Cor do portal de onde a pessoa sai ao entrar numa sala de voz (PORTAL_COLORS). */
  portalColor: string;
  createdAt: number;
}

export type Me = PublicUser;

export interface Channel {
  id: ID;
  serverId: ID;
  name: string;
  type: ChannelType;
  topic: string;
  position: number;
  lastMessageId: ID | null;
}

export interface Server {
  id: ID;
  name: string;
  ownerId: ID;
  accent: string;
  icon: string | null;
  createdAt: number;
  channels: Channel[];
  role: Role;
}

export interface Member {
  serverId: ID;
  userId: ID;
  role: Role;
  joinedAt: number;
}

export interface Message {
  id: ID;
  channelId: ID;
  authorId: ID;
  content: string;
  createdAt: number;
  editedAt: number | null;
}

export interface Invite {
  code: string;
  serverId: ID;
  uses: number;
  maxUses: number | null;
  expiresAt: number | null;
}

export interface InvitePreview {
  code: string;
  server: { id: ID; name: string; accent: string; icon: string | null; memberCount: number };
  alreadyMember: boolean;
}

export interface VoiceState {
  sessionId: ID;
  userId: ID;
  serverId: ID;
  channelId: ID;
  muted: boolean;
  deafened: boolean;
  camera: boolean;
  streaming: boolean;
  joinedAt: number;
}

// ------------------------------------------------------------- rádio -----
// Música na sala de voz: a FILA é compartilhada (vive no servidor do Elo). O
// SOM sai de um destes dois jeitos:
//   · ouvir junto → cada pessoa com Premium ouve no próprio Spotify,
//     sincronizado (o app manda o Spotify dela tocar a mesma faixa);
//   · DJ          → o Spotify de UMA pessoa toca a fila e o app dela manda só
//     o som do Spotify pela chamada, numa trilha própria. Quem não tem
//     Premium (nem Spotify) ouve assim.

export type RepeatMode = 'off' | 'all' | 'one';

export interface Track {
  /** spotify:track:<22 caracteres> */
  uri: string;
  name: string;
  artists: string;
  album: string;
  image: string | null;
  durationMs: number;
}

export interface QueueItem extends Track {
  qid: ID;
  addedBy: ID;
}

export interface MusicState {
  channelId: ID;
  serverId: ID;
  queue: QueueItem[];
  /** posição na fila do que está tocando; -1 = nada */
  index: number;
  playing: boolean;
  /** posição da faixa no instante `at` (relógio do servidor) */
  positionMs: number;
  at: number;
  repeat: RepeatMode;
  /** quem é o DJ (o som vem pela chamada); null = cada um ouve no próprio Spotify */
  dj: ID | null;
}

export type MusicAction =
  | { action: 'play' }
  | { action: 'pause' }
  | { action: 'next' }
  | { action: 'prev' }
  | { action: 'seek'; positionMs: number }
  | { action: 'jump'; qid: ID }
  | { action: 'remove'; qid: ID }
  | { action: 'move'; qid: ID; to: number }
  | { action: 'repeat'; repeat: RepeatMode }
  | { action: 'clear' };

export const MUSIC_LIMITS = { queueMax: 100 } as const;

export interface IceConfig {
  iceServers: { urls: string | string[]; username?: string; credential?: string }[];
}

// ---------------------------------------------------------------- REST -----

export interface AuthResponse {
  token: string;
  user: Me;
}

export interface ApiError {
  error: string;
  message: string;
  field?: string;
}

// --------------------------------------------------------- WebSocket -------

/** O que o app manda para o servidor. */
export type ClientOp =
  | { op: 'auth'; token: string }
  | { op: 'ping' }
  | { op: 'presence'; status: Exclude<PresenceStatus, 'offline'> }
  | { op: 'typing'; channelId: ID }
  | { op: 'voice.join'; channelId: ID }
  | { op: 'voice.leave' }
  | { op: 'voice.update'; muted: boolean; deafened: boolean; camera: boolean; streaming: boolean }
  /** Mover alguém (ou eu mesmo, em outra janela) para outra sala de voz do mesmo servidor. */
  | { op: 'voice.move'; sessionId: ID; channelId: ID }
  | { op: 'rtc.signal'; to: ID; data: RtcSignal }
  | { op: 'music.add'; channelId: ID; track: Track; next?: boolean }
  | ({ op: 'music.control'; channelId: ID } & MusicAction)
  | { op: 'music.dj'; channelId: ID; on: boolean };

/** Mensagens de sinalização WebRTC — o servidor só repassa. */
export type RtcSignal =
  | { kind: 'description'; description: { type: 'offer' | 'answer' | 'pranswer' | 'rollback'; sdp?: string } }
  | { kind: 'candidate'; candidate: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null } }
  | { kind: 'media'; voice: string | null; screen: string | null; radio?: string | null };

/** O que o servidor manda para o app. */
export type ServerEvent =
  | {
      t: 'ready';
      sessionId: ID;
      user: Me;
      servers: Server[];
      members: Member[];
      users: PublicUser[];
      presence: Record<ID, PresenceStatus>;
      voice: VoiceState[];
      ice: IceConfig;
      music: MusicState[];
      /** relógio do servidor, para alinhar a posição das músicas */
      now: number;
      /**
       * client id público do app do Spotify (null = rádio desligada neste servidor).
       * search: o servidor busca no catálogo (quem só põe música não precisa conectar).
       */
      spotify: { clientId: string; search: boolean } | null;
      /** versão do app publicada em /updates (null = nenhuma) */
      latestApp: string | null;
    }
  | { t: 'pong' }
  | { t: 'error'; message: string }
  | { t: 'message.create'; message: Message; author: PublicUser }
  | { t: 'message.update'; message: Message }
  | { t: 'message.delete'; channelId: ID; id: ID }
  | { t: 'typing'; channelId: ID; userId: ID }
  | { t: 'channel.create'; channel: Channel }
  | { t: 'channel.update'; channel: Channel }
  | { t: 'channel.delete'; serverId: ID; channelId: ID }
  | { t: 'server.create'; server: Server; members: Member[]; users: PublicUser[] }
  | { t: 'server.update'; server: Omit<Server, 'channels' | 'role'> }
  | { t: 'server.delete'; serverId: ID }
  | { t: 'member.add'; member: Member; user: PublicUser }
  | { t: 'member.update'; member: Member }
  | { t: 'member.remove'; serverId: ID; userId: ID }
  | { t: 'user.update'; user: PublicUser }
  | { t: 'presence'; userId: ID; status: PresenceStatus }
  | { t: 'voice.state'; state: VoiceState }
  | { t: 'voice.leave'; sessionId: ID; userId: ID; channelId: ID }
  | { t: 'voice.kicked'; reason: 'moved' | 'removed' }
  /** Alguém (dono/admin) me arrastou para outra sala: o app entra nela. */
  | { t: 'voice.move'; channelId: ID; by: ID }
  | { t: 'rtc.signal'; from: ID; fromUser: ID; data: RtcSignal }
  | { t: 'music.state'; state: MusicState; now: number; by?: ID; did?: string }
  | { t: 'music.clear'; channelId: ID }
  | { t: 'app.update'; version: string };
