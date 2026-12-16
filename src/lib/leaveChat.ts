// Esc numa conversa sai dela: volta para a sala de voz em que eu estou, ou para
// o Início. Primeiro fecha o que estiver aberto por cima (janela, menu, seletor
// de GIF, resposta pela metade): só um Esc "à toa" sai. O rascunho fica guardado.
import { get, goHome, openChannel, openDm, setRadioPanel, setReplying, setVoiceChat } from './store.ts';

/** Balões abertos agora (useDismiss conta os dele aqui). */
export const layers = { open: 0 };

const ON_TOP = '.picker, .mention-pop, .ring, .games-pop, [role="dialog"]';
let free = false;

/** Roda antes de todo mundo: havia algo aberto quando o Esc foi apertado? */
export function beforeEscape() {
  const a = document.activeElement as HTMLInputElement | null;
  // num campo que não é o da conversa (busca, nome do canal…), o Esc é dele
  const otherField = a?.matches('input, textarea, select, [contenteditable]') && !a.closest('.composer');
  const s = get();
  const open = s.modal || s.menu || s.settingsOpen || s.lightbox || s.editing;
  free = !open && !layers.open && !otherField && !document.querySelector(ON_TOP);
}

/** Roda depois: se ninguém usou o Esc, sai da conversa. Devolve se saiu. */
export function escapeChat(e: KeyboardEvent): boolean {
  if (!free || e.defaultPrevented) return false;
  const s = get();
  const here = s.view.kind === 'dm' ? s.view.threadId : s.view.kind === 'server' ? s.view.channelId : null;
  if (!here) return false;
  if (s.replying[here]) {
    setReplying(here, null);
    return true;
  }
  // na sala de voz, o Esc fecha a coluna aberta do lado (o chat primeiro, depois
  // a rádio), esteja o cursor nela ou não
  const inRoom = s.channels[here]?.type === 'voice';
  if (s.voiceChatOpen && (inRoom || document.activeElement?.closest('.vchat'))) {
    setVoiceChat(false);
    return true;
  }
  if (s.radioOpen && inRoom) {
    setRadioPanel(false);
    return true;
  }
  if (s.view.kind !== 'dm' && s.channels[here]?.type !== 'text') return false;
  const voice = s.sessionId ? s.voice[s.sessionId] : undefined;
  if (voice && voice.channelId === here) return false; // já estou na ligação desta conversa
  if (voice && s.dms[voice.channelId]) openDm(voice.channelId);
  else if (voice && s.channels[voice.channelId]) openChannel(voice.channelId);
  else goHome();
  return true;
}
