import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { SPEAKING_THRESHOLD, subscribeLevel } from './voice/levels.ts';

/** true enquanto o nível passa do limiar — com 250 ms de "segura" para não piscar. */
export function useSpeaking(levelKey: string | null): boolean {
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    if (!levelKey) return setSpeaking(false);
    let current = false;
    let holdUntil = 0;
    return subscribeLevel(levelKey, (level) => {
      const now = performance.now();
      if (level >= SPEAKING_THRESHOLD) holdUntil = now + 250;
      const next = now < holdUntil;
      if (next !== current) {
        current = next;
        setSpeaking(next);
      }
    });
  }, [levelKey]);
  return speaking;
}

export interface Devices {
  inputs: MediaDeviceInfo[];
  outputs: MediaDeviceInfo[];
  cameras: MediaDeviceInfo[];
}

export function useDevices(): Devices & { refresh: () => void } {
  const [devices, setDevices] = useState<Devices>({ inputs: [], outputs: [], cameras: [] });
  const refresh = useCallback(async () => {
    try {
      // Sem permissão o navegador esconde os nomes; pedir uma vez resolve.
      let list = await navigator.mediaDevices.enumerateDevices();
      if (list.some((d) => d.kind === 'audioinput' && !d.label)) {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
        s?.getTracks().forEach((t) => t.stop());
        list = await navigator.mediaDevices.enumerateDevices();
      }
      setDevices({
        inputs: list.filter((d) => d.kind === 'audioinput'),
        outputs: list.filter((d) => d.kind === 'audiooutput'),
        cameras: list.filter((d) => d.kind === 'videoinput'),
      });
    } catch {}
  }, []);
  useEffect(() => {
    refresh();
    navigator.mediaDevices?.addEventListener?.('devicechange', refresh);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', refresh);
  }, [refresh]);
  return { ...devices, refresh };
}

let capsPromise: Promise<{ platform: string; appAudio: boolean; version: string }> | null = null;
export function useCapabilities() {
  const [caps, setCaps] = useState<{ desktop: boolean; appAudio: boolean; platform: string }>({
    desktop: Boolean(window.eloDesktop),
    appAudio: false,
    platform: window.eloDesktop?.platform || 'web',
  });
  useEffect(() => {
    if (!window.eloDesktop) return;
    capsPromise ??= window.eloDesktop.capabilities();
    capsPromise.then((c) => setCaps({ desktop: true, appAudio: c.appAudio, platform: c.platform }));
  }, []);
  return caps;
}

/** Inclinação 3D que segue o cursor — usada nos ícones de servidor e cartões. */
export function useTilt<T extends HTMLElement>(max = 14) {
  const ref = useRef<T>(null);
  const onPointerMove = useCallback(
    (e: ReactPointerEvent<T>) => {
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      el.style.setProperty('--ry', `${x * max}deg`);
      el.style.setProperty('--rx', `${-y * max}deg`);
      el.style.setProperty('--gx', `${(x + 0.5) * 100}%`);
      el.style.setProperty('--gy', `${(y + 0.5) * 100}%`);
    },
    [max],
  );
  const onPointerLeave = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--rx', '0deg');
  }, []);
  return { ref, onPointerMove, onPointerLeave };
}

export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(iv);
  }, [intervalMs]);
  return now;
}
