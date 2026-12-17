import { create } from 'zustand';
import { LIMITS, OPEN_PRIVACY } from '../../shared/protocol.ts';
import type {
  Crop,
  Channel,
  ChannelType,
  ChessGame,
  ChessRecord,
  DmThread,
  ID,
  IceConfig,
  Me,
  Member,
  Message,
  MusicState,
  PresenceStatus,
  Privacy,
  PublicUser,
  ReplyRef,
  ReportKind,
  RpsGame,
  Server,
  ServerEvent,
  Task,
  VoiceState,
} from '../../shared/protocol.ts';
import { mentionsUser } from '../../shared/perms.ts';
import { isPhone } from './device.ts';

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
  /** estou lendo um pedaço antigo: faltam as mais novas depois dele */
  detached?: boolean;
  /** muda quando entra um pedaço da conversa de uma vez (esse não ganha animação) */
  batch?: number;
}

/** Mensagem que estou respondendo num canal ou conversa. */
export interface Replying {
  ref: ReplyRef;
  /** avisar quem escreveu */
  ping: boolean;
}

export type View = { kind: 'home' } | { kind: 'server'; serverId: ID; channelId: ID | null } | { kind: 'dm'; threadId: ID };

/** Imagem aberta em tela cheia (clique numa imagem do chat). */
export interface LightboxState {
  src: string;
  name: string;
  width: number;
  height: number;
}

export type Modal =
  | { kind: 'create-server' }
  | { kind: 'new-dm' }
  | { kind: 'join-server'; code?: string }
  | { kind: 'invite'; serverId: ID }
  | { kind: 'create-channel'; serverId: ID; type: ChannelType }
  | { kind: 'edit-channel'; channelId: ID }
  | { kind: 'server-settings'; serverId: ID; tab?: 'overview' | 'roles' | 'members' | 'bans' | 'sounds' | 'mate' | 'rpg'; roleId?: ID }
  /** swap: já está ao vivo e vai trocar o que transmite, sem parar */
  | { kind: 'go-live'; swap?: boolean }
  | { kind: 'profile'; userId: ID }
  | { kind: 'report'; what: ReportKind; id: ID }
  | { kind: 'ban'; serverId: ID; userId: ID }
  | { kind: 'nick'; serverId: ID; userId: ID }
  | { kind: 'recovery'; code: string }
  | { kind: 'new-recovery' }
  | { kind: 'delete-account' }
  | { kind: 'whats-new'; releases: string[] }
  /** xadrez fora da sala: contra o robô, ou rever partidas */
  | { kind: 'chess'; tab?: 'bot' | 'games' | 'academy'; replay?: ChessRecord }
  | { kind: 'confirm'; title: string; body: string; confirm: string; danger?: boolean; onConfirm: () => unknown }
  | { kind: 'poll'; channelId: ID; question?: string; options?: string[] }
  | {
      kind: 'crop';
      image: { url: string; width: number; height: number; animated: boolean };
      shape: 'avatar' | 'banner';
      initial?: Crop;
      onDone: (crop: Crop) => unknown;
    };

export type SettingsSection = 'account' | 'security' | 'privacy' | 'moderation' | 'voice' | 'stream' | 'overlay' | 'notifications' | 'appearance' | 'accessibility' | 'keys' | 'connection';

export interface Toast {
  id: number;
  kind: 'info' | 'error' | 'ok';
  text: string;
  leaving?: boolean;
}

export interface ContextMenuState {
  x: number;
  y: number;
  /** role: quem tem o cargo (clicar numa @menção de cargo) */
  kind: 'user' | 'message' | 'channel' | 'server' | 'role';
  id: ID;
  serverId?: ID;
  /** Aberto por um botão (cai abaixo dele) em vez do clique direito. */
  anchored?: boolean;
  /** Aberto de dentro do cartão de perfil: não repete o que já está nele. */
  fromCard?: boolean;
}

export type Connection = 'idle' | 'connecting' | 'ready' | 'reconnecting';

/** Uma ligação que está chamando: quem ligou e até quando (hora do servidor). */
export interface RingingCall {
  from: ID;
  until: number;
}

