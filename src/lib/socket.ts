import type { ClientOp, ServerEvent } from '../../shared/protocol.ts';
import { settings } from './settings.ts';
import { applyEvent, get, setState, signOutLocal, toast } from './store.ts';

// Um WebSocket por janela. Reconecta sozinho com espera crescente
// (0,5 s → 1 s → 2 s … até 15 s) e manda presença "ausente" quando a
// pessoa some do PC por um tempo.

let ws: WebSocket | null = null;
let attempt = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let pingTimer: ReturnType<typeof setInterval> | null = null;
let wanted = false;
/** quando chegou a última coisa do servidor */
let heard = 0;

const connected = new Set<() => void>();
/** Roda a cada conexão pronta (a primeira e as reconexões). */
export function onConnected(fn: () => void) {
  connected.add(fn);
  if (get().connection === 'ready') fn();
}

function wsUrl(base: string) {
  return base.replace(/^http/i, 'ws') + '/ws';
}

export function connectSocket() {
  const { serverUrl, token } = get();
  if (!token) return;
  wanted = true;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

  setState({ connection: attempt === 0 ? 'connecting' : 'reconnecting' });
  const socket = new WebSocket(wsUrl(serverUrl));
  ws = socket;

  socket.onopen = () => {
    socket.send(JSON.stringify({ op: 'auth', token, features: ['rps', 'chess', 'snake', 'board', 'rtc-reset', 'calls'] } satisfies ClientOp));
  };

  socket.onmessage = (msg) => {
    heard = Date.now();
    let event: ServerEvent;
    try {
      event = JSON.parse(String(msg.data));
    } catch {
      return;
    }
    if (event.t === 'ready') attempt = 0;
    applyEvent(event);
    // O servidor esquece o status escolhido quando a conexão cai: reenvia.
    if (event.t === 'ready') {
      const status = effectivePresence();
      if (status !== 'online') send({ op: 'presence', status });
      for (const fn of connected) fn();
    }
  };

  socket.onclose = (ev) => {
    if (ws !== socket) return;
    ws = null;
    if (pingTimer) clearInterval(pingTimer);
    if (ev.code === 4003) {
      if (ev.reason === 'deleted') toast('Sua conta foi apagada.', 'ok');
      else if (ev.reason === 'suspended') toast('Esta conta foi suspensa por descumprir as regras de uso.', 'error');
      else toast('Sua sessão expirou. Entre de novo.', 'error');
      signOutLocal();
      wanted = false;
      return;
    }
    if (!wanted) return;
    setState({ connection: 'reconnecting' });
    const delay = Math.min(15_000, 500 * 2 ** attempt) + Math.random() * 300;
    attempt++;
    retryTimer = setTimeout(connectSocket, delay);
  };

  socket.onerror = () => {};

  if (pingTimer) clearInterval(pingTimer);
  pingTimer = setInterval(() => send({ op: 'ping' }), 30_000);
}

/**
 * O celular congela a página em segundo plano, e na volta a conexão pode estar
 * morta sem o navegador saber. Ao voltar (ou quando a rede volta), reconecta na
 * hora em vez de esperar a próxima tentativa, e confere se a atual responde.
 */
function comeBack() {
  if (!wanted || document.hidden) return;
  if (ws?.readyState === WebSocket.CONNECTING) return;
  if (ws?.readyState !== WebSocket.OPEN) return reconnect();
  const socket = ws;
  const asked = Date.now();
  send({ op: 'ping' });
  setTimeout(() => {
    if (ws === socket && wanted && heard < asked) reconnect();
  }, 3000);
}

function reconnect() {
  const old = ws;
  ws = null; // a velha pode levar minutos para o navegador dar por fechada
  old?.close();
  if (retryTimer) clearTimeout(retryTimer);
  attempt = 1; // 1, e não 0: mantém a tela onde estava, só com o aviso de reconectando
  connectSocket();
}

document.addEventListener('visibilitychange', comeBack);
window.addEventListener('online', comeBack);

export function disconnectSocket() {
  wanted = false;
  attempt = 0;
  if (retryTimer) clearTimeout(retryTimer);
  if (pingTimer) clearInterval(pingTimer);
  const socket = ws;
  ws = null;
  socket?.close(1000);
}

export function send(op: ClientOp): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(op));
  return true;
}

// Status: o que a pessoa escolheu manda. "Ausente automático" (10 min sem
// mexer em nada) só vale para quem está "Disponível" — nunca atropela um
// "Não perturbe" escolhido de propósito.
let autoIdle = false;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

function effectivePresence() {
  const chosen = settings().presence;
  return chosen === 'online' && autoIdle ? 'idle' : chosen;
}

export function setPresence(status: 'online' | 'idle' | 'dnd') {
  settings().set({ presence: status });
  autoIdle = false;
  send({ op: 'presence', status });
}

function activity() {
  if (autoIdle) {
    autoIdle = false;
    if (settings().presence === 'online') send({ op: 'presence', status: 'online' });
  }
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (settings().presence !== 'online') return;
    autoIdle = true;
    send({ op: 'presence', status: 'idle' });
  }, 10 * 60_000);
}
for (const evt of ['mousemove', 'keydown', 'pointerdown', 'focus']) {
  window.addEventListener(evt, activity, { passive: true });
}
activity();
