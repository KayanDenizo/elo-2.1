import { Hash, PaperPlaneRight, PencilSimple, Trash, UsersThree } from '@phosphor-icons/react';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { LIMITS, type ID, type Message } from '../../../shared/protocol.ts';
import { deleteMessage, editMessage, loadMessages, sendMessage } from '../../lib/actions.ts';
import { fmtDay, fmtFull, fmtStamp, fmtTime, sameDay } from '../../lib/format.ts';
import { useSettings } from '../../lib/settings.ts';
import { send } from '../../lib/socket.ts';
import { get, markRead, openMenu, openModal, setState, toast, useStore } from '../../lib/store.ts';
import { Avatar, IconButton } from '../ui/index.tsx';
import { mentionsMe, renderMarkdown } from './markdown.tsx';

export function ChatView({ channelId }: { channelId: ID }) {
  const channel = useStore((s) => s.channels[channelId]);
  const memberList = useStore((s) => s.memberList);
  const [editing, setEditing] = useState<ID | null>(null);

  useEffect(() => {
    const h = get().history[channelId];
    if (!h?.loaded) loadMessages(channelId);
    setEditing(null);
  }, [channelId]);

  // Lida enquanto está aberta e a janela tem foco.
  const lastId = channel?.lastMessageId;
  useEffect(() => {
    if (document.hasFocus()) markRead(channelId);
    const onFocus = () => markRead(channelId);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [channelId, lastId]);

  if (!channel) return null;
  return (
    <div className="chat">
      <header className="chat-head">
        <Hash size={20} weight="bold" className="chat-head-icon" />
        <h1 className="chat-title">{channel.name}</h1>
        {channel.topic && (
          <>
            <i className="chat-head-sep" />
            <p className="chat-topic" title={channel.topic}>
              {channel.topic}
            </p>
          </>
        )}
        <span className="grow" />
        <IconButton
          label={memberList ? 'Esconder membros' : 'Mostrar membros'}
          active={memberList}
          tipSide="bottom"
          onClick={() => setState({ memberList: !memberList })}
        >
          <UsersThree size={20} weight="bold" />
        </IconButton>
      </header>
      <MessageList channelId={channelId} editing={editing} setEditing={setEditing} />
      <Composer channelId={channelId} channelName={channel.name} onEditLast={setEditing} />
    </div>
  );
}

// ------------------------------------------------------------- lista -----
function MessageList({ channelId, editing, setEditing }: { channelId: ID; editing: ID | null; setEditing: (id: ID | null) => void }) {
  const history = useStore((s) => s.history[channelId]);
  const channel = useStore((s) => s.channels[channelId]);
  const density = useSettings((s) => s.density);
  const fontSize = useSettings((s) => s.chatFontSize);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const prevHeight = useRef(0);
  const items = history?.items ?? [];

  // Gruda no fim quando chega mensagem nova (se a pessoa já estava no fim);
  // ao carregar antigas, mantém a posição de leitura.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (stick.current) el.scrollTop = el.scrollHeight;
    else if (prevHeight.current && el.scrollHeight > prevHeight.current && el.scrollTop < 200) {
      el.scrollTop += el.scrollHeight - prevHeight.current;
    }
    prevHeight.current = el.scrollHeight;
  }, [items.length, channelId]);

  useEffect(() => {
    stick.current = true;
  }, [channelId]);

  const onScroll = () => {
    const el = scroller.current!;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (el.scrollTop < 120 && history?.hasMore && !history.loading) {
      prevHeight.current = el.scrollHeight;
      loadMessages(channelId, true);
    }
  };

  const rows = useMemo(() => {
    const out: ({ kind: 'day'; ts: number; key: string } | { kind: 'msg'; m: Message; head: boolean; key: string })[] = [];
    let prev: Message | null = null;
    for (const m of items) {
      if (!prev || !sameDay(prev.createdAt, m.createdAt)) out.push({ kind: 'day', ts: m.createdAt, key: `d${m.id}` });
      const head = !prev || prev.authorId !== m.authorId || m.createdAt - prev.createdAt > 6 * 60_000 || !sameDay(prev.createdAt, m.createdAt);
      out.push({ kind: 'msg', m, head, key: m.id });
      prev = m;
    }
    return out;
  }, [items]);

  return (
    <div
      className={`messages density-${density}`}
      ref={scroller}
      onScroll={onScroll}
      style={{ '--msg-size': `${fontSize}px` } as React.CSSProperties}
    >
      {history?.loaded && !history.hasMore && <ChannelStart name={channel?.name ?? ''} />}
      {history?.loading && <div className="messages-loading label">carregando…</div>}
      {rows.map((r) =>
        r.kind === 'day' ? (
          <div key={r.key} className="day-rule" role="separator">
            <span className="label">{fmtDay(r.ts)}</span>
          </div>
        ) : (
          <MessageItem key={r.key} message={r.m} head={r.head} editing={editing === r.m.id} onEdit={setEditing} />
        ),
      )}
      <TypingLine channelId={channelId} />
    </div>
  );
}

