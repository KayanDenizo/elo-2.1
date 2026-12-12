// Aviso com a Sintonia fechada: inscreve este aparelho no serviço de
// notificação do navegador e conta para o servidor. Quem mostra o aviso é o
// public/sw.js; quem decide quando mandar é o server/src/push.ts.
//
// Também é daqui que o servidor sabe se a pessoa está com a Sintonia na frente:
// enquanto estiver, nada vira notificação no celular.
import { create } from 'zustand';
import { goToMessage } from './actions.ts';
import { api } from './api.ts';
import { isApple, isInstalled, isTouch } from './device.ts';
import { settings, useSettings } from './settings.ts';
import { onConnected, send } from './socket.ts';
import { get, openChannel, openDm, useStore } from './store.ts';
import { useVoice } from './voice/engine.ts';

const worker = !window.eloDesktop && window.isSecureContext && 'serviceWorker' in navigator;
/** Este navegador recebe aviso com a Sintonia fechada? (no iPhone, só depois de ir para a tela de início) */
export const canPush = () => worker && 'PushManager' in window && 'Notification' in window;
export const needsInstallToPush = () => !canPush() && !window.eloDesktop && isApple() && !isInstalled();

/** Está valendo agora neste aparelho (inscrito e aceito pelo servidor). */
export const usePush = create<{ on: boolean }>(() => ({ on: false }));

const bytes = (b64: string) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function subscribe() {
  const reg = await navigator.serviceWorker.ready;
  const key = bytes((await api<{ key: string }>('GET', '/push')).key);
  let sub = await reg.pushManager.getSubscription();
  const old = sub?.options.applicationServerKey;
  // a inscrição é de outro servidor da Sintonia: refaz
  if (sub && old && !new Uint8Array(old).every((b, i) => b === key[i])) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = sub.toJSON();
  await api('PUT', '/push', { endpoint, keys });
  usePush.setState({ on: true });
}

/** Liga: precisa vir de um toque, porque o navegador pergunta se pode. */
export async function enablePush() {
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') {
    throw new Error('O navegador está bloqueando as notificações da Sintonia. Libere nas configurações do site e tente de novo.');
  }
  try {
    await subscribe();
  } catch (err) {
    console.warn('[push]', err);
    throw new Error('Não consegui ligar o aviso neste navegador. Tente de novo daqui a pouco.');
  }
  settings().set({ pushClosed: true });
}

export async function disablePush() {
  settings().set({ pushClosed: false });
  usePush.setState({ on: false });
  await api('DELETE', '/push').catch(() => {});
  const reg = await navigator.serviceWorker.ready;
  await (await reg.pushManager.getSubscription())?.unsubscribe();
}

// ------------------------------------------- a pessoa está olhando? ------
const AWAY_MS = 3 * 60_000;
let lastTouch = Date.now();
let here = true;

/**
 * No celular é simples: a tela está aberta ou não. No computador, a janela pode
 * estar visível com a pessoa longe dali: vale ter mexido há pouco, estar numa
 * sala, ou (no app) estar usando o PC, mesmo em outra janela, como num jogo.
 */
async function look(): Promise<boolean> {
  if (isTouch()) return !document.hidden;
  if (useVoice.getState().channelId || Date.now() - lastTouch < AWAY_MS) return true;
  const idle = await window.eloDesktop?.idleSeconds?.().catch(() => null);
  return typeof idle === 'number' && idle * 1000 < AWAY_MS;
}

async function tell(force = false) {
  const now = await look();
  if (now === here && !force) return;
  here = now;
  send({ op: 'attention', here });
}

/** O servidor vai avisar por notificação: a página não repete. */
export const pushCovers = () => usePush.getState().on && !here;

// ------------------------------------------------ tocou na notificação ---
let pending = '';

function go(to: string) {
  pending = '';
  const [channelId, messageId] = to.split(':');
  const s = get();
  if (messageId) void goToMessage(channelId, messageId);
  else if (s.dms[channelId]) openDm(channelId);
  else if (s.channels[channelId]) openChannel(channelId);
}

/** A conversa está aberta na tela: o aviso dela não tem mais serventia. */
async function clearNotes() {
  if (document.hidden || !worker) return;
  (navigator as Navigator & { clearAppBadge?: () => Promise<void> }).clearAppBadge?.().catch(() => {});
  const { view } = get();
  const id = view.kind === 'dm' ? view.threadId : view.kind === 'server' ? view.channelId : null;
  if (!id) return;
  const reg = await navigator.serviceWorker.getRegistration();
  for (const n of (await reg?.getNotifications({ tag: id })) ?? []) n.close();
}

export function startPush() {
  // chegou por uma notificação com a Sintonia fechada: /app/?ir=conversa:mensagem
  const url = new URL(location.href);
  pending = url.searchParams.get('ir') ?? '';
  if (url.searchParams.has('ir')) {
    url.searchParams.delete('ir');
    history.replaceState(history.state, '', url);
  }

  for (const evt of ['pointerdown', 'keydown', 'mousemove', 'focus']) {
    window.addEventListener(evt, () => {
      lastTouch = Date.now();
      if (!here) void tell();
    }, { passive: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) lastTouch = Date.now();
    void tell();
    void clearNotes();
  });
  setInterval(() => void tell(), 30_000);

  let synced: string | null = null;
  onConnected(() => {
    // o servidor esquece quem está olhando quando a conexão cai
    here = true;
    void tell();
    if (pending) setTimeout(() => pending && go(pending), 150); // depois de a tela restaurar o último canal
    const { token } = get();
    if (synced === token || !settings().pushClosed || !canPush()) return;
    synced = token;
    // sessão nova ou navegador que trocou de endereço: confirma a inscrição sozinho
    if (Notification.permission === 'granted') void subscribe().catch((err) => console.warn('[push]', err));
    else useSettings.getState().set({ pushClosed: false });
  });

  if (!worker) return;
  useStore.subscribe((s, prev) => {
    if (s.view !== prev.view) void clearNotes();
    if (!s.token && prev.token) usePush.setState({ on: false });
  });
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('[push] service worker', err));
  navigator.serviceWorker.addEventListener('message', (e) => {
    const to = e.data?.go;
    if (typeof to !== 'string' || !to) return;
    if (get().connection === 'ready') go(to);
    else pending = to;
  });
}
