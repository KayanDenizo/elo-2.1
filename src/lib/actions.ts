// Tudo que a interface pede ao servidor passa por aqui.
import { LIMITS, TERMS_VERSION } from '../../shared/protocol.ts';
import type { Attachment, AuthResponse, Channel, ChannelType, DmThread, Gif, ID, Invite, InvitePreview, Me, Member, Message, ReplyRef, Server, ServerRole, Task } from '../../shared/protocol.ts';
import type { CommandName } from '../../shared/commands.ts';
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
  setVoiceChat,
  setState,
  signOutLocal,
  toast,
  type ChatMessage,
  type Replying,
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

export async function updateMe(
  patch: Partial<Pick<Me, 'displayName' | 'accent' | 'avatar' | 'avatarAnim' | 'banner' | 'bio' | 'statusText' | 'portalColor' | 'voiceEffect'>>,
) {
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

// ----------------------------------------------------------- cargos ----
/** Aplica a resposta já (sem esperar o evento do socket): a tela responde na hora. */
function applyRoles(serverId: ID, roles: ServerRole[], basePerms?: number) {
  setState((s) => {
    const srv = s.servers[serverId];
    if (!srv) return {};
    return { servers: { ...s.servers, [serverId]: { ...srv, roles, ...(basePerms !== undefined ? { basePerms } : {}) } } };
  });
}
function applyMember(member: Member) {
  setState((s) => {
    const list = s.members[member.serverId];
    if (!list) return {};
    return { members: { ...s.members, [member.serverId]: { ...list, [member.userId]: member } } };
  });
}

export async function createRole(serverId: ID, input: { name: string; color?: string; perms?: number; hoist?: boolean; mentionable?: boolean }) {
  const role = await api<ServerRole>('POST', `/servers/${serverId}/roles`, input);
  // entra logo acima de "todos": os outros sobem um degrau
  const roles = get().servers[serverId]?.roles ?? [];
  if (!roles.some((r) => r.id === role.id)) applyRoles(serverId, [...roles.map((r) => ({ ...r, position: r.position + 1 })), role]);
  return role;
}

export function updateRole(
  serverId: ID,
  roleId: ID,
  patch: { name?: string; color?: string; perms?: number; hoist?: boolean; mentionable?: boolean },
) {
  // otimista: a mudança aparece antes da resposta
  const before = get().servers[serverId]?.roles;
  if (before) applyRoles(serverId, before.map((r) => (r.id === roleId ? { ...r, ...patch } : r)));
  return api<ServerRole>('PATCH', `/roles/${roleId}`, patch).catch((e) => {
    if (before) applyRoles(serverId, before);
    throw e;
  });
}

export function deleteRole(roleId: ID) {
  return api('DELETE', `/roles/${roleId}`);
}

/** A hierarquia inteira, do mais alto para o mais baixo. */
export function reorderRoles(serverId: ID, ids: ID[]) {
  const before = get().servers[serverId]?.roles;
  if (before) {
    const byId = new Map(before.map((r) => [r.id, r]));
    applyRoles(
      serverId,
      ids.flatMap((id, i) => {
        const r = byId.get(id);
        return r ? [{ ...r, position: ids.length - i }] : [];
      }),
    );
  }
  return api<{ roles: ServerRole[] }>('PATCH', `/servers/${serverId}/role-order`, { ids })
    .then((r) => applyRoles(serverId, r.roles))
    .catch((e) => {
      if (before) applyRoles(serverId, before);
      throw e;
    });
}

export function setBasePerms(serverId: ID, perms: number) {
  const srv = get().servers[serverId];
  const before = srv?.basePerms;
  if (srv?.roles) applyRoles(serverId, srv.roles, perms);
  return api('PATCH', `/servers/${serverId}/base-perms`, { perms }).catch((e) => {
    if (srv?.roles && before !== undefined) applyRoles(serverId, srv.roles, before);
    throw e;
  });
}

/** Dá ou tira um cargo de alguém. */
export async function setMemberHasRole(serverId: ID, userId: ID, roleId: ID, has: boolean) {
  const member = await api<Member>(has ? 'PUT' : 'DELETE', `/servers/${serverId}/members/${userId}/roles/${roleId}`);
  applyMember(member);
  return member;
}

/** Apelido neste servidor; vazio volta ao nome da pessoa. */
export async function setNick(serverId: ID, userId: ID, nick: string) {
  applyMember(await api<Member>('PUT', `/servers/${serverId}/members/${userId}/nick`, { nick }));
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
export async function createChannel(serverId: ID, name: string, type: ChannelType, topic = '', roles: ID[] | null = null) {
  const ch = await api<Channel>('POST', `/servers/${serverId}/channels`, { name, type, topic, roles });
  await waitFor(() => Boolean(get().channels[ch.id]));
  if (ch.type !== 'voice') openChannel(ch.id);
  return ch;
}

/** Um canal de texto vira lista de tarefas (o de texto fica como estava). */
export async function channelToTasks(channelId: ID) {
  const r = await api<{ channel: Channel; count: number }>('POST', `/channels/${channelId}/to-tasks`, {});
  await waitFor(() => Boolean(get().channels[r.channel.id]));
  openChannel(r.channel.id);
  toast(r.count ? `Lista criada com ${r.count} ${r.count === 1 ? 'tarefa' : 'tarefas'}.` : 'Lista criada. O canal não tinha mensagens.');
  return r;
}

// ------------------------------------------------------ lista de tarefas ----
export async function loadTasks(channelId: ID) {
  const r = await api<{ tasks: Task[] }>('GET', `/channels/${channelId}/tasks`);
  setState((s) => ({ tasks: { ...s.tasks, [channelId]: r.tasks } }));
}
const upsertTask = (task: Task) =>
  setState((s) => {
    const list = s.tasks[task.channelId];
    if (!list) return {};
    const i = list.findIndex((t) => t.id === task.id);
    const next = i >= 0 ? list.map((t) => (t.id === task.id ? task : t)) : [...list, task];
    return { tasks: { ...s.tasks, [task.channelId]: next.sort((a, b) => a.position - b.position) } };
  });
export async function addTask(channelId: ID, text: string) {
  upsertTask(await api<Task>('POST', `/channels/${channelId}/tasks`, { text }));
}
/** Marca/desmarca na hora; se o servidor recusar, volta. */
export async function toggleTask(task: Task) {
  const me = get().me?.id ?? null;
  upsertTask({ ...task, done: !task.done, doneBy: task.done ? null : me, doneAt: task.done ? null : Date.now() });
  try {
    upsertTask(await api<Task>('PATCH', `/tasks/${task.id}`, { done: !task.done }));
  } catch (err) {
    upsertTask(task);
    throw err;
  }
}
export async function editTask(task: Task, text: string) {
  upsertTask(await api<Task>('PATCH', `/tasks/${task.id}`, { text }));
}
/** Põe a tarefa antes de `before` (null = no fim). Aparece na hora; se não der, volta. */
export async function moveTask(task: Task, before: ID | null) {
  const rest = (get().tasks[task.channelId] ?? []).filter((t) => t.id !== task.id);
  const at = before === null ? rest.length : rest.findIndex((t) => t.id === before);
  if (at < 0) return;
  // a mesma conta do servidor: só ela muda, para o meio das duas vizinhas
  const prev = rest[at - 1]?.position;
  const next = rest[at]?.position;
  const position = prev === undefined ? (next ?? 1) - 1 : next === undefined ? prev + 1 : (prev + next) / 2;
  upsertTask({ ...task, position });
  try {
    const r = await api<{ tasks: Task[] }>('POST', `/tasks/${task.id}/move`, { before });
    r.tasks.forEach(upsertTask); // as que mudaram de posição (quase sempre, só ela)
  } catch (err) {
    await loadTasks(task.channelId).catch(() => upsertTask(task));
    throw err;
  }
}
export async function deleteTask(task: Task) {
  await api('DELETE', `/tasks/${task.id}`);
  setState((s) => ({ tasks: { ...s.tasks, [task.channelId]: (s.tasks[task.channelId] ?? []).filter((t) => t.id !== task.id) } }));
}

/**
 * Nova ordem dos canais de um tipo (arrastar e soltar). Aparece na hora; se o
 * servidor recusar, volta como estava.
 */
export async function reorderChannels(serverId: ID, type: 'text' | 'voice', ids: ID[]) {
  // a lista de tarefas mora na seção de texto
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

export function updateChannel(id: ID, patch: { name?: string; topic?: string; roles?: ID[] | null }) {
  return api<Channel>('PATCH', `/channels/${id}`, patch);
}

export function deleteChannel(id: ID) {
  return api('DELETE', `/channels/${id}`);
}

/** Pergunta antes de apagar: usado no botão do "Editar canal" e no botão direito. */
export function askDeleteChannel(ch: Pick<Channel, 'id' | 'name' | 'type'>, after?: () => void) {
  openModal({
    kind: 'confirm',
    title: `Apagar ${ch.type !== 'voice' ? '#' : ''}${ch.name}?`,
    body:
      ch.type === 'text'
        ? 'Todas as mensagens desse canal somem junto. Não tem volta.'
        : ch.type === 'tasks'
          ? 'Todas as tarefas dessa lista somem junto. Não tem volta.'
          : 'Quem estiver na sala é desconectado.',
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

interface MessagesPage {
  messages: Message[];
  hasMore: boolean;
  hasNewer?: boolean;
}
// Cada pedido de conversa tem um número: se a pessoa pulou para outro lugar
// enquanto ele vinha, a resposta atrasada é jogada fora.
const asked = new Map<ID, number>();
let batchSeq = 0;

async function fetchPage(channelId: ID, query: string, merge: boolean, patch: (res: MessagesPage) => object): Promise<boolean> {
  const turn = (asked.get(channelId) ?? 0) + 1;
  asked.set(channelId, turn);
  setHistory(channelId, { loading: true });
  try {
    const res = await api<MessagesPage>('GET', `${messagesPath(channelId)}?limit=50${query}`);
    if (asked.get(channelId) !== turn) return false;
    const current = get().history[channelId]?.items ?? [];
    const merged = new Map<string, ChatMessage>();
    for (const m of [...res.messages, ...(merge ? current : current.filter((x) => x.pending))]) merged.set(m.id, m);
    setHistory(channelId, {
      items: [...merged.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
      loading: false,
      loaded: true,
      batch: ++batchSeq,
      ...patch(res),
    });
    return true;
  } catch (err) {
    if (asked.get(channelId) === turn) setHistory(channelId, { loading: false });
    throw err;
  }
}

/** O fim da conversa ou, com `older`, as anteriores às que já estão na tela. */
export async function loadMessages(channelId: ID, older = false) {
  const h = get().history[channelId];
  if (h?.loading) return;
  if (older && h && !h.hasMore) return;
  const before = older && h?.items.length ? `&before=${h.items[0].id}` : '';
  await fetchPage(channelId, before, true, (res) => ({ hasMore: res.hasMore })).catch((err) => toast(err.message, 'error'));
}

/** Ainda falta mensagem depois deste pedaço? (conta as que chegaram enquanto ele vinha) */
function behind(channelId: ID, res: MessagesPage): boolean {
  const s = get();
  const newest = s.channels[channelId]?.lastMessageId ?? s.dms[channelId]?.lastMessageId;
  const last = res.messages.at(-1)?.id;
  return Boolean(res.hasNewer || (last && newest && newest > last));
}

/** Lendo lá atrás e descendo: traz as seguintes, até alcançar o fim. */
export async function loadNewer(channelId: ID) {
  const h = get().history[channelId];
  const last = h?.items.filter((m) => !m.pending).at(-1);
  if (!h?.detached || h.loading || !last) return;
  await fetchPage(channelId, `&after=${last.id}`, true, (res) => ({ detached: behind(channelId, res) })).catch((err) => toast(err.message, 'error'));
}

/** Larga o pedaço antigo e volta para o fim da conversa. */
export async function backToLatest(channelId: ID) {
  if (!get().history[channelId]?.detached) return;
  // já conta como "no fim": o que chegar enquanto carrega entra normalmente
  setHistory(channelId, { items: get().history[channelId].items.filter((m) => m.pending), detached: false, loaded: false });
  await fetchPage(channelId, '', true, (res) => ({ hasMore: res.hasMore })).catch((err) => toast(err.message, 'error'));
}

/** Abre a conversa (se preciso) e rola até a mensagem, mesmo que ela seja antiga. */
export async function goToMessage(channelId: ID, id: ID) {
  const s = get();
  const ch = s.channels[channelId];
  const loaded = s.history[channelId]?.items.some((m) => m.id === id);
  // pede o pedaço certo ANTES de abrir: a tela não carrega o fim à toa
  const ready = loaded ? Promise.resolve(true) : fetchPage(channelId, `&around=${id}`, false, (res) => ({ hasMore: res.hasMore, detached: behind(channelId, res) }));
  if (s.dms[channelId]) {
    if (s.view.kind !== 'dm' || s.view.threadId !== channelId) openDm(channelId);
  } else if (ch) {
    if (ch.type === 'voice' && !s.voiceChatOpen) setVoiceChat(true);
    if (s.view.kind !== 'server' || s.view.channelId !== channelId) openChannel(channelId);
  } else return;
  try {
    if (await ready) setState({ jump: { channelId, id } });
  } catch (err: any) {
    toast(err.message, 'error');
    // a mensagem não existe mais: pelo menos o fim da conversa aparece
    if (!get().history[channelId]?.loaded) void loadMessages(channelId);
  }
}

/** O começo de uma mensagem, como aparece em cima da resposta. */
export function replyRef(m: ChatMessage): ReplyRef {
  const voice = m.attachments.some((a) => a.mime.startsWith('audio/'));
  const kind = m.gif ? 'gif' : m.call ? 'call' : m.content ? undefined : voice ? 'voice' : m.attachments.length ? 'image' : undefined;
  return { id: m.id, authorId: m.authorId, text: m.gif ? '' : m.content.slice(0, LIMITS.replySnippet), ...(kind ? { kind } : {}) };
}

// Envio otimista: a mensagem aparece na hora (meio apagada) e vira a definitiva
// quando o servidor confirma. Uma fila garante que saem na ordem digitada.
let outbox: Promise<unknown> = Promise.resolve();
let localSeq = 0;

export function sendMessage(channelId: ID, text: string, attachments: Attachment[] = [], gif?: Gif, replying?: Replying | null): Promise<Message> {
  // o GIF vai sozinho e o texto é o endereço dele (é o que o app antigo mostra)
  const content = gif ? gif.url : text;
  const me = get().me;
  // '~' ordena depois de qualquer id do servidor: a otimista fica sempre no fim.
  const localId = `~${Date.now().toString(36)}${(++localSeq).toString(36).padStart(4, '0')}`;
  const reply = replying ? { reply: { ...replying.ref, ping: replying.ping } } : {};
  // estava lendo lá atrás: mandar mensagem leva para o fim
  if (get().history[channelId]?.detached) void backToLatest(channelId);
  if (me) {
    addLocalMessage({ id: localId, channelId, authorId: me.id, content, createdAt: Date.now(), editedAt: null, attachments, ...(gif ? { gif } : {}), ...reply, pending: true });
  }
  const run = outbox.then(() =>
    api<Message>('POST', messagesPath(channelId), {
      content,
      attachments: attachments.map((a) => a.id),
      ...(gif ? { gif } : {}),
      ...(replying ? { replyTo: replying.ref.id, replyPing: replying.ping } : {}),
    }),
  );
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

/** /dado, /moeda... O servidor sorteia e a mensagem chega pronta, na ordem certa. */
export function runChatCommand(channelId: ID, name: CommandName, args: string): Promise<Message> {
  if (get().history[channelId]?.detached) void backToLatest(channelId);
  const run = outbox.then(() => api<Message>('POST', messagesPath(channelId).replace(/messages$/, 'command'), { name, args }));
  outbox = run.catch(() => {});
  return run;
}

/** /limpar: devolve quantas mensagens saíram. */
export const clearChannel = (channelId: ID, count: number, userId: ID | null) =>
  api<{ deleted: number }>('POST', `/channels/${channelId}/clear`, { count, userId }).then((r) => r.deleted);

/** Comprime e envia uma imagem; `onProgress` vai de 0 a 1. */
/** Sobe uma imagem do perfil do jeito que ela é (GIF inteiro, ou o banner já recortado). */
export function uploadProfileImage(blob: Blob, width: number, height: number, onProgress?: (fraction: number) => void): Promise<Attachment> {
  const q = new URLSearchParams({ w: String(width), h: String(height), name: 'perfil' });
  return apiUpload<Attachment>(`/uploads?${q}`, blob, onProgress);
}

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
/** Nova ordem dos fixados (a lista inteira). Muda na hora; o servidor confirma. */
export async function reorderPins(ids: ID[]) {
  const before = get().pins;
  setState({ pins: ids });
  try {
    const res = await api<{ pins: ID[] }>('PUT', '/pins', { ids });
    setState({ pins: res.pins });
  } catch (err: any) {
    setState({ pins: before });
    toast(err.message, 'error');
  }
}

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