function ChannelStart({ name }: { name: string }) {
  return (
    <div className="channel-start">
      <span className="channel-start-icon">
        <Hash size={34} weight="bold" />
      </span>
      <h2>Começo de #{name}</h2>
      <p>Tudo que for dito aqui fica guardado no servidor de vocês. Manda o primeiro "e aí".</p>
    </div>
  );
}

const MessageItem = memo(function MessageItem({
  message: m,
  head,
  editing,
  onEdit,
}: {
  message: Message;
  head: boolean;
  editing: boolean;
  onEdit: (id: ID | null) => void;
}) {
  const author = useStore((s) => s.users[m.authorId]);
  const me = useStore((s) => s.me);
  const canModerate = useStore((s) => {
    const ch = s.channels[m.channelId];
    return ch ? s.servers[ch.serverId]?.role !== 'member' : false;
  });
  const mine = me?.id === m.authorId;
  const mentioned = me ? mentionsMe(m.content, me.username) : false;

  return (
    <article
      className={`msg${head ? ' is-head' : ''}${mentioned ? ' is-mention' : ''}${editing ? ' is-editing' : ''}`}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu({ x: e.clientX, y: e.clientY, kind: 'message', id: m.id });
      }}
    >
      {head ? (
        <button className="msg-avatar" onClick={() => openModal({ kind: 'profile', userId: m.authorId })} aria-label={author?.displayName}>
          <Avatar user={author} size={38} ring="var(--ink-2)" />
        </button>
      ) : (
        <time className="msg-side-time mono" dateTime={new Date(m.createdAt).toISOString()} title={fmtFull(m.createdAt)}>
          {fmtTime(m.createdAt)}
        </time>
      )}
      <div className="msg-body">
        {head && (
          <header className="msg-head">
            <button className="msg-author" style={{ color: author?.accent }} onClick={() => openModal({ kind: 'profile', userId: m.authorId })}>
              {author?.displayName ?? 'alguém'}
            </button>
            <time className="msg-time mono" title={fmtFull(m.createdAt)}>
              {fmtStamp(m.createdAt)}
            </time>
          </header>
        )}
        {editing ? (
          <EditBox message={m} onDone={() => onEdit(null)} />
        ) : (
          <div className="msg-text">
            {renderMarkdown(m.content, me?.username)}
            {m.editedAt && (
              <span className="msg-edited" title={fmtFull(m.editedAt)}>
                (editada)
              </span>
            )}
          </div>
        )}
      </div>
      {!editing && (mine || canModerate) && (
        <div className="msg-tools">
          {mine && (
            <IconButton label="Editar" onClick={() => onEdit(m.id)}>
              <PencilSimple size={16} weight="bold" />
            </IconButton>
          )}
          <IconButton
            label="Apagar"
            danger
            onClick={(e) => {
              if (e.shiftKey) return void deleteMessage(m.id).catch((err) => toast(err.message, 'error'));
              openModal({
                kind: 'confirm',
                title: 'Apagar mensagem?',
                body: 'Some para todo mundo e não tem volta. (Dica: Shift + clique apaga direto.)',
                confirm: 'Apagar',
                danger: true,
                onConfirm: () => deleteMessage(m.id),
              });
            }}
          >
            <Trash size={16} weight="bold" />
          </IconButton>
        </div>
      )}
    </article>
  );
});

