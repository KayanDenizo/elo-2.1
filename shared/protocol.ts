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
}

export interface Me extends PublicUser {
  createdAt: number;
}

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
  | { op: 'rtc.signal'; to: ID; data: RtcSignal };

/** Mensagens de sinalização WebRTC — o servidor só repassa. */
export type RtcSignal =
  | { kind: 'description'; description: { type: 'offer' | 'answer' | 'pranswer' | 'rollback'; sdp?: string } }
  | { kind: 'candidate'; candidate: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null } }
  | { kind: 'media'; voice: string | null; screen: string | null };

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
  | { t: 'rtc.signal'; from: ID; fromUser: ID; data: RtcSignal };
