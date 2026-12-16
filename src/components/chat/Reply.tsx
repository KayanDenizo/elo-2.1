// Responder: a citação em cima da resposta (clicar leva até a original) e a
// faixa em cima do campo enquanto a resposta é escrita.
import { ArrowBendUpLeft, Bell, BellSlash, GifIcon, Image, Microphone, X } from '@phosphor-icons/react';
import type { ID, ReplyRef } from '../../../shared/protocol.ts';
import { decodeRoleMentions } from '../../../shared/perms.ts';
import { goToMessage, replyRef } from '../../lib/actions.ts';
import { get, nameOf, setReplying, useStore, type ChatMessage } from '../../lib/store.ts';
import { setSwipeReply } from '../../lib/touch.ts';
import { Avatar, IconButton } from '../ui/index.tsx';

/** Começa a responder esta mensagem. */
export function startReply(m: ChatMessage) {
  // avisar já vem ligado, menos quando respondo a mim mesmo
  setReplying(m.channelId, { ref: replyRef(m), ping: m.authorId !== get().me?.id });
}

// Arrastar a mensagem para a esquerda (celular) também responde.
setSwipeReply((id) => {
  const s = get();
  const here = s.view.kind === 'dm' ? s.view.threadId : s.view.kind === 'server' ? s.view.channelId : null;
  const m = here && s.history[here]?.items.find((x) => x.id === id);
  if (m) startReply(m);
});

/** Uma linha só, sem as marcas do markdown e sem entregar spoiler. */
function plain(text: string) {
  return text
    .replace(/\|\|[\s\S]+?(\|\||$)/g, '▒▒▒▒')
    .replace(/```[a-z]*\n?|`|\*\*|__|~~/gi, '')
    .replace(/^\s*(?:#{1,3}|>)\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function Snippet({ reply, serverId }: { reply: ReplyRef; serverId?: ID }) {
  const roles = useStore((s) => (serverId ? s.servers[serverId]?.roles : undefined));
  if (reply.kind === 'gif') {
    return (
      <span className="reply-text is-kind">
        <GifIcon size={17} weight="bold" /> GIF
      </span>
    );
  }
  if (reply.kind === 'voice') {
    return (
      <span className="reply-text is-kind">
        <Microphone size={14} weight="bold" /> Recado de voz
      </span>
    );
  }
  if (reply.kind === 'image') {
    return (
      <span className="reply-text is-kind">
        <Image size={14} weight="bold" /> Imagem
      </span>
    );
  }
  return <span className="reply-text">{plain(decodeRoleMentions(reply.text, roles ?? []))}</span>;
}

export function ReplyQuote({ reply, channelId, serverId }: { reply: ReplyRef; channelId: ID; serverId?: ID }) {
  const user = useStore((s) => (reply.authorId ? s.users[reply.authorId] : undefined));
  const name = useStore((s) => nameOf(s, reply.authorId, serverId));
  const hidden = useStore((s) => Boolean(reply.authorId && s.blocked.includes(reply.authorId)));
  if (!reply.authorId || hidden) {
    return (
      <span className="reply-quote is-gone">
        <ArrowBendUpLeft size={14} weight="bold" />
        {hidden ? 'Mensagem de alguém que você bloqueou' : 'A mensagem original foi apagada'}
      </span>
    );
  }
  return (
    <button type="button" className="reply-quote" onClick={() => goToMessage(channelId, reply.id)} aria-label={`Resposta a ${name}. Ir para a mensagem original`}>
      <ArrowBendUpLeft size={14} weight="bold" className="reply-arrow" />
      <Avatar user={user} size={18} />
      <b style={{ color: user?.accent }}>{name}</b>
      <Snippet reply={reply} serverId={serverId} />
    </button>
  );
}

/** Em cima do campo: quem estou respondendo, avisar ou não, e desistir. */
export function ReplyBar({ channelId, serverId }: { channelId: ID; serverId?: ID }) {
  const replying = useStore((s) => s.replying[channelId]);
  const me = useStore((s) => s.me?.id);
  const name = useStore((s) => nameOf(s, replying?.ref.authorId, serverId));
  const accent = useStore((s) => (replying?.ref.authorId ? s.users[replying.ref.authorId]?.accent : undefined));
  if (!replying) return null;
  const self = replying.ref.authorId === me;
  return (
    <div className="reply-bar">
      <ArrowBendUpLeft size={15} weight="bold" className="reply-arrow" />
      <button type="button" className="reply-bar-what" onClick={() => goToMessage(channelId, replying.ref.id)} aria-label={`Respondendo a ${name}. Ir para a mensagem`}>
        <span>Respondendo a</span> <b style={{ color: accent }}>{self ? 'você' : name}</b>
        <Snippet reply={replying.ref} serverId={serverId} />
      </button>
      {/* no privado toda mensagem já avisa */}
      {serverId && !self && (
        <IconButton
          label={replying.ping ? `Avisar ${name}: ligado` : `Avisar ${name}: desligado`}
          active={replying.ping}
          onClick={() => setReplying(channelId, { ...replying, ping: !replying.ping })}
        >
          {replying.ping ? <Bell size={16} weight="fill" /> : <BellSlash size={16} weight="bold" />}
        </IconButton>
      )}
      <IconButton label="Desistir de responder (Esc)" onClick={() => setReplying(channelId, null)}>
        <X size={15} weight="bold" />
      </IconButton>
    </div>
  );
}