export interface State {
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
  /** o que estou respondendo em cada conversa (fica guardado ao trocar de canal) */
  replying: Record<ID, Replying>;
  /** rolar até esta mensagem e acender ela */
  jump: { channelId: ID; id: ID } | null;
  /** atalhos que outro programa já pegou: não valem com a Sintonia atrás */
  busyKeys: string[];
  typing: Record<ID, Record<ID, number>>;
  voice: Record<ID, VoiceState>;
  lastRead: Record<ID, ID>;
  /** mensagens que me chamaram e eu ainda não li (canal → ids) */
  pings: Record<ID, ID[]>;
  /** conversas privadas (DmThread.id → conversa) */
  dms: Record<ID, DmThread>;
  /** canais fixados no topo da lista, na ordem da pessoa (dá para arrastar) */
  pins: ID[];
  /** o canal de novidades da Sintonia (aparece com outra cor na lista) */
  updatesChannel: ID | null;
  /** quem eu bloqueei */
  blocked: ID[];
  /** quem pode me ver e me chamar, e a pausa */
  privacy: Privacy;
  /** denúncias esperando resposta (só para quem cuida do serviço) */
  openReports: number;
  lightbox: LightboxState | null;
  /** rádio de cada sala de voz (channelId → estado) */
  music: Record<ID, MusicState>;
  /** partidas de pedra, papel e tesoura da minha sala de voz */
  rps: Record<ID, RpsGame>;
  /** partidas de xadrez da minha sala de voz */
  chess: Record<ID, ChessGame>;
  /** tarefas de cada lista já aberta (channelId → tarefas) */
  tasks: Record<ID, Task[]>;
  /** relógio do servidor − relógio daqui (ms) */
  clockOffset: number;
  spotifyClientId: string | null;
  /** o servidor busca no catálogo do Spotify (quem só põe música não precisa conectar) */
  spotifySearch: boolean;
  /** versão do app publicada no servidor */
  latestApp: string | null;
  /** busca de GIFs ligada neste servidor (a chave do serviço) */
  gifs: { key: string } | null;
  /** ligações no privado chamando agora (minhas e para mim), pela conversa */
  calls: Record<ID, RingingCall>;
  radioOpen: boolean;
  /** Chat da sala de voz aberto ao lado do palco (divide o espaço com a rádio). */
  voiceChatOpen: boolean;

  view: View;
  lastChannel: Record<ID, ID>;
  modal: Modal | null;
  settingsOpen: SettingsSection | null;
  /** Celular: configurações abertas na lista de páginas, e não numa delas. */
  settingsList: boolean;
  memberList: boolean;
  /** Membros como gaveta, nas telas em que a coluna não cabe ao lado. */
  membersOpen: boolean;
  toasts: Toast[];
  menu: ContextMenuState | null;
  /** Mensagem sendo editada (só uma por vez, em qualquer canal). */
  editing: ID | null;
}

const LS_SESSION = 'elo:session';
const LS_READ = 'elo:read';
const LS_PINGS = 'elo:pings';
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
  replying: {},
  jump: null,
  busyKeys: [],
  typing: {},
  voice: {},
  lastRead: loadJSON<Record<ID, ID>>(LS_READ, {}),
  pings: loadJSON<Record<ID, ID[]>>(LS_PINGS, {}),
  dms: {},
  pins: [],
  updatesChannel: null,
  blocked: [],
  privacy: OPEN_PRIVACY,
  openReports: 0,
  lightbox: null,
  music: {},
  rps: {},
  chess: {},
  tasks: {},
  clockOffset: 0,
  spotifyClientId: null,
  spotifySearch: false,
  latestApp: null,
  gifs: null,
  calls: {},
  radioOpen: savedUi.radioOpen,
  voiceChatOpen: savedUi.voiceChatOpen,

  view: { kind: 'home' },
  lastChannel: savedUi.lastChannel,
  modal: null,
  settingsOpen: null,
  settingsList: false,
  memberList: savedUi.memberList,
  membersOpen: false,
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
  if (s.pings !== prev.pings) localStorage.setItem(LS_PINGS, JSON.stringify(s.pings));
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
    // texto e lista de tarefas dividem a mesma seção (e a mesma ordem); voz vem depois
    .sort((a, b) => ((a.type === 'voice') === (b.type === 'voice') ? a.position - b.position || a.id.localeCompare(b.id) : a.type === 'voice' ? 1 : -1));
}

