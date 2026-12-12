// Chat da sala de voz: a mesma conversa de um canal de texto, numa coluna ao
// lado do palco. Serve para o que não dá para falar — link, print, o nome do
// jogo — e fica salvo depois que a call acaba.
import { ChatCircleDots, X } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import type { ID } from '../../../shared/protocol.ts';
import { loadMessages } from '../../lib/actions.ts';
import { get, markRead, takeUnreadMarker, useStore } from '../../lib/store.ts';
import { DropOverlay, useImageDrop } from '../chat/Attachments.tsx';
import { Composer, MessageList } from '../chat/ChatView.tsx';
import { IconButton } from '../ui/index.tsx';
import { PaneGrip } from '../ui/PaneGrip.tsx';

export function VoiceChatPanel({ channelId, leaving, onClose }: { channelId: ID; leaving: boolean; onClose: () => void }) {
  const channel = useStore((s) => s.channels[channelId]);
  // Onde a pessoa tinha parado de ler — capturado ao abrir.
  const [marker] = useState(() => takeUnreadMarker(channelId));

  useEffect(() => {
    if (!get().history[channelId]?.loaded) loadMessages(channelId);
  }, [channelId]);

  // Aberto e com a janela em foco = lido.
  const lastId = channel?.lastMessageId;
  useEffect(() => {
    if (document.hasFocus()) markRead(channelId);
    const onFocus = () => markRead(channelId);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [channelId, lastId]);

  const drop = useImageDrop(channelId);
  if (!channel) return null;
  return (
    <aside className={`radio vchat${leaving ? ' is-leaving' : ''}`} data-pane="side" aria-label={`Chat da sala ${channel.name}`} {...drop.props}>
      <PaneGrip pane="side" label="Largura do chat da sala" />
      <DropOverlay on={drop.over} where="no chat da sala" />
      <header className="radio-head">
        <ChatCircleDots size={18} weight="fill" className="radio-head-icon" />
        <h2 className="radio-title">Chat da sala</h2>
        <span className="grow" />
        <IconButton label="Fechar chat" tipSide="bottom" onClick={onClose}>
          <X size={17} weight="bold" />
        </IconButton>
      </header>
      <MessageList channelId={channelId} marker={marker} />
      <Composer channelId={channelId} channelName={channel.name} compact />
    </aside>
  );
}
