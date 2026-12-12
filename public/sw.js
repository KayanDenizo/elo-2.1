// A parte da Sintonia que o navegador acorda com ela fechada. Só mostra a
// notificação e abre a conversa certa ao tocar. Não guarda página nenhuma:
// o app sempre vem do servidor, então nunca fica preso numa versão velha.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

self.addEventListener('push', (e) => {
  let note = {};
  try {
    note = e.data.json();
  } catch {}
  e.waitUntil(show(note));
});

async function show({ title = 'Sintonia', body = '', tag = 'sintonia', go = '', again, until }) {
  if (until && until < Date.now()) body = 'Tentou te ligar.';
  const calling = Boolean(until && until > Date.now());
  await self.registration.showNotification(title, {
    body,
    tag,
    renotify: Boolean(again),
    icon: 'icons/icon-192.png',
    badge: 'icons/badge-96.png',
    requireInteraction: calling,
    ...(calling ? { vibrate: [300, 180, 300, 180, 300, 700, 300, 180, 300] } : {}),
    data: { go, calling },
  });
  if (tag !== 'teste') self.navigator.setAppBadge?.().catch(() => {});
  if (!calling) return;
  // parou de tocar: o aviso de ligação sai (a "perdida" chega depois, no lugar dele)
  await wait(until - Date.now());
  for (const n of await self.registration.getNotifications({ tag })) if (n.data?.calling) n.close();
}

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const go = e.notification.data?.go ?? '';
  e.waitUntil(open(go));
});

async function open(go) {
  const here = new URL('./', self.location.href).href;
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const app = windows.find((w) => w.url.startsWith(here));
  if (app) {
    await app.focus().catch(() => {});
    return app.postMessage({ go });
  }
  return self.clients.openWindow(go ? `${here}?ir=${encodeURIComponent(go)}` : here);
}
