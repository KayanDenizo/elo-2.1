// Tudo que a interface pede ao servidor passa por aqui.
import { TERMS_VERSION } from '../../shared/protocol.ts';
import type { Attachment, AuthResponse, Channel, DmThread, ID, Invite, InvitePreview, Me, Message, Server } from '../../shared/protocol.ts';
import { api, apiUpload, configureApi } from './api.ts';
import { prepareChatImage } from './image.ts';
import { connectSocket, disconnectSocket } from './socket.ts';
import {
  addLocalMessage,
  confirmLocalMessage,
  dropLocalMessage,
  get,
  openChannel,
  openDm,
  openModal,
  openServer,
  setHistory,
  setState,
  signOutLocal,
  toast,
  type ChatMessage,
} from './store.ts';
import { voice } from './voice/engine.ts';

export function bootSession() {
  const { serverUrl, token } = get();
  configureApi({
    baseUrl: serverUrl,
    token,
    onUnauthorized: () => {
      toast('Sua sessão expirou. Entre de novo.', 'error');
      signOut(false);
    },
  });
  if (token) connectSocket();
}

export function setServerUrl(url: string) {
  setState({ serverUrl: url });
  configureApi({ baseUrl: url });
}

async function authed(res: AuthResponse) {
  setState({ token: res.token, me: res.user });
  configureApi({ token: res.token });
  connectSocket();
  // O código só vem esta vez: mostra na hora para a pessoa guardar.
  if (res.recoveryCode) openModal({ kind: 'recovery', code: res.recoveryCode });
}

export async function login(username: string, password: string) {
  await authed(await api<AuthResponse>('POST', '/auth/login', { username, password }));
}

export async function register(username: string, password: string, displayName: string) {
  await authed(
    await api<AuthResponse>('POST', '/auth/register', {
      username,
      password,
      displayName: displayName || undefined,
      terms: TERMS_VERSION,
      recovery: true,
    }),
  );
}

/** Esqueci a senha: troca usando o código de recuperação (que vira outro). */
export async function recoverAccount(username: string, code: string, password: string) {
  await authed(await api<AuthResponse>('POST', '/auth/recover', { username, code, password }));
}

export async function signOut(callServer = true) {
  if (callServer) await api('POST', '/auth/logout', {}).catch(() => {});
  voice.leave();
  disconnectSocket();
  configureApi({ token: null });
  signOutLocal();
}

export async function updateMe(patch: Partial<Pick<Me, 'displayName' | 'accent' | 'avatar' | 'bio' | 'statusText' | 'portalColor' | 'voiceEffect'>>) {
  const me = await api<Me>('PATCH', '/me', patch);
  setState((s) => ({ me, users: { ...s.users, [me.id]: { ...s.users[me.id], ...me } } }));
  return me;
}

export function changePassword(current: string, next: string) {
  return api('POST', '/me/password', { current, next });
}

// ------------------------------------------------------------ servers ----
export async function createServer(input: { name: string; icon: string | null; template: 'blank' | 'games' | 'study' }) {
  const server = await api<Server>('POST', '/servers', input);
  // O evento server.create chega pelo WebSocket; espera ele para abrir.
  await waitFor(() => Boolean(get().servers[server.id]));
  openServer(server.id);
  return server;
}

export function updateServer(id: ID, patch: { name?: string; icon?: string | null; accent?: string }) {
  return api('PATCH', `/servers/${id}`, patch);
}

export function deleteServer(id: ID) {
  return api('DELETE', `/servers/${id}`);
}

export function leaveServer(id: ID) {
  return api('POST', `/servers/${id}/leave`, {});
}

export function setMemberRole(serverId: ID, userId: ID, role: 'admin' | 'member') {
  return api('PATCH', `/servers/${serverId}/members/${userId}`, { role });
}

export function kickMember(serverId: ID, userId: ID) {
  return api('DELETE', `/servers/${serverId}/members/${userId}`);
}

export function createInvite(serverId: ID, maxUses: number | null, expiresInHours: number | null) {
  return api<Invite>('POST', `/servers/${serverId}/invites`, { maxUses, expiresInHours });
}

export function previewInvite(code: string) {
  return api<InvitePreview>('GET', `/invites/${encodeURIComponent(code)}`);
}

export async function joinInvite(code: string) {
  const server = await api<Server>('POST', `/invites/${encodeURIComponent(code)}/join`, {});
  await waitFor(() => Boolean(get().servers[server.id]));
  openServer(server.id);
  return server;
}

// ----------------------------------------------------------- channels ----
export async function createChannel(serverId: ID, name: string, type: 'text' | 'voice', topic = '') {
  const ch = await api<Channel>('POST', `/servers/${serverId}/channels`, { name, type, topic });
  await waitFor(() => Boolean(get().channels[ch.id]));
  if (ch.type === 'text') openChannel(ch.id);
  return ch;
}

/**
 * Nova ordem dos canais de um tipo (arrastar e soltar). Aparece na hora; se o
 * servidor recusar, volta como estava.
 */
export async function reorderChannels(serverId: ID, type: 'text' | 'voice', ids: ID[]) {
  const before = Object.fromEntries(ids.map((id) => [id, get().channels[id]]));
  setState((s) => ({
    channels: { ...s.channels, ...Object.fromEntries(ids.filter((id) => s.channels[id]).map((id, position) => [id, { ...s.channels[id], position }])) },
  }));
  try {
    await api('PATCH', `/servers/${serverId}/channel-order`, { type, ids });
  } catch (err) {
    setState((s) => ({ channels: { ...s.channels, ...Object.fromEntries(Object.entries(before).filter(([, c]) => c)) } }));
    throw err;
  }
}

