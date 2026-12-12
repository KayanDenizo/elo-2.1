// Atalhos de teclado: o que cada um faz, qual é a tecla (a pessoa pode trocar) e,
// no app instalado, os que continuam valendo com outra janela na frente.
// Uma combinação é guardada assim: "Ctrl+Shift+KeyM".
import { setState, channelsOf, get, openChannel } from './store.ts';
import { settings, useSettings } from './settings.ts';
import { useVoice, voice } from './voice/engine.ts';

export type ShortcutId = 'mute' | 'deafen' | 'hangup' | 'camera' | 'prev' | 'next' | 'settings';

interface Shortcut {
  id: ShortcutId;
  label: string;
  combo: string | null;
  /** vale também com a Sintonia em segundo plano (só em chamada, só no app) */
  background?: boolean;
  run: () => void;
}

function stepChannel(dir: 1 | -1) {
  const s = get();
  if (s.view.kind !== 'server') return;
  const here = s.view.channelId;
  const list = channelsOf(s, s.view.serverId).filter((c) => c.type !== 'voice');
  const next = list[(list.findIndex((c) => c.id === here) + dir + list.length) % list.length];
  if (next) openChannel(next.id);
}

const inCall = () => useVoice.getState().status !== 'idle';

export const SHORTCUTS: Shortcut[] = [
  { id: 'mute', label: 'Silenciar / ligar microfone', combo: 'Ctrl+Shift+KeyM', background: true, run: () => voice.setMuted(!useVoice.getState().muted) },
  { id: 'deafen', label: 'Ensurdecer / voltar a ouvir', combo: 'Ctrl+Shift+KeyD', background: true, run: () => voice.setDeafened(!useVoice.getState().deafened) },
  { id: 'hangup', label: 'Sair da chamada', combo: null, background: true, run: () => inCall() && voice.leave() },
  { id: 'camera', label: 'Ligar / desligar a câmera', combo: null, run: () => inCall() && void voice.toggleCamera() },
  { id: 'prev', label: 'Canal de texto anterior', combo: 'Alt+ArrowUp', run: () => stepChannel(-1) },
  { id: 'next', label: 'Próximo canal de texto', combo: 'Alt+ArrowDown', run: () => stepChannel(1) },
  { id: 'settings', label: 'Abrir configurações', combo: 'Ctrl+Comma', run: () => setState({ settingsOpen: 'account' }) },
];

/** A tecla de agora: a que a pessoa escolheu ou a de fábrica. null = sem atalho. */
export function comboOf(id: ShortcutId, keys = settings().keys): string | null {
  const own = keys[id];
  return own !== undefined ? own : (SHORTCUTS.find((s) => s.id === id)?.combo ?? null);
}

// ----------------------------------------------------------- combinação --
const MODS = /^(Control|Shift|Alt|Meta|OS|AltGraph|CapsLock|NumLock|Fn)/;
/** Teclas que servem sozinhas: ninguém escreve com elas. */
const ALONE = /^(F([1-9]|1\d|2[0-4])|Insert|Pause|ScrollLock|Numpad\w+|Media\w+|AudioVolume\w+)$/;
/** Do Windows, do navegador ou do próprio campo de texto. */
const TAKEN = new Set([
  ...['KeyC', 'KeyV', 'KeyX', 'KeyA', 'KeyZ', 'KeyY', 'KeyW', 'KeyT', 'KeyN', 'KeyR', 'KeyP', 'KeyF', 'KeyS', 'Tab', 'F4', 'F5'].map((c) => `Ctrl+${c}`),
  ...['KeyI', 'KeyJ', 'KeyC', 'KeyR', 'KeyT', 'KeyN', 'KeyW', 'KeyV', 'Escape', 'Tab'].map((c) => `Ctrl+Shift+${c}`),
  ...['F4', 'Tab', 'Escape', 'Space'].map((c) => `Alt+${c}`),
  'Alt+Shift+ArrowUp', // muda a ordem dos canais, fixados e tarefas
  'Alt+Shift+ArrowDown',
  'F5',
  'F11',
  'F12',
]);

export function comboFrom(e: KeyboardEvent): string | null {
  if (!e.code || MODS.test(e.code) || MODS.test(e.key)) return null;
  if (e.getModifierState('AltGraph')) return null; // AltGr + tecla escreve um símbolo (/, ?, €…)
  // letra: vale a que está escrita na tecla, não a posição (há teclados com o M em outro lugar)
  const code = /^[a-z]$/i.test(e.key) ? `Key${e.key.toUpperCase()}` : e.code;
  return [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', code].filter(Boolean).join('+');
}

/** Por que esta combinação não serve (null = serve). */
export function comboProblem(combo: string): string | null {
  const parts = combo.split('+');
  const code = parts.at(-1)!;
  if (TAKEN.has(combo)) return 'Essa combinação já é do sistema. Tente outra.';
  if (ALONE.test(code)) return null;
  if (!parts.includes('Ctrl') && !parts.includes('Alt')) return 'Junte com Ctrl ou Alt, senão ela dispara enquanto você escreve.';
  return null;
}

const NAMES: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Comma: ',', Period: '.', Slash: ';', Semicolon: 'Ç', Quote: '~',
  Backquote: "'", Minus: '-', Equal: '=', BracketLeft: '´', BracketRight: '[', Backslash: ']', IntlBackslash: '\\', IntlRo: '/',
  Space: 'Espaço', Enter: 'Enter', Backspace: 'Apagar', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'Page Up', PageDown: 'Page Down',
  Pause: 'Pause', ScrollLock: 'Scroll Lock', Tab: 'Tab', Escape: 'Esc',
};
// O que está escrito na tecla deste teclado, quando o navegador sabe dizer.
let layout: { get(code: string): string | undefined } | null = null;
void (navigator as any).keyboard?.getLayoutMap?.().then(
  (map: typeof layout) => (layout = map),
  () => {},
);

