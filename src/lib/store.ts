import { create } from 'zustand';
import type {
  Channel,
  ID,
  IceConfig,
  Me,
  Member,
  Message,
  MusicState,
  PresenceStatus,
  PublicUser,
  Server,
  ServerEvent,
  VoiceState,
} from '../../shared/protocol.ts';

export type ServerMeta = Omit<Server, 'channels'>;

/**
 * Mensagem como a interface guarda. `pending`: mandada por mim e ainda sem
 * resposta do servidor (aparece na hora, meio apagada). `key`: chave estável
 * de renderização — a otimista e a confirmada são o mesmo item na tela.
 */
export type ChatMessage = Message & { pending?: boolean; key?: string };

export interface ChannelHistory {
  items: ChatMessage[];
  hasMore: boolean;
  loading: boolean;
  loaded: boolean;
}

export type View = { kind: 'home' } | { kind: 'server'; serverId: ID; channelId: ID | null };

export type Modal =
  | { kind: 'create-server' }
  | { kind: 'join-server'; code?: string }
  | { kind: 'invite'; serverId: ID }
  | { kind: 'create-channel'; serverId: ID; type: 'text' | 'voice' }
  | { kind: 'edit-channel'; channelId: ID }
  | { kind: 'server-settings'; serverId: ID; tab?: 'overview' | 'members' }
  | { kind: 'go-live' }
  | { kind: 'profile'; userId: ID }
  | { kind: 'confirm'; title: string; body: string; confirm: string; danger?: boolean; onConfirm: () => unknown };

export type SettingsSection = 'account' | 'voice' | 'stream' | 'overlay' | 'notifications' | 'appearance' | 'keys' | 'connection';

export interface Toast {
  id: number;
  kind: 'info' | 'error' | 'ok';
  text: string;
  leaving?: boolean;
}

export interface ContextMenuState {
  x: number;
  y: number;
  kind: 'user' | 'message' | 'channel' | 'server';
  id: ID;
  serverId?: ID;
  /** Aberto por um botão (cai abaixo dele) em vez do clique direito. */
  anchored?: boolean;
}

export type Connection = 'idle' | 'connecting' | 'ready' | 'reconnecting';

interface State {
  serverUrl: string;
  token: string | null;
  me: Me | null;
  sessionId: ID | null;
  connection: Connection;
  ice: IceConfig;

  servers: Record<ID, ServerMeta>;
  serverOrder: ID[];
  channels: Record<ID, Channel>;
  members: Record<ID, Record<ID, Member>>;
  users: Record<ID, PublicUser>;
  presence: Record<ID, PresenceStatus>;
  history: Record<ID, ChannelHistory>;
  typing: Record<ID, Record<ID, number>>;
  voice: Record<ID, VoiceState>;
  lastRead: Record<ID, ID>;
  /** rádio de cada sala de voz (channelId → estado) */
  music: Record<ID, MusicState>;
  /** relógio do servidor − relógio daqui (ms) */
  clockOffset: number;
  spotifyClientId: string | null;
  /** o servidor busca no catálogo do Spotify (quem só põe música não precisa conectar) */
  spotifySearch: boolean;
  /** versão do app publicada no servidor */
  latestApp: string | null;
  radioOpen: boolean;
  /** Chat da sala de voz aberto ao lado do palco (divide o espaço com a rádio). */
  voiceChatOpen: boolean;

  view: View;
  lastChannel: Record<ID, ID>;
  modal: Modal | null;
  settingsOpen: SettingsSection | null;
  memberList: boolean;
  toasts: Toast[];
  menu: ContextMenuState | null;
  /** Mensagem sendo editada (só uma por vez, em qualquer canal). */
  editing: ID | null;
}

const LS_SESSION = 'elo:session';
const LS_READ = 'elo:read';
const LS_UI = 'elo:ui';

function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

function defaultServerUrl() {
  const env = import.meta.env.VITE_DEFAULT_SERVER as string | undefined;
  if (env) return env;
  // Servido pelo próprio servidor do Elo (versão web): mesmo endereço.
  // Em dev quem serve é o Vite (qualquer porta), então a API fica no :3000.
  if (location.protocol.startsWith('http') && !import.meta.env.DEV) return location.origin;
  return 'http://localhost:3000';
}

