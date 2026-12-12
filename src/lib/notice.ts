// Notificação do sistema com a Sintonia aberta em segundo plano. No computador
// é a janela que mostra; no celular o navegador só deixa pelo service worker.
import { isTouch } from './device.ts';
import { settings } from './settings.ts';

interface Notice {
  title: string;
  body: string;
  tag: string;
  icon?: string;
  /** fica na tela até a pessoa resolver */
  sticky?: boolean;
  /** celular: para onde ir ao tocar (o mesmo formato do push) */
  go?: string;
  onClick: () => void;
}

export function systemNotice({ title, body, tag, icon, sticky, go, onClick }: Notice): { close(): void } | null {
  if (!settings().desktopNotifications || !('Notification' in window)) return null;
  if (Notification.permission === 'default' && !isTouch()) {
    void Notification.requestPermission();
    return null;
  }
  if (Notification.permission !== 'granted') return null;
  const opts = { body, tag, icon, silent: true, requireInteraction: sticky };
  if (isTouch()) {
    const shown = navigator.serviceWorker?.getRegistration().then(async (reg) => {
      await reg?.showNotification(title, { ...opts, data: { go } });
      return reg;
    });
    return { close: () => void shown?.then(async (reg) => (await reg?.getNotifications({ tag }))?.forEach((n) => n.close())) };
  }
  const n = new Notification(title, opts);
  n.onclick = () => {
    n.close();
    onClick();
  };
  return n;
}
