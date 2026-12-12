// Som, notificação do sistema e piscar a barra de tarefas quando chega
// mensagem num canal que a pessoa não está olhando.
import { notePreview } from '../../shared/preview.ts';
import { settings } from './settings.ts';
import { play } from './sounds.ts';
import { get, isDmUnread, nameOf, onServerEvent, pingsMe } from './store.ts';
import { goToMessage } from './actions.ts';
import { isPaused } from './privacy.ts';
import { systemNotice } from './notice.ts';
import { pushCovers } from './push.ts';
import { bringToFront } from './window.ts';

export function startNotifications() {
  return onServerEvent((e) => {
    if (e.t !== 'message.create') return;
    const s = get();
    if (!s.me || e.message.authorId === s.me.id || s.blocked.includes(e.message.authorId)) return;
    if (e.message.call?.answered) return; // já falaram
    if (isPaused(s)) return; // a mensagem espera na conversa, em silêncio
    const ch = s.channels[e.message.channelId];
    const dm = s.dms[e.message.channelId];
    // Num canal de voz, "estar vendo" é estar na sala COM o chat dela aberto.
    const viewing = dm
      ? s.view.kind === 'dm' && s.view.threadId === dm.id
      : s.view.kind === 'server' && s.view.channelId === e.message.channelId && (ch?.type !== 'voice' || s.voiceChatOpen);
    if (dm && e.message.call && !isDmUnread(s, dm)) return; // ligação que eu mesmo recusei
    const focused = document.hasFocus() && !document.hidden;
    if (viewing && focused) return;
    const pinged = !dm && pingsMe(s, e.message);
    // "Não perturbe" silencia os canais; mensagem no privado ainda pisca a barra.
    if (s.presence[s.me.id] === 'dnd' && !dm) return;

    // o servidor já mandou a notificação para este aparelho, com o som do sistema
    if ((dm || pinged) && pushCovers()) return;

    play(pinged ? 'mention' : 'message');
    const cfg = settings();
    if (!focused && cfg.flashTaskbar) window.eloDesktop?.flashFrame();
    if (focused) return;
    const replied = e.message.reply?.authorId === s.me.id;
    const where = dm ? '(no privado)' : ch?.type === 'voice' ? `no chat da sala ${ch.name}` : `em #${ch?.name ?? '…'}`;
    systemNotice({
      title: `${nameOf(s, e.author.id, ch?.serverId, e.author.displayName)} ${replied ? 'te respondeu ' : pinged ? 'te chamou ' : ''}${where}`,
      body: notePreview(e.message, (ch && s.servers[ch.serverId]?.roles) || []),
      tag: e.message.channelId,
      icon: e.author.avatar || undefined,
      go: `${e.message.channelId}:${e.message.id}`,
      onClick: () => {
        bringToFront();
        void goToMessage(e.message.channelId, e.message.id);
      },
    });
  });
}
