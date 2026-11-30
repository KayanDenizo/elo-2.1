// ============================================================================
// Efeitos especiais — as referências a Rick and Morty.
//
//   · "wubba lubba dub dub" no chat (ou o código Konami) → um portal se abre
//     no meio da tela;
//   · "pickle rick"  → chove picles;
//   · "schwifty"     → o app inteiro fica schwifty por uns segundos.
//
// Vale para quem manda e para quem está olhando o canal na hora. Um efeito
// por vez, e "reduzir movimento" troca tudo por um aviso discreto.
// ============================================================================

import { create } from 'zustand';
import type { ServerEvent } from '../../shared/protocol.ts';
import { reducedMotion } from './motion.ts';
import { play } from './sounds.ts';
import { get as getStore, onServerEvent, toast } from './store.ts';

export type FxKind = 'portal' | 'pickles' | 'schwifty';

interface FxState {
  current: { kind: FxKind; caption: string; id: number } | null;
}

export const useFx = create<FxState>(() => ({ current: null }));

const DURATION: Record<FxKind, number> = { portal: 2600, pickles: 3400, schwifty: 2800 };
let seq = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

export function fx(kind: FxKind, caption: string) {
  if (useFx.getState().current) return; // um de cada vez
  if (reducedMotion()) {
    toast(caption, 'info');
    return;
  }
  if (kind === 'portal') play('portal');
  useFx.setState({ current: { kind, caption, id: ++seq } });
  document.documentElement.classList.toggle('fx-schwifty', kind === 'schwifty');
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    document.documentElement.classList.remove('fx-schwifty');
    useFx.setState({ current: null });
  }, DURATION[kind]);
}

const TRIGGERS: { test: RegExp; kind: FxKind; caption: string }[] = [
  { test: /wubba[\s-]*lubba[\s-]*dub[\s-]*dub/i, kind: 'portal', caption: 'Wubba lubba dub dub!' },
  { test: /pickle[\s-]*rick/i, kind: 'pickles', caption: 'Pickle Riiick!' },
  { test: /schwifty/i, kind: 'schwifty', caption: 'Get schwifty!' },
];

function onMessage(e: Extract<ServerEvent, { t: 'message.create' }>) {
  const view = getStore().view;
  const watching = view.kind === 'server' && view.channelId === e.message.channelId;
  // Só mensagem nova, no canal aberto (histórico carregado não dispara nada).
  if (!watching || Date.now() - e.message.createdAt > 15_000) return;
  const hit = TRIGGERS.find((t) => t.test.test(e.message.content));
  if (hit) fx(hit.kind, hit.caption);
}

// ↑ ↑ ↓ ↓ ← → ← → B A
const KONAMI = ['arrowup', 'arrowup', 'arrowdown', 'arrowdown', 'arrowleft', 'arrowright', 'arrowleft', 'arrowright', 'b', 'a'];

export function startFx() {
  onServerEvent((e) => {
    if (e.t === 'message.create') onMessage(e);
  });

  const recent: string[] = [];
  window.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable="true"]')) return;
    recent.push(e.key.toLowerCase());
    if (recent.length > KONAMI.length) recent.shift();
    if (recent.join() === KONAMI.join()) {
      recent.length = 0;
      fx('portal', 'Wubba lubba dub dub!');
    }
  });
}
