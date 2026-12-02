// Som, notificação do sistema e piscar a barra de tarefas quando chega
// mensagem num canal que a pessoa não está olhando.
import { settings } from './settings.ts';
import { play } from './sounds.ts';
import { get, onServerEvent, openChannel, setVoiceChat } from './store.ts';

export function startNotifications() {
  return onServerEvent((e) => {
    if (e.t !== 'message.create') return;
    const s = get();
    if (!s.me || e.message.authorId === s.me.id) return;
    const ch = s.channels[e.message.channelId];
    // Num canal de voz, "estar vendo" é estar na sala COM o chat dela aberto.
    const viewing = s.view.kind === 'server' && s.view.channelId === e.message.channelId && (ch?.type !== 'voice' || s.voiceChatOpen);
    const focused = document.hasFocus() && !document.hidden;
    if (viewing && focused) return;
    if (s.presence[s.me.id] === 'dnd') return;

    play('message');
    const cfg = settings();
    if (!focused && cfg.flashTaskbar) window.eloDesktop?.flashFrame();
    if (!focused && cfg.desktopNotifications && 'Notification' in window) {
      const channel = s.channels[e.message.channelId];
      const show = () => {
        const where = channel?.type === 'voice' ? `no chat da sala ${channel.name}` : `em #${channel?.name ?? '…'}`;
        const n = new Notification(`${e.author.displayName} ${where}`, {
          body: e.message.content.slice(0, 180),
          silent: true,
          tag: e.message.channelId,
          icon: e.author.avatar || undefined,
        });
        n.onclick = () => {
          window.focus();
          if (channel?.type === 'voice') setVoiceChat(true);
          openChannel(e.message.channelId);
        };
      };
      if (Notification.permission === 'granted') show();
      else if (Notification.permission === 'default') Notification.requestPermission().then((p) => p === 'granted' && show());
    }
  });
}