function EditBox({ message, onDone }: { message: Message; onDone: () => void }) {
  const [text, setText] = useState(message.content);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const save = async () => {
    const content = text.trim();
    if (!content || content === message.content) return onDone();
    try {
      await editMessage(message.id, content);
      onDone();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };
  return (
    <div className="edit-box">
      <textarea
        ref={ref}
        className="composer-input"
        value={text}
        rows={1}
        maxLength={LIMITS.messageMax}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onDone();
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            save();
          }
        }}
      />
      <p className="edit-hint">
        Esc para cancelar · Enter para salvar
      </p>
    </div>
  );
}

function TypingLine({ channelId }: { channelId: ID }) {
  const names = useStore(
    useShallow((s) => {
      const t = s.typing[channelId] ?? {};
      const now = Date.now();
      return Object.entries(t)
        .filter(([uid, exp]) => exp > now && uid !== s.me?.id)
        .map(([uid]) => s.users[uid]?.displayName ?? 'alguém');
    }),
  );
  if (!names.length) return <div className="typing" />;
  const text =
    names.length === 1
      ? `${names[0]} está digitando`
      : names.length === 2
        ? `${names[0]} e ${names[1]} estão digitando`
        : 'Várias pessoas estão digitando';
  return (
    <div className="typing is-on" aria-live="polite">
      <span className="typing-dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      {text}…
    </div>
  );
}

// -------------------------------------------------------- compositor -----
function Composer({ channelId, channelName, onEditLast }: { channelId: ID; channelName: string; onEditLast: (id: ID) => void }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const lastTyping = useRef(0);
  const drafts = useRef(new Map<ID, string>());

  // Rascunho por canal: trocar de canal não perde o que estava escrito.
  useEffect(() => {
    setText(drafts.current.get(channelId) ?? '');
    ref.current?.focus();
    return () => {
      drafts.current.set(channelId, ref.current?.value ?? '');
    };
  }, [channelId]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = Math.min(el.scrollHeight, 240) + 'px';
  }, [text]);

  const submit = async () => {
    const content = text.trim();
    if (!content || sending) return;
    setSending(true);
    setText('');
    try {
      await sendMessage(channelId, content);
    } catch (err: any) {
      setText(content);
      toast(err.message, 'error');
    } finally {
      setSending(false);
      ref.current?.focus();
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    } else if (e.key === 'ArrowUp' && !text) {
      const me = get().me?.id;
      const mine = [...(get().history[channelId]?.items ?? [])].reverse().find((m) => m.authorId === me);
      if (mine) {
        e.preventDefault();
        onEditLast(mine.id);
      }
    }
  };

  const remaining = LIMITS.messageMax - text.length;

  return (
    <div className="composer">
      <div className="composer-box">
        <textarea
          ref={ref}
          className="composer-input"
          placeholder={`Mensagem em #${channelName}`}
          value={text}
          rows={1}
          maxLength={LIMITS.messageMax}
          onChange={(e) => {
            setText(e.target.value);
            if (e.target.value && Date.now() - lastTyping.current > 2500) {
              lastTyping.current = Date.now();
              send({ op: 'typing', channelId });
            }
          }}
          onKeyDown={onKeyDown}
          aria-label={`Mensagem em #${channelName}`}
        />
        {remaining < 200 && <span className={`composer-count mono${remaining < 0 ? ' is-over' : ''}`}>{remaining}</span>}
        <button className="composer-send" onClick={submit} disabled={!text.trim()} aria-label="Enviar">
          <PaperPlaneRight size={18} weight="fill" />
        </button>
      </div>
      <p className="composer-hint">
        <b>Enter</b> envia · <b>Shift+Enter</b> quebra linha · <b>↑</b> edita a última · <code>**negrito**</code> <code>`código`</code> <code>||spoiler||</code>
      </p>
    </div>
  );
}