const savedSession = loadJSON<{ serverUrl: string; token: string | null }>(LS_SESSION, {
  serverUrl: defaultServerUrl(),
  token: null,
});
const savedUi = loadJSON<{ lastChannel: Record<ID, ID>; memberList: boolean; lastServer: ID | null; radioOpen: boolean; voiceChatOpen: boolean }>(LS_UI, {
  lastChannel: {},
  memberList: true,
  lastServer: null,
  radioOpen: true,
  voiceChatOpen: false,
});

export const useStore = create<State>(() => ({
  serverUrl: savedSession.serverUrl,
  token: savedSession.token,
  me: null,
  sessionId: null,
  connection: 'idle',
  ice: { iceServers: [] },

  servers: {},
  serverOrder: [],
  channels: {},
  members: {},
  users: {},
  presence: {},
  history: {},
  typing: {},
  voice: {},
  lastRead: loadJSON<Record<ID, ID>>(LS_READ, {}),
  music: {},
  clockOffset: 0,
  spotifyClientId: null,
  spotifySearch: false,
  latestApp: null,
  radioOpen: savedUi.radioOpen,
  voiceChatOpen: savedUi.voiceChatOpen,

  view: { kind: 'home' },
  lastChannel: savedUi.lastChannel,
  modal: null,
  settingsOpen: null,
  memberList: savedUi.memberList,
  toasts: [],
  menu: null,
  editing: null,
}));

export const get = () => useStore.getState();
const set = useStore.setState;

// Persistência leve: só o que precisa sobreviver a reiniciar o app.
useStore.subscribe((s, prev) => {
  if (s.token !== prev.token || s.serverUrl !== prev.serverUrl) {
    localStorage.setItem(LS_SESSION, JSON.stringify({ serverUrl: s.serverUrl, token: s.token }));
  }
  if (s.lastRead !== prev.lastRead) localStorage.setItem(LS_READ, JSON.stringify(s.lastRead));
  if (s.lastChannel !== prev.lastChannel || s.memberList !== prev.memberList || s.view !== prev.view || s.radioOpen !== prev.radioOpen || s.voiceChatOpen !== prev.voiceChatOpen) {
    const lastServer = s.view.kind === 'server' ? s.view.serverId : null;
    localStorage.setItem(
      LS_UI,
      JSON.stringify({ lastChannel: s.lastChannel, memberList: s.memberList, lastServer, radioOpen: s.radioOpen, voiceChatOpen: s.voiceChatOpen }),
    );
  }
});

export const rememberedServer = () => savedUi.lastServer;

// ------------------------------------------------------------- seletores --
export function channelsOf(state: State, serverId: ID): Channel[] {
  return Object.values(state.channels)
    .filter((c) => c.serverId === serverId)
    .sort((a, b) => (a.type === b.type ? a.position - b.position || a.id.localeCompare(b.id) : a.type === 'text' ? -1 : 1));
}

export function voiceIn(state: State, channelId: ID): VoiceState[] {
  return Object.values(state.voice)
    .filter((v) => v.channelId === channelId)
    .sort((a, b) => a.joinedAt - b.joinedAt);
}

export function isUnread(state: State, channel: Channel): boolean {
  // Vale para canal de voz também: o chat da sala conta como mensagem nova.
  if (!channel.lastMessageId) return false;
  const read = state.lastRead[channel.id];
  return !read || channel.lastMessageId > read;
}

/** Posição atual (ms) da faixa tocando, no relógio do servidor. */
export function musicPosition(m: MusicState, clockOffset: number, now = Date.now()): number {
  const cur = m.queue[m.index];
  if (!cur) return 0;
  const pos = m.playing ? m.positionMs + (now + clockOffset - m.at) : m.positionMs;
  return Math.max(0, Math.min(pos, cur.durationMs));
}

export function displayName(state: State, userId: ID): string {
  return state.users[userId]?.displayName || 'alguém';
}

// ---------------------------------------------------------------- ações --
let toastSeq = 0;
export function toast(text: string, kind: Toast['kind'] = 'info') {
  // A mesma mensagem duas vezes seguidas só substitui a que já está na tela.
  const same = get().toasts.find((t) => t.text === text && !t.leaving);
  if (same) dismissToast(same.id);
  const id = ++toastSeq;
  set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, text }] }));
  setTimeout(() => dismissToast(id), kind === 'error' ? 6000 : 3500);
}

