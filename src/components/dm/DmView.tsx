// ============================================================================
// Conversa privada: a mesma lista e o mesmo compositor dos canais, com o
// cabeçalho da pessoa no lugar do nome do canal.
// ============================================================================

import { useEffect, useState } from 'react';
import type { ID } from '../../../shared/protocol.ts';
import { loadMessages } from '../../lib/actions.ts';
import { PRESENCE_LABEL } from '../../lib/format.ts';
import { setBlocked } from '../../lib/safety.ts';
import { get, markRead, openModal, setState, takeUnreadMarker, useStore } from '../../lib/store.ts';
import { DropOverlay, useImageDrop } from '../chat/Attachments.tsx';
import { Composer, MessageList, SearchButton } from '../chat/ChatView.tsx';
import { PinsButton } from '../chat/Pins.tsx';
import { HeadNews } from '../shell/WhatsNew.tsx';
import { Avatar, Button } from '../ui/index.tsx';
import { BackButton } from '../shell/BackButton.tsx';
import { CallButton, CallStage } from './Call.tsx';

export function DmView({ threadId }: { threadId: ID }) {
  const thread = useStore((s) => s.dms[threadId]);
  const user = useStore((s) => (thread ? s.users[thread.userId] : undefined));
  const status = useStore((s) => (thread ? (s.presence[thread.userId] ?? 'offline') : 'offline'));
  const blocked = useStore((s) => Boolean(thread && s.blocked.includes(thread.userId)));
  const [marker] = useState(() => takeUnreadMarker(threadId));
  const drop = useImageDrop(threadId);

  useEffect(() => {
    if (!get().history[threadId]?.loaded) loadMessages(threadId);
    return () => {
      if (get().editing) setState({ editing: null });
    };
  }, [threadId]);

  // Aberta e com a janela em foco = lida.
  const lastId = thread?.lastMessageId;
  useEffect(() => {
    if (document.hasFocus()) markRead(threadId);
    const onFocus = () => markRead(threadId);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [threadId, lastId]);

  if (!thread) return null;
  const name = user?.displayName ?? 'alguém';
  return (
    <div className="chat is-dm" {...(blocked ? {} : drop.props)}>
      <DropOverlay on={drop.over && !blocked} where={`para ${name}`} />
      <header className="chat-head">
        <BackButton />
        <button className="dm-head" onClick={() => openModal({ kind: 'profile', userId: thread.userId })}>
          <Avatar user={user} size={28} status={status} ring="var(--ink-2)" />
          <h1 className="chat-title">{name}</h1>
          <span className="dm-handle mono">@{user?.username}</span>
        </button>
        {user?.statusText ? (
          <>
            <i className="chat-head-sep" />
            <p className="chat-topic">{user.statusText}</p>
          </>
        ) : (
          <span className="dm-presence">{PRESENCE_LABEL[status]}</span>
        )}
        <span className="grow" />
        <SearchButton />
        <PinsButton />
        {!blocked && <CallButton userId={thread.userId} threadId={threadId} />}
        <HeadNews />
      </header>
      <CallStage threadId={threadId} />
      <MessageList channelId={threadId} marker={marker} start={<DmStart userId={thread.userId} />} />
      {blocked ? (
        <div className="dm-blocked">
          <span>Você bloqueou {name}. Vocês não trocam mensagem enquanto isso.</span>
          <Button size="sm" variant="ghost" onClick={() => setBlocked(thread.userId, false)}>
            Desbloquear
          </Button>
        </div>
      ) : (
        <Composer channelId={threadId} channelName={name} placeholder={`Mensagem para @${user?.username ?? name}`} />
      )}
    </div>
  );
}

function DmStart({ userId }: { userId: ID }) {
  const user = useStore((s) => s.users[userId]);
  return (
    <div className="channel-start is-dm">
      <Avatar user={user} size={72} ring="var(--ink-2)" />
      <h2>{user?.displayName}</h2>
      <p>
        Começo da conversa no privado com <b>@{user?.username}</b>. Só vocês dois veem o que estiver aqui.
      </p>
    </div>
  );
}