export function updateChannel(id: ID, patch: { name?: string; topic?: string }) {
  return api<Channel>('PATCH', `/channels/${id}`, patch);
}

export function deleteChannel(id: ID) {
  return api('DELETE', `/channels/${id}`);
}

/** Pergunta antes de apagar: usado no botão do "Editar canal" e no botão direito. */
export function askDeleteChannel(ch: Pick<Channel, 'id' | 'name' | 'type'>, after?: () => void) {
  openModal({
    kind: 'confirm',
    title: `Apagar ${ch.type === 'text' ? '#' : ''}${ch.name}?`,
    body: ch.type === 'text' ? 'Todas as mensagens desse canal somem junto. Não tem volta.' : 'Quem estiver na sala é desconectado.',
    confirm: 'Apagar canal',
    danger: true,
    onConfirm: async () => {
      await deleteChannel(ch.id);
      after?.();
    },
  });
}

// ----------------------------------------------------------- messages ----
/** Canal de servidor ou conversa privada: muda só o endereço na API. */
function messagesPath(channelId: ID) {
  return get().dms[channelId] ? `/dms/${channelId}/messages` : `/channels/${channelId}/messages`;
}

export async function loadMessages(channelId: ID, older = false) {
  const h = get().history[channelId];
  if (h?.loading) return;
  if (older && h && !h.hasMore) return;
  setHistory(channelId, { loading: true });
  const before = older && h?.items.length ? `&before=${h.items[0].id}` : '';
  try {
    const res = await api<{ messages: Message[]; hasMore: boolean }>('GET', `${messagesPath(channelId)}?limit=50${before}`);
    const current = get().history[channelId]?.items ?? [];
    const merged = new Map<string, ChatMessage>();
    for (const m of [...res.messages, ...current]) merged.set(m.id, m);
    setHistory(channelId, {
      items: [...merged.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
      hasMore: res.hasMore,
      loading: false,
      loaded: true,
    });
  } catch (err: any) {
    setHistory(channelId, { loading: false });
    toast(err.message, 'error');
  }
}

// Envio otimista: a mensagem aparece na hora (meio apagada) e vira a definitiva
// quando o servidor confirma. Uma fila garante que saem na ordem digitada.
let outbox: Promise<unknown> = Promise.resolve();
let localSeq = 0;

export function sendMessage(channelId: ID, content: string, attachments: Attachment[] = []): Promise<Message> {
  const me = get().me;
  // '~' ordena depois de qualquer id do servidor: a otimista fica sempre no fim.
  const localId = `~${Date.now().toString(36)}${(++localSeq).toString(36).padStart(4, '0')}`;
  if (me) {
    addLocalMessage({ id: localId, channelId, authorId: me.id, content, createdAt: Date.now(), editedAt: null, attachments, pending: true });
  }
  const run = outbox.then(() => api<Message>('POST', messagesPath(channelId), { content, attachments: attachments.map((a) => a.id) }));
  outbox = run.catch(() => {});
  return run.then(
    (msg) => {
      confirmLocalMessage(localId, msg);
      return msg;
    },
    (err) => {
      dropLocalMessage(channelId, localId);
      throw err;
    },
  );
}

/** Comprime e envia uma imagem; `onProgress` vai de 0 a 1. */
export async function uploadImage(file: Blob & { name?: string }, onProgress?: (fraction: number) => void): Promise<Attachment> {
  const img = await prepareChatImage(file);
  const q = new URLSearchParams({ w: String(img.width), h: String(img.height), name: img.name });
  return apiUpload<Attachment>(`/uploads?${q}`, img.blob, onProgress);
}

// ------------------------------------------------- conversas privadas ----
/** Abre (ou cria) a conversa privada com alguém e vai para ela. */
export async function startDm(userId: ID) {
  const existing = Object.values(get().dms).find((t) => t.userId === userId);
  if (existing) return openDm(existing.id);
  try {
    const thread = await api<DmThread>('POST', '/dms', { userId });
    // O evento dm.create chega pelo WebSocket; garante a conversa mesmo assim.
    if (!get().dms[thread.id]) setState((s) => ({ dms: { ...s.dms, [thread.id]: thread } }));
    openDm(thread.id);
  } catch (err: any) {
    toast(err.message, 'error');
  }
}

// ------------------------------------------------------------ fixados ----
export async function togglePin(channelId: ID) {
  const pinned = get().pins.includes(channelId);
  // Otimista: muda na hora; o servidor confirma (e avisa as outras janelas).
  setState((s) => ({ pins: pinned ? s.pins.filter((id) => id !== channelId) : [...s.pins, channelId] }));
  try {
    const res = await api<{ pins: ID[] }>(pinned ? 'DELETE' : 'PUT', `/pins/${channelId}`);
    setState({ pins: res.pins });
  } catch (err: any) {
    setState((s) => ({ pins: pinned ? [...s.pins, channelId] : s.pins.filter((id) => id !== channelId) }));
    toast(err.message, 'error');
  }
}

export function editMessage(id: ID, content: string) {
  return api<Message>('PATCH', `/messages/${id}`, { content });
}

export function deleteMessage(id: ID) {
  return api('DELETE', `/messages/${id}`);
}

function waitFor(pred: () => boolean, timeoutMs = 4000) {
  return new Promise<void>((resolve) => {
    if (pred()) return resolve();
    const started = Date.now();
    const iv = setInterval(() => {
      if (pred() || Date.now() - started > timeoutMs) {
        clearInterval(iv);
        resolve();
      }
    }, 40);
  });
}