export function dismissToast(id: number) {
  if (!get().toasts.some((t) => t.id === id && !t.leaving)) return;
  set((s) => ({ toasts: s.toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t)) }));
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 200);
}

export function openModal(modal: Modal | null) {
  set({ modal, menu: null });
}

export function openMenu(menu: ContextMenuState | null) {
  set({ menu });
}

export function markRead(channelId: ID) {
  const ch = get().channels[channelId];
  if (!ch?.lastMessageId) return;
  if (get().lastRead[channelId] === ch.lastMessageId) return;
  set((s) => ({ lastRead: { ...s.lastRead, [channelId]: ch.lastMessageId! } }));
}

export function goHome() {
  set({ view: { kind: 'home' } });
}

export function openServer(serverId: ID) {
  const s = get();
  const channels = channelsOf(s, serverId);
  const remembered = s.lastChannel[serverId];
  const target =
    (remembered && s.channels[remembered] && s.channels[remembered].type === 'text' && remembered) ||
    channels.find((c) => c.type === 'text')?.id ||
    null;
  if (target) rememberUnread(target);
  set({ view: { kind: 'server', serverId, channelId: target } });
  if (target) markRead(target);
}

// Onde a pessoa tinha parado de ler, capturado ANTES de marcar como lido —
// é o que desenha a linha "novas" no chat.
const unreadMarkers = new Map<ID, ID>();
function rememberUnread(channelId: ID) {
  const s = get();
  const ch = s.channels[channelId];
  const read = s.lastRead[channelId];
  if (ch && read && isUnread(s, ch)) unreadMarkers.set(channelId, read);
  else unreadMarkers.delete(channelId);
}
export function takeUnreadMarker(channelId: ID): ID | null {
  const id = unreadMarkers.get(channelId) ?? null;
  unreadMarkers.delete(channelId);
  return id;
}

export function openChannel(channelId: ID) {
  const ch = get().channels[channelId];
  if (!ch) return;
  rememberUnread(channelId);
  set((s) => ({
    view: { kind: 'server', serverId: ch.serverId, channelId },
    lastChannel: ch.type === 'text' ? { ...s.lastChannel, [ch.serverId]: channelId } : s.lastChannel,
  }));
  // Abrir a sala de voz não é "ler o chat dela": só conta se o painel estiver aberto.
  if (ch.type === 'text' || get().voiceChatOpen) markRead(channelId);
}

/** Abre/fecha o chat da sala. A rádio e o chat dividem a mesma coluna: um fecha o outro. */
export function setVoiceChat(open: boolean) {
  set(open ? { voiceChatOpen: true, radioOpen: false } : { voiceChatOpen: false });
}

/** Mesma regra para a rádio. */
export function setRadioPanel(open: boolean) {
  set(open ? { radioOpen: true, voiceChatOpen: false } : { radioOpen: false });
}

export function signOutLocal() {
  set({
    token: null,
    me: null,
    sessionId: null,
    connection: 'idle',
    servers: {},
    serverOrder: [],
    channels: {},
    members: {},
    users: {},
    presence: {},
    history: {},
    typing: {},
    voice: {},
    music: {},
    view: { kind: 'home' },
    modal: null,
    settingsOpen: null,
    menu: null,
  });
}

