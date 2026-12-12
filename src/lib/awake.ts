// Tela acesa enquanto a pessoa está numa sala ou ligação pelo celular: quando a
// tela apaga, o sistema costuma cortar o microfone do navegador.
import { isTouch } from './device.ts';
import { useSettings } from './settings.ts';
import { useVoice } from './voice/engine.ts';

export const canKeepAwake = () => !window.eloDesktop && isTouch() && 'wakeLock' in navigator;

export function startAwake() {
  if (!('wakeLock' in navigator) || window.eloDesktop) return;
  let lock: WakeLockSentinel | null = null;
  let asking = false;

  const sync = async () => {
    const want = isTouch() && useSettings.getState().keepAwake && Boolean(useVoice.getState().channelId) && !document.hidden;
    if (!want) {
      void lock?.release().catch(() => {});
      lock = null;
      return;
    }
    if (asking || (lock && !lock.released)) return;
    asking = true;
    try {
      lock = await navigator.wakeLock.request('screen');
    } catch {
      lock = null; // bateria fraca: o celular recusa, e tudo bem
    }
    asking = false;
    if (!useVoice.getState().channelId || document.hidden) void sync(); // saiu enquanto pedia
  };

  useVoice.subscribe((v, prev) => {
    if (v.channelId !== prev.channelId) void sync();
  });
  useSettings.subscribe((s, prev) => {
    if (s.keepAwake !== prev.keepAwake) void sync();
  });
  document.addEventListener('visibilitychange', () => void sync()); // o sistema solta sozinho ao sair do app
}
