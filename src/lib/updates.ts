// Atualização automática, do lado da interface.
//
// O servidor avisa qual versão está publicada (ready.latestApp e o evento
// app.update, na hora em que o dono publica). Se for mais nova que a minha,
// o app confere o latest.yml do servidor e oferece "Atualizar": baixa,
// mostra o progresso e reinicia já na versão nova — sem reinstalar nada.
import { create } from 'zustand';
import { get as getStore, toast, useStore } from './store.ts';
import { useVoice } from './voice/engine.ts';

export type UpdateStatus = 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'latest' | 'error' | 'unsupported';

interface UpdateUi {
  status: UpdateStatus;
  current: string;
  latest: string | null;
  percent: number;
  error: string | null;
  /** clicou em "Atualizar": instala sozinho quando terminar de baixar (se não estiver em call) */
  autoInstall: boolean;
}

export const useUpdate = create<UpdateUi>(() => ({
  status: 'idle',
  current: __APP_VERSION__,
  latest: null,
  percent: 0,
  error: null,
  autoInstall: false,
}));
const set = useUpdate.setState;

/** 3.10.0 > 3.9.2 — comparação numérica, parte por parte. */
export function newer(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return false;
}

let checking: Promise<void> | null = null;

export function checkForUpdate(manual = false): Promise<void> {
  const bridge = window.eloDesktop;
  if (!bridge?.checkUpdate) {
    set({ status: 'unsupported' });
    return Promise.resolve();
  }
  const st = useUpdate.getState().status;
  if (st === 'downloading' || st === 'ready') return Promise.resolve();
  checking ??= (async () => {
    set({ status: 'checking', error: null });
    try {
      const r = await bridge.checkUpdate(getStore().serverUrl);
      if (r.current) set({ current: r.current });
      if (!r.ok) {
        if (r.reason === 'unsupported') set({ status: 'unsupported' });
        else if (r.reason === 'none') set({ status: 'latest' });
        else if (r.reason === 'insecure') set({ status: 'error', error: 'O servidor precisa de HTTPS para mandar atualizações.' });
        else set({ status: 'error', error: r.reason ?? 'Não consegui procurar atualização.' });
        if (manual && r.reason === 'none') toast('Você já está na versão mais nova.', 'ok');
        return;
      }
      if (r.available && r.latest) {
        const wasKnown = useUpdate.getState().latest === r.latest;
        set({ status: 'available', latest: r.latest });
        if (!wasKnown && !manual) toast(`Saiu a Sintonia ${r.latest}. Clique em "Atualizar" lá em cima.`, 'info');
      } else {
        set({ status: 'latest', latest: r.latest ?? null });
        if (manual) toast('Você já está na versão mais nova.', 'ok');
      }
    } catch (err: any) {
      set({ status: 'error', error: err?.message ?? String(err) });
    } finally {
      checking = null;
    }
  })();
  return checking;
}

export async function downloadUpdate() {
  const bridge = window.eloDesktop;
  if (!bridge?.downloadUpdate) return;
  set({ status: 'downloading', percent: 0, error: null, autoInstall: true });
  const ok = await bridge.downloadUpdate();
  if (!ok && useUpdate.getState().status === 'downloading') set({ status: 'error', error: 'O download falhou. Tente de novo.' });
}

export function installUpdate() {
  window.eloDesktop?.installUpdate?.();
}

export function startUpdates() {
  const bridge = window.eloDesktop;
  if (!bridge?.onUpdateEvent) {
    set({ status: 'unsupported' });
    return;
  }
  bridge.onUpdateEvent((e) => {
    if (e.kind === 'progress') set({ percent: e.percent });
    else if (e.kind === 'error') set({ status: 'error', error: e.message });
    else if (e.kind === 'downloaded') {
      set({ status: 'ready', latest: e.version, percent: 100 });
      // Pediu para atualizar e não está numa call: reinicia já. Numa call,
      // espera a pessoa decidir (reiniciar derruba a voz).
      if (useUpdate.getState().autoInstall && !useVoice.getState().channelId) {
        toast('Atualização baixada. Reiniciando…', 'ok');
        setTimeout(installUpdate, 900);
      }
    }
  });

  // Confere quando conecta e sempre que o servidor anunciar uma versão nova.
  let lastSeen: string | null = null;
  useStore.subscribe((s, prev) => {
    const justConnected = s.connection === 'ready' && prev.connection !== 'ready';
    const announced = s.latestApp !== prev.latestApp && s.latestApp !== lastSeen;
    if (!justConnected && !announced) return;
    lastSeen = s.latestApp;
    if (newer(s.latestApp, useUpdate.getState().current)) checkForUpdate();
  });
  // E de tempos em tempos, caso o servidor seja antigo e não avise.
  setInterval(() => {
    if (getStore().connection === 'ready') checkForUpdate();
  }, 60 * 60_000);
}