export function comboKeys(combo: string | null): string[] {
  if (!combo) return [];
  return combo.split('+').map((p) => {
    if (p === 'Ctrl' || p === 'Alt' || p === 'Shift') return p;
    if (/^Key[A-Z]$/.test(p)) return p.slice(3);
    if (/^Digit\d$/.test(p)) return p.slice(5);
    if (p.startsWith('Numpad')) return `Num ${p.slice(6).replace('Add', '+').replace('Subtract', '-').replace('Multiply', '*').replace('Divide', '/').replace('Decimal', ',')}`;
    const own = NAMES[p] && p.length > 5 && !/Arrow|Page|Space|Enter|Back(space)|Delete|Insert|Scroll|Escape/.test(p) ? layout?.get(p) : undefined;
    return own ? own.toUpperCase() : (NAMES[p] ?? p);
  });
}
/** "Ctrl+Shift+M", para as dicas dos botões. */
export const comboLabel = (combo: string | null) => comboKeys(combo).join('+');
export const useComboLabel = (id: ShortcutId) => useSettings((s) => comboLabel(comboOf(id, s.keys)));

// ------------------------------------------------- em segundo plano --------
const ELECTRON: Record<string, string> = {
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", Backquote: '`',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Space: 'Space', Enter: 'Return', Backspace: 'Backspace', Delete: 'Delete',
  Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', ScrollLock: 'Scrolllock', NumpadAdd: 'numadd', NumpadSubtract: 'numsub',
  NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec', MediaPlayPause: 'MediaPlayPause', MediaTrackNext: 'MediaNextTrack',
  MediaTrackPrevious: 'MediaPreviousTrack', MediaStop: 'MediaStop',
};
/** A mesma combinação do jeito que o Electron entende (null = ele não consegue). */
export function accelerator(combo: string): string | null {
  const parts = combo.split('+');
  const code = parts.pop()!;
  const key = /^Key[A-Z]$/.test(code) ? code.slice(3) : /^Digit\d$/.test(code) ? code.slice(5) : /^F\d+$/.test(code) ? code : /^Numpad\d$/.test(code) ? `num${code.slice(6)}` : ELECTRON[code];
  return key ? [...parts, key].join('+') : null;
}

let recording = false;
let turn = 0;

async function syncBackground() {
  const bridge = window.eloDesktop;
  if (!bridge?.globalKeys) return;
  const s = settings();
  const on = s.keysBackground && !recording && inCall();
  const list: { id: string; accelerator: string }[] = [];
  const unknown: string[] = []; // teclas que o Windows não deixa pegar de fora
  for (const x of on ? SHORTCUTS.filter((k) => k.background) : []) {
    const combo = comboOf(x.id, s.keys);
    if (!combo) continue;
    const acc = accelerator(combo);
    if (acc) list.push({ id: x.id, accelerator: acc });
    else unknown.push(x.id);
  }
  const mine = ++turn;
  const failed = await bridge.globalKeys(list).catch(() => [] as string[]);
  if (mine === turn && !recording) setState({ busyKeys: [...failed, ...unknown] });
}

/** Enquanto a pessoa grava uma combinação nova, nenhuma das atuais dispara. */
export function setRecording(on: boolean) {
  recording = on;
  void syncBackground();
}

export function startShortcuts() {
  const run = (id: string) => SHORTCUTS.find((s) => s.id === id)?.run();
  window.addEventListener('keydown', (e) => {
    if (recording || e.repeat || !get().me) return;
    const combo = comboFrom(e);
    if (!combo) return;
    const hit = SHORTCUTS.find((s) => comboOf(s.id) === combo);
    if (!hit) return;
    e.preventDefault();
    hit.run();
  });
  window.eloDesktop?.onGlobalKey?.(run);
  useSettings.subscribe((s, prev) => {
    if (s.keys !== prev.keys || s.keysBackground !== prev.keysBackground) void syncBackground();
  });
  useVoice.subscribe((v, prev) => {
    if ((v.status === 'idle') !== (prev.status === 'idle')) void syncBackground();
  });
  void syncBackground();
}
