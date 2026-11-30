import { create } from 'zustand';
import type {
  Channel,
  ID,
  IceConfig,
  Me,
  Member,
  Message,
  PresenceStatus,
  PublicUser,
  Server,
  ServerEvent,
  VoiceState,
} from '../../shared/protocol.ts';

export type ServerMeta = Omit<Server, 'channels'>;

export interface ChannelHistory {
  items: Message[];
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

export type SettingsSection = 'account' | 'voice' | 'stream' | 'notifications' | 'appearance' | 'keys' | 'connection';

export interface Toast {
  id: number;
  kind: 'info' | 'error' | 'ok';
  text: string;
}

export interface ContextMenuState {
  x: number;
  y: number;
  kind: 'user' | 'message' | 'channel' | 'server';
  id: ID;
  serverId?: ID;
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

  view: View;
  lastChannel: Record<ID, ID>;
  modal: Modal | null;
  settingsOpen: SettingsSection | null;
  memberList: boolean;
  toasts: Toast[];
  menu: ContextMenuState | null;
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
const savedUi = loadJSON<{ lastChannel: Record<ID, ID>; memberList: boolean; lastServer: ID | null }>(LS_UI, {
  lastChannel: {},
  memberList: true,
  lastServer: null,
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

  view: { kind: 'home' },
  lastChannel: savedUi.lastChannel,
  modal: null,
  settingsOpen: null,
  memberList: savedUi.memberList,
  toasts: [],
  menu: null,
}));

export const get = () => useStore.getState();
const set = useStore.setState;

// Persistência leve: só o que precisa sobreviver a reiniciar o app.
useStore.subscribe((s, prev) => {
  if (s.token !== prev.token || s.serverUrl !== prev.serverUrl) {
    localStorage.setItem(LS_SESSION, JSON.stringify({ serverUrl: s.serverUrl, token: s.token }));
  }
  if (s.lastRead !== prev.lastRead) localStorage.setItem(LS_READ, JSON.stringify(s.lastRead));
  if (s.lastChannel !== prev.lastChannel || s.memberList !== prev.memberList || s.view !== prev.view) {
    const lastServer = s.view.kind === 'server' ? s.view.serverId : null;
    localStorage.setItem(LS_UI, JSON.stringify({ lastChannel: s.lastChannel, memberList: s.memberList, lastServer }));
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
  if (channel.type !== 'text' || !channel.lastMessageId) return false;
  const read = state.lastRead[channel.id];
  return !read || channel.lastMessageId > read;
}

export function displayName(state: State, userId: ID): string {
  return state.users[userId]?.displayName || 'alguém';
}

// ---------------------------------------------------------------- ações --
let toastSeq = 0;
export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = ++toastSeq;
  set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, text }] }));
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? 6000 : 3500);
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
  set({ view: { kind: 'server', serverId, channelId: target } });
  if (target) markRead(target);
}

export function openChannel(channelId: ID) {
  const ch = get().channels[channelId];
  if (!ch) return;
  set((s) => ({
    view: { kind: 'server', serverId: ch.serverId, channelId },
    lastChannel: ch.type === 'text' ? { ...s.lastChannel, [ch.serverId]: channelId } : s.lastChannel,
  }));
  markRead(channelId);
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

function upsertMessage(m: Message) {
  set((s) => {
    const h = s.history[m.channelId];
    const ch = s.channels[m.channelId];
    const channels = ch && (!ch.lastMessageId || m.id > ch.lastMessageId) ? { ...s.channels, [ch.id]: { ...ch, lastMessageId: m.id } } : s.channels;
    if (!h) return { channels };
    const idx = h.items.findIndex((x) => x.id === m.id);
    const items = idx >= 0 ? h.items.map((x, i) => (i === idx ? m : x)) : [...h.items, m].sort((a, b) => (a.id < b.id ? -1 : 1));
    return { channels, history: { ...s.history, [m.channelId]: { ...h, items } } };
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