// ------------------------------------------------------ eventos do servidor
type Listener = (event: ServerEvent) => void;
const listeners = new Set<Listener>();
/** Outros módulos (voz, sons, notificações) escutam os mesmos eventos. */
export function onServerEvent(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function addServer(server: Server, members: Member[], users: PublicUser[]) {
  const { channels, ...meta } = server;
  set((s) => {
    const chanMap = { ...s.channels };
    for (const c of channels) chanMap[c.id] = c;
    const memberMap: Record<ID, Member> = {};
    for (const m of members) memberMap[m.userId] = m;
    const userMap = { ...s.users };
    for (const u of users) userMap[u.id] = u;
    return {
      servers: { ...s.servers, [server.id]: meta },
      serverOrder: s.serverOrder.includes(server.id) ? s.serverOrder : [...s.serverOrder, server.id],
      channels: chanMap,
      members: { ...s.members, [server.id]: memberMap },
      users: userMap,
    };
  });
}

function removeServer(serverId: ID) {
  set((s) => {
    const servers = { ...s.servers };
    delete servers[serverId];
    const members = { ...s.members };
    delete members[serverId];
    const channels = Object.fromEntries(Object.entries(s.channels).filter(([, c]) => c.serverId !== serverId));
    const voice = Object.fromEntries(Object.entries(s.voice).filter(([, v]) => v.serverId !== serverId));
    const view = s.view.kind === 'server' && s.view.serverId === serverId ? ({ kind: 'home' } as View) : s.view;
    return { servers, members, channels, voice, view, serverOrder: s.serverOrder.filter((id) => id !== serverId) };
  });
}

const byId = (a: ChatMessage, b: ChatMessage) => (a.id < b.id ? -1 : 1);

function upsertMessage(m: Message, replaceLocalId?: ID) {
  set((s) => {
    const h = s.history[m.channelId];
    const ch = s.channels[m.channelId];
    const channels = ch && (!ch.lastMessageId || m.id > ch.lastMessageId) ? { ...s.channels, [ch.id]: { ...ch, lastMessageId: m.id } } : s.channels;
    if (!h) return { channels };
    let items = h.items;
    const idx = items.findIndex((x) => x.id === m.id);
    if (idx >= 0) {
      items = items.map((x, i) => (i === idx ? { ...m, key: x.key } : x));
      if (replaceLocalId) items = items.filter((x) => x.id !== replaceLocalId);
    } else {
      // Minha mensagem otimista vira a confirmada com a mesma chave de tela —
      // chegue antes a resposta HTTP ou o evento do WebSocket.
      const local = replaceLocalId
        ? items.find((x) => x.id === replaceLocalId)
        : items.find((x) => x.pending && x.authorId === m.authorId && x.content === m.content);
      const confirmed: ChatMessage = local ? { ...m, key: local.key ?? local.id } : m;
      items = [...items.filter((x) => x !== local), confirmed].sort(byId);
    }
    return { channels, history: { ...s.history, [m.channelId]: { ...h, items } } };
  });
}

/** Mensagem que acabei de mandar, antes de o servidor confirmar. */
export function addLocalMessage(m: ChatMessage) {
  set((s) => {
    const h = s.history[m.channelId];
    if (!h) return {};
    return { history: { ...s.history, [m.channelId]: { ...h, items: [...h.items, m].sort(byId) } } };
  });
}

export function confirmLocalMessage(localId: ID, m: Message) {
  upsertMessage(m, localId);
}

export function dropLocalMessage(channelId: ID, localId: ID) {
  set((s) => {
    const h = s.history[channelId];
    if (!h) return {};
    return { history: { ...s.history, [channelId]: { ...h, items: h.items.filter((x) => x.id !== localId) } } };
  });
}

export function applyEvent(e: ServerEvent) {
  switch (e.t) {
    case 'ready': {
      const servers: Record<ID, ServerMeta> = {};
      const channels: Record<ID, Channel> = {};
      for (const srv of e.servers) {
        const { channels: list, ...meta } = srv;
        servers[srv.id] = meta;
        for (const c of list) channels[c.id] = c;
      }
      const members: Record<ID, Record<ID, Member>> = {};
      for (const m of e.members) (members[m.serverId] ??= {})[m.userId] = m;
      const users: Record<ID, PublicUser> = { [e.user.id]: e.user };
      for (const u of e.users) users[u.id] = u;
      const voice: Record<ID, VoiceState> = {};
      for (const v of e.voice) voice[v.sessionId] = v;
      const music: Record<ID, MusicState> = {};
      for (const m of e.music ?? []) music[m.channelId] = m;
      const prevView = get().view;
      set({
        me: e.user,
        sessionId: e.sessionId,
        connection: 'ready',
        ice: e.ice,
        servers,
        serverOrder: e.servers.map((s) => s.id),
        channels,
        members,
        users,
        presence: e.presence,
        voice,
        music,
        clockOffset: typeof e.now === 'number' ? e.now - Date.now() : 0,
        spotifyClientId: e.spotify?.clientId ?? null,
        spotifySearch: Boolean(e.spotify?.search),
        latestApp: e.latestApp ?? null,
        typing: {},
        // histórico já carregado pode ter furos depois de uma queda: recarrega.
        history: {},
        view: prevView.kind === 'server' && !servers[prevView.serverId] ? { kind: 'home' } : prevView,
      });
      break;
    }
    case 'message.create':
      set((s) => ({ users: { ...s.users, [e.author.id]: e.author } }));
      upsertMessage(e.message);
      clearTyping(e.message.channelId, e.message.authorId);
      break;
    case 'message.update':
      upsertMessage(e.message);
      break;
    case 'message.delete':
      set((s) => {
        const h = s.history[e.channelId];
        if (!h) return {};
        return { history: { ...s.history, [e.channelId]: { ...h, items: h.items.filter((m) => m.id !== e.id) } } };
      });
      break;
    case 'typing': {
      const expires = Date.now() + 6000;
      set((s) => ({ typing: { ...s.typing, [e.channelId]: { ...s.typing[e.channelId], [e.userId]: expires } } }));
      setTimeout(() => {
        const t = get().typing[e.channelId]?.[e.userId];
        if (t && t <= Date.now()) clearTyping(e.channelId, e.userId);
      }, 6100);
      break;
    }
    case 'channel.create':
    case 'channel.update':
      set((s) => ({ channels: { ...s.channels, [e.channel.id]: { ...s.channels[e.channel.id], ...e.channel } } }));
      break;
    case 'channel.delete':
      set((s) => {
        const channels = { ...s.channels };
        delete channels[e.channelId];
        const view =
          s.view.kind === 'server' && s.view.channelId === e.channelId
            ? ({ kind: 'server', serverId: e.serverId, channelId: null } as View)
            : s.view;
        return { channels, view };
      });
      if (get().view.kind === 'server' && (get().view as any).channelId === null) openServer(e.serverId);
      break;
    case 'server.create':
      addServer(e.server, e.members, e.users);
      break;
    case 'server.update':
      set((s) => ({ servers: { ...s.servers, [e.server.id]: { ...s.servers[e.server.id], ...e.server } } }));
      break;
    case 'server.delete':
      removeServer(e.serverId);
      break;
    case 'member.add':
      set((s) => ({
        users: { ...s.users, [e.user.id]: e.user },
        members: { ...s.members, [e.member.serverId]: { ...s.members[e.member.serverId], [e.member.userId]: e.member } },
      }));
      break;
    case 'member.update':
      set((s) => {
        const servers =
          e.member.userId === s.me?.id && s.servers[e.member.serverId]
            ? { ...s.servers, [e.member.serverId]: { ...s.servers[e.member.serverId], role: e.member.role } }
            : s.servers;
        return {
          servers,
          members: { ...s.members, [e.member.serverId]: { ...s.members[e.member.serverId], [e.member.userId]: e.member } },
        };
      });
      break;
    case 'member.remove':
      if (e.userId === get().me?.id) {
        removeServer(e.serverId);
      } else {
        set((s) => {
          const m = { ...s.members[e.serverId] };
          delete m[e.userId];
          return { members: { ...s.members, [e.serverId]: m } };
        });
      }
      break;
    case 'user.update':
      set((s) => ({
        users: { ...s.users, [e.user.id]: e.user },
        me: s.me && s.me.id === e.user.id ? { ...s.me, ...e.user } : s.me,
      }));
      break;
    case 'presence':
      set((s) => ({ presence: { ...s.presence, [e.userId]: e.status } }));
      break;
    case 'voice.state':
      set((s) => ({ voice: { ...s.voice, [e.state.sessionId]: e.state } }));
      break;
    case 'voice.leave':
      set((s) => {
        const voice = { ...s.voice };
        delete voice[e.sessionId];
        return { voice };
      });
      break;
    case 'music.state':
      set((s) => ({ music: { ...s.music, [e.state.channelId]: e.state }, clockOffset: e.now - Date.now() }));
      break;
    case 'music.clear':
      set((s) => {
        const music = { ...s.music };
        delete music[e.channelId];
        return { music };
      });
      break;
    case 'app.update':
      set({ latestApp: e.version });
      break;
    case 'error':
      toast(e.message, 'error');
      break;
  }
  for (const fn of listeners) fn(e);
}

function clearTyping(channelId: ID, userId: ID) {
  set((s) => {
    const t = s.typing[channelId];
    if (!t || !(userId in t)) return {};
    const next = { ...t };
    delete next[userId];
    return { typing: { ...s.typing, [channelId]: next } };
  });
}

export function setHistory(channelId: ID, patch: Partial<ChannelHistory>) {
  set((s) => {
    const prev: ChannelHistory = s.history[channelId] ?? { items: [], hasMore: true, loading: false, loaded: false };
    return { history: { ...s.history, [channelId]: { ...prev, ...patch } } };
  });
}

export { set as setState };