/** A conversa privada em que eu estou em ligação agora (a "sala" é a conversa). */
export function callThread(state: State): DmThread | null {
  const mine = state.sessionId ? state.voice[state.sessionId] : null;
  return (mine && !mine.serverId && state.dms[mine.channelId]) || null;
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

// ------------------------------------------------------------ menções --
/** A mensagem me chama? (sem `mentions`, mensagem antiga: o @meu-nome no texto) */
export function pingsMe(state: State, m: Pick<Message, 'channelId' | 'authorId' | 'content' | 'mentions'>): boolean {
  const me = state.me;
  if (!me || m.authorId === me.id || state.blocked.includes(m.authorId)) return false;
  const ch = state.channels[m.channelId];
  if (!ch) return false;
  if (m.mentions) return mentionsUser(m.mentions, me.id, state.members[ch.serverId]?.[me.id]?.roles ?? []);
  return new RegExp(`(^|[^\\w@])@${me.username.replace(/\./g, '\\.')}(?![\\w])`, 'i').test(m.content);
}

/** Quantas vezes me chamaram neste canal desde a última leitura. */
export function pingCount(state: State, channelId: ID): number {
  const list = state.pings[channelId];
  if (!list?.length) return 0;
  const read = state.lastRead[channelId];
  return read ? list.filter((id) => id > read).length : list.length;
}

/** Soma do servidor inteiro (para o selo na barra de servidores). */
export function serverPingCount(state: State, serverId: ID): number {
  let n = 0;
  for (const id of Object.keys(state.pings)) if (state.channels[id]?.serverId === serverId) n += pingCount(state, id);
  return n;
}

/** Anota ou desanota a mensagem como "me chamou". */
function trackPing(m: Message) {
  const s = get();
  const list = s.pings[m.channelId] ?? [];
  const has = list.includes(m.id);
  const read = s.lastRead[m.channelId];
  const want = pingsMe(s, m) && (!read || m.id > read);
  if (want === has) return;
  const next = want ? [...list, m.id].sort().slice(-99) : list.filter((id) => id !== m.id);
  set((st) => ({ pings: { ...st.pings, [m.channelId]: next } }));
}

function dropPing(channelId: ID, id: ID) {
  const list = get().pings[channelId];
  if (!list?.includes(id)) return;
  set((s) => ({ pings: { ...s.pings, [channelId]: list.filter((x) => x !== id) } }));
}

/** Posição atual (ms) da faixa tocando, no relógio do servidor. */
export function musicPosition(m: MusicState, clockOffset: number, now = Date.now()): number {
  const cur = m.queue[m.index];
  if (!cur) return 0;
  const pos = m.playing ? m.positionMs + (now + clockOffset - m.at) : m.positionMs;
  return Math.max(0, Math.min(pos, cur.durationMs));
}

/** Como a pessoa aparece: o apelido dela neste servidor ou, sem apelido, o nome. */
export function nameOf(state: State, userId: ID | null | undefined, serverId?: ID | null, fallback = 'alguém'): string {
  if (!userId) return fallback;
  return (serverId && state.members[serverId]?.[userId]?.nick) || state.users[userId]?.displayName || fallback;
}

/** O mesmo, na sala de voz em que eu estou agora (jogos, rádio, avisos da sala). */
export function roomName(state: State, userId: ID | null | undefined, fallback = 'alguém'): string {
  return nameOf(state, userId, state.sessionId ? state.voice[state.sessionId]?.serverId : null, fallback);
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

/** Último id de mensagem de um canal OU de uma conversa privada. */
function lastMessageOf(s: State, id: ID): ID | null {
  return s.channels[id]?.lastMessageId ?? s.dms[id]?.lastMessageId ?? null;
}

export function markRead(channelId: ID) {
  const last = lastMessageOf(get(), channelId);
  if (!last) return;
  if (get().lastRead[channelId] === last && !get().pings[channelId]) return;
  set((s) => {
    const pings = { ...s.pings };
    delete pings[channelId];
    return { lastRead: { ...s.lastRead, [channelId]: last }, pings };
  });
}

/** Conversa privada com mensagem que eu ainda não li. Mandar mensagem marca como lida. */
export function isDmUnread(state: State, thread: DmThread): boolean {
  if (!thread.lastMessageId || state.blocked.includes(thread.userId)) return false;
  const read = state.lastRead[thread.id];
  return !read || thread.lastMessageId > read;
}

/** Conversas da mais recente para a mais antiga. */
export function dmList(state: State): DmThread[] {
  return Object.values(state.dms).sort((a, b) => ((b.lastMessageId ?? b.id) > (a.lastMessageId ?? a.id) ? 1 : -1));
}

export function openDm(threadId: ID) {
  if (!get().dms[threadId]) return;
  rememberUnread(threadId);
  set({ view: { kind: 'dm', threadId } });
  markRead(threadId);
}

/** Responder esta mensagem (null = desistir). */
export function setReplying(channelId: ID, replying: Replying | null) {
  set((s) => {
    const next = { ...s.replying };
    if (replying) next[channelId] = replying;
    else delete next[channelId];
    return { replying: next };
  });
}

export function openLightbox(lightbox: LightboxState | null) {
  set({ lightbox });
}

export function goHome() {
  set({ view: { kind: 'home' } });
}

/** No celular, uma tela por vez: tem conversa (ou sala) aberta por cima da lista? */
export const inPage = (view: View) => view.kind === 'dm' || (view.kind === 'server' && view.channelId !== null);

/** Da conversa de volta para a lista de onde ela saiu. */
export function goBack() {
  const { view } = get();
  if (view.kind === 'dm') set({ view: { kind: 'home' } });
  else if (view.kind === 'server') set({ view: { ...view, channelId: null } });
  set({ voiceChatOpen: false, radioOpen: false, membersOpen: false });
}

/** Sem dizer qual página: no celular, abre na lista delas. */
export function openSettings(section?: SettingsSection) {
  set({ settingsOpen: section ?? 'account', settingsList: !section && isPhone() });
}

export function openServer(serverId: ID) {
  const s = get();
  // No celular o servidor abre na lista de canais: nada foi lido ainda.
  if (isPhone()) return set({ view: { kind: 'server', serverId, channelId: null } });
  const channels = channelsOf(s, serverId);
  const remembered = s.lastChannel[serverId];
  const target =
    (remembered && s.channels[remembered] && s.channels[remembered].type !== 'voice' && remembered) ||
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
  const dm = s.dms[channelId];
  const read = s.lastRead[channelId];
  if (read && ((ch && isUnread(s, ch)) || (dm && isDmUnread(s, dm)))) unreadMarkers.set(channelId, read);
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
    lastChannel: ch.type !== 'voice' ? { ...s.lastChannel, [ch.serverId]: channelId } : s.lastChannel,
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
    replying: {},
    jump: null,
    typing: {},
    voice: {},
    music: {},
    rps: {},
    chess: {},
    tasks: {},
    gifs: null,
    calls: {},
    dms: {},
    pins: [],
    updatesChannel: null,
    blocked: [],
    privacy: OPEN_PRIVACY,
    openReports: 0,
    lightbox: null,
    view: { kind: 'home' },
    modal: null,
    settingsOpen: null,
    membersOpen: false,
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

/** A pessoa apagou a conta: some tudo que era dela nesta janela. */
function removeUser(userId: ID) {
  set((s) => {
    const users = { ...s.users };
    delete users[userId];
    const presence = { ...s.presence };
    delete presence[userId];
    const members = Object.fromEntries(
      Object.entries(s.members).map(([sid, list]) => {
        if (!list[userId]) return [sid, list];
        const rest = { ...list };
        delete rest[userId];
        return [sid, rest];
      }),
    );
    const gone = new Set(Object.values(s.dms).filter((t) => t.userId === userId).map((t) => t.id));
    const dms = Object.fromEntries(Object.entries(s.dms).filter(([id]) => !gone.has(id)));
    const history = Object.fromEntries(
      Object.entries(s.history)
        .filter(([id]) => !gone.has(id))
        .map(([id, h]) => [id, h.items.some((m) => m.authorId === userId) ? { ...h, items: h.items.filter((m) => m.authorId !== userId) } : h]),
    );
    const view: View = s.view.kind === 'dm' && gone.has(s.view.threadId) ? { kind: 'home' } : s.view;
    const modal = s.modal && 'userId' in s.modal && s.modal.userId === userId ? null : s.modal;
    return { users, presence, members, dms, history, view, modal, blocked: s.blocked.filter((id) => id !== userId) };
  });
}

const byId = (a: ChatMessage, b: ChatMessage) => (a.id < b.id ? -1 : 1);

function upsertMessage(m: Message, replaceLocalId?: ID) {
  set((s) => {
    const h = s.history[m.channelId];
    const ch = s.channels[m.channelId];
    const channels = ch && (!ch.lastMessageId || m.id > ch.lastMessageId) ? { ...s.channels, [ch.id]: { ...ch, lastMessageId: m.id } } : s.channels;
    const dm = s.dms[m.channelId];
    const dms = dm && (!dm.lastMessageId || m.id > dm.lastMessageId) ? { ...s.dms, [dm.id]: { ...dm, lastMessageId: m.id } } : s.dms;
    if (!h) return { channels, dms };
    let items = h.items;
    const idx = items.findIndex((x) => x.id === m.id);
    // quem respondeu esta mostra o texto novo
    if (m.editedAt) items = items.map((x) => (x.reply?.id === m.id ? { ...x, reply: { ...x.reply, text: m.content.slice(0, LIMITS.replySnippet) } } : x));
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
      // lendo lá atrás: a nova entra quando a pessoa voltar ao fim
      if (h.detached && !local) return { channels, dms };
      items = [...items.filter((x) => x !== local), confirmed].sort(byId);
    }
    return { channels, dms, history: { ...s.history, [m.channelId]: { ...h, items } } };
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

/** conversas cuja ligação foi recusada agora há pouco (o registro vem logo atrás) */
const declined = new Set<ID>();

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
      const dms: Record<ID, DmThread> = {};
      for (const t of e.dms ?? []) dms[t.id] = t;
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
        // caí da sala: a partida acabou junto
        rps: {},
        chess: {},
        clockOffset: typeof e.now === 'number' ? e.now - Date.now() : 0,
        spotifyClientId: e.spotify?.clientId ?? null,
        spotifySearch: Boolean(e.spotify?.search),
        latestApp: e.latestApp ?? null,
        gifs: e.gifs ?? null,
        calls: {}, // as que ainda chamam vêm logo depois, uma por uma
        typing: {},
        // histórico já carregado pode ter furos depois de uma queda: recarrega.
        history: {},
        dms,
        pins: e.pins ?? [],
        updatesChannel: e.updatesChannel ?? null,
        blocked: e.blocked ?? [],
        privacy: e.privacy ?? OPEN_PRIVACY,
        openReports: e.openReports ?? 0,
        view:
          (prevView.kind === 'server' && !servers[prevView.serverId]) || (prevView.kind === 'dm' && !dms[prevView.threadId])
            ? { kind: 'home' }
            : prevView,
      });
      break;
    }
    case 'dm.create':
      set((s) => ({ dms: { ...s.dms, [e.thread.id]: e.thread }, users: { ...s.users, [e.user.id]: e.user } }));
      break;
    case 'pins.update':
      set({ pins: e.pins });
      break;
    case 'message.create': {
      const dm = get().dms[e.message.channelId];
      const wasRead = Boolean(dm && !isDmUnread(get(), dm));
      set((s) => ({ users: { ...s.users, [e.author.id]: e.author } }));
      upsertMessage(e.message);
      // registro de ligação que eu atendi ou recusei não é novidade para mim
      if (wasRead && e.message.call && (e.message.call.answered || declined.delete(e.message.channelId))) markRead(e.message.channelId);
      trackPing(e.message);
      clearTyping(e.message.channelId, e.message.authorId);
      // Respondi (nesta janela ou em outro aparelho): o que veio antes está lido.
      if (e.message.authorId === get().me?.id) markRead(e.message.channelId);
      break;
    }
    case 'call.ring':
      set((s) => ({ calls: { ...s.calls, [e.threadId]: { from: e.from, until: e.until } } }));
      break;
    case 'call.end':
      if (e.reason === 'declined') declined.add(e.threadId);
      set((s) => {
        if (!s.calls[e.threadId]) return {};
        const calls = { ...s.calls };
        delete calls[e.threadId];
        return { calls };
      });
      break;
    case 'message.update':
      upsertMessage(e.message);
      trackPing(e.message);
      break;
    case 'message.delete':
      dropPing(e.channelId, e.id);
      set((s) => {
        const h = s.history[e.channelId];
        if (!h) return {};
        const items = h.items.filter((m) => m.id !== e.id).map((m) => (m.reply?.id === e.id ? { ...m, reply: { ...m.reply, authorId: null, text: '', kind: undefined } } : m));
        return { history: { ...s.history, [e.channelId]: { ...h, items } } };
      });
      if (get().replying[e.channelId]?.ref.id === e.id) setReplying(e.channelId, null);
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
      set((s) => ({ channels: { ...s.channels, [e.channel.id]: { ...s.channels[e.channel.id], ...e.channel, roles: e.channel.roles } } }));
      break;
    case 'channel.delete':
      set((s) => {
        const channels = { ...s.channels };
        delete channels[e.channelId];
        // canal apagado, ou fechado para mim: não fica nada dele guardado aqui
        const history = { ...s.history };
        delete history[e.channelId];
        const tasks = { ...s.tasks };
        delete tasks[e.channelId];
        const voice = Object.fromEntries(Object.entries(s.voice).filter(([, v]) => v.channelId !== e.channelId));
        const view =
          s.view.kind === 'server' && s.view.channelId === e.channelId
            ? ({ kind: 'server', serverId: e.serverId, channelId: null } as View)
            : s.view;
        return { channels, history, tasks, voice, view };
      });
      {
        const { view } = get();
        if (view.kind === 'server' && view.serverId === e.serverId && view.channelId === null) openServer(e.serverId);
      }
      break;
    case 'server.create':
      addServer(e.server, e.members, e.users);
      break;
    case 'server.update':
      set((s) => ({ servers: { ...s.servers, [e.server.id]: { ...s.servers[e.server.id], ...e.server } } }));
      break;
    case 'roles.update':
      set((s) => {
        const srv = s.servers[e.serverId];
        if (!srv) return {};
        return { servers: { ...s.servers, [e.serverId]: { ...srv, roles: e.roles, basePerms: e.basePerms } } };
      });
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
        // Saí da sala: as partidas dela não são mais comigo.
        return e.sessionId === s.sessionId ? { voice, rps: {}, chess: {} } : { voice };
      });
      break;
    case 'voice.kicked':
      set({ rps: {}, chess: {} });
      break;
    case 'rps.state':
      set((s) => ({ rps: { ...s.rps, [e.game.id]: e.game } }));
      break;
    case 'rps.end':
      set((s) => {
        if (!s.rps[e.id]) return {};
        const rps = { ...s.rps };
        delete rps[e.id];
        return { rps };
      });
      break;
    case 'task.upsert':
      set((s) => {
        const list = s.tasks[e.task.channelId];
        if (!list) return {}; // lista que ninguém abriu aqui: carrega quando abrir
        const i = list.findIndex((t) => t.id === e.task.id);
        const next = i >= 0 ? list.map((t) => (t.id === e.task.id ? e.task : t)) : [...list, e.task];
        return { tasks: { ...s.tasks, [e.task.channelId]: next.sort((a, b) => a.position - b.position) } };
      });
      break;
    case 'task.delete':
      set((s) => (s.tasks[e.channelId] ? { tasks: { ...s.tasks, [e.channelId]: s.tasks[e.channelId].filter((t) => t.id !== e.taskId) } } : {}));
      break;
    case 'chess.state':
      set((s) => ({ chess: { ...s.chess, [e.game.id]: e.game } }));
      break;
    case 'chess.end':
      set((s) => {
        if (!s.chess[e.id]) return {};
        const chess = { ...s.chess };
        delete chess[e.id];
        return { chess };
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
    case 'blocks.update':
      set({ blocked: e.blocked });
      break;
    case 'privacy.update': {
      const back = get().privacy.pausedUntil && !e.privacy.pausedUntil;
      set({ privacy: e.privacy });
      if (back) toast('A pausa acabou. Você está no ar de novo.', 'ok');
      break;
    }
    case 'reports.update': {
      const more = e.open > get().openReports;
      set({ openReports: e.open });
      if (more && get().settingsOpen !== 'moderation') toast('Chegou uma denúncia. Veja em Configurações, Denúncias.', 'info');
      break;
    }
    case 'user.delete':
      removeUser(e.userId);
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
  // o que chegou enquanto eu estava fora e me chama
  if (patch.items) for (const m of patch.items) if (!m.pending) trackPing(m);
}

export { set as setState };
