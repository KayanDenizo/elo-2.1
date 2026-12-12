// Ligação no privado, do lado de cá: ligar, atender, recusar, o toque e o aviso
// do sistema. O que toca sai sempre do estado (quem está chamando, se eu já
// atendi, se estou em "Não perturbe"), então nunca sobra um toque perdido.
import type { ID } from '../../shared/protocol.ts';
import { startDm } from './actions.ts';
import { systemNotice } from './notice.ts';
import { pushCovers } from './push.ts';
import { settings, useSettings } from './settings.ts';
import { send } from './socket.ts';
import { ringTone } from './sounds.ts';
import { get, nameOf, openDm, setState, useStore, type State } from './store.ts';
import { bringToFront } from './window.ts';
import { useVoice, voice } from './voice/engine.ts';

export async function callUser(userId: ID) {
  await startDm(userId); // abre a conversa (ou cria)
  const thread = Object.values(get().dms).find((t) => t.userId === userId);
  if (thread) void voice.join(thread.id, 'ring');
}

export function answerCall(threadId: ID) {
  openDm(threadId);
  void voice.join(threadId, 'answer');
}

export function declineCall(threadId: ID) {
  send({ op: 'call.decline', threadId });
  drop(threadId);
}

function drop(threadId: ID) {
  setState((s) => {
    const calls = { ...s.calls };
    delete calls[threadId];
    return { calls };
  });
}

/** Conversas em que estão me ligando agora. */
export function incoming(s: State, inCall: ID | null): ID[] {
  return Object.entries(s.calls)
    .filter(([id, c]) => c.from !== s.me?.id && id !== inCall && s.dms[id] && !s.blocked.includes(c.from))
    .map(([id]) => id);
}

export function startCalls() {
  let playing: 'in' | 'out' | null = null;
  let stop: (() => void) | null = null;
  const notes = new Map<ID, { close(): void }>();
  const timers = new Map<ID, ReturnType<typeof setTimeout>>();

  const sync = () => {
    const s = get();
    const here = useVoice.getState().channelId;
    const ringing = incoming(s, here);
    const quiet = !settings().soundCalls || settings().presence === 'dnd';

    const next = ringing.length && !quiet ? 'in' : here && s.calls[here]?.from === s.me?.id && !ringing.length ? 'out' : null;
    if (next !== playing) {
      stop?.();
      stop = next ? ringTone(next) : null;
      playing = next;
    }

    for (const [id, n] of notes) {
      if (!ringing.includes(id)) {
        n.close();
        notes.delete(id);
      }
    }
    // rede caiu bem na hora: a chamada não fica na tela para sempre
    for (const [id, t] of timers) {
      if (!s.calls[id]) {
        clearTimeout(t);
        timers.delete(id);
      }
    }
    for (const [id, c] of Object.entries(s.calls)) {
      if (timers.has(id)) continue;
      const left = c.until - (Date.now() + s.clockOffset) + 1500;
      timers.set(
        id,
        setTimeout(() => {
          timers.delete(id);
          drop(id);
        }, Math.max(0, left)),
      );
    }

    if (document.hasFocus() && !document.hidden) return;
    for (const id of ringing) {
      if (notes.has(id) || settings().presence === 'dnd') continue;
      if (settings().flashTaskbar) window.eloDesktop?.flashFrame();
      if (pushCovers()) continue; // já chegou pelo servidor
      const from = s.calls[id].from;
      const n = systemNotice({
        title: `${nameOf(s, from)} está te ligando`,
        body: 'Abra a Sintonia para atender.',
        tag: `call:${id}`,
        icon: s.users[from]?.avatar || undefined,
        sticky: true,
        go: id,
        onClick: () => {
          bringToFront();
          openDm(id);
        },
      });
      if (n) notes.set(id, n);
    }
  };

  useStore.subscribe((s, prev) => {
    if (s.calls !== prev.calls || s.blocked !== prev.blocked || s.me !== prev.me) sync();
  });
  useVoice.subscribe((v, prev) => {
    if (v.channelId !== prev.channelId) sync();
  });
  useSettings.subscribe((s, prev) => {
    if (s.presence !== prev.presence || s.soundCalls !== prev.soundCalls) sync();
  });
}

/** A conversa está chamando? 'in' = para mim, 'out' = eu liguei. */
export function useRinging(threadId: ID): 'in' | 'out' | null {
  const from = useStore((s) => s.calls[threadId]?.from);
  const me = useStore((s) => s.me?.id);
  return !from ? null : from === me ? 'out' : 'in';
}
