import { ArrowDown, ChatCircleDots, Flag, Hash, PaperPlaneRight, PencilSimple, PushPin, Trash, UsersThree } from '@phosphor-icons/react';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { LIMITS, type ID } from '../../../shared/protocol.ts';
import { deleteMessage, editMessage, loadMessages, sendMessage, togglePin } from '../../lib/actions.ts';
import { fmtDay, fmtFull, fmtStamp, fmtTime, sameDay } from '../../lib/format.ts';
import { reducedMotion } from '../../lib/motion.ts';
import { useSettings } from '../../lib/settings.ts';
import { send } from '../../lib/socket.ts';
import { get, markRead, openMenu, openModal, setState, takeUnreadMarker, toast, useStore, type ChatMessage } from '../../lib/store.ts';
import { Avatar, IconButton } from '../ui/index.tsx';
import { AttachButton, DropOverlay, MessageImages, PendingTray, addImages, takeReadyImages, useImageDrop, usePendingImages } from './Attachments.tsx';
import { pickImages } from '../../lib/image.ts';
import { mentionsMe, renderMarkdown } from './markdown.tsx';

// Rascunho por canal: trocar de canal (ou de servidor) não perde o que estava escrito.
const drafts = new Map<ID, string>();

export function ChatView({ channelId }: { channelId: ID }) {
  const channel = useStore((s) => s.channels[channelId]);
  const memberList = useStore((s) => s.memberList);
  // Onde a pessoa tinha parado — capturado uma vez, ao abrir o canal.
  const [marker] = useState(() => takeUnreadMarker(channelId));

  useEffect(() => {
    const h = get().history[channelId];
    if (!h?.loaded) loadMessages(channelId);
    return () => {
      if (get().editing) setState({ editing: null });
    };
  }, [channelId]);

  // Lida enquanto está aberta e a janela tem foco.
  const lastId = channel?.lastMessageId;
  useEffect(() => {
    if (document.hasFocus()) markRead(channelId);
    const onFocus = () => markRead(channelId);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [channelId, lastId]);

  const drop = useImageDrop(channelId);
  const pinned = useStore((s) => s.pins.includes(channelId));
  if (!channel) return null;
  return (
    <div className="chat" {...drop.props}>
      <DropOverlay on={drop.over} where={`em #${channel.name}`} />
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
        <IconButton label={pinned ? 'Desafixar canal' : 'Fixar no topo da lista'} active={pinned} tipSide="bottom" onClick={() => togglePin(channelId)}>
          <PushPin size={19} weight={pinned ? 'fill' : 'bold'} />
        </IconButton>
        <IconButton
          label={memberList ? 'Esconder membros' : 'Mostrar membros'}
          active={memberList}
          tipSide="bottom"
          onClick={() => setState({ memberList: !memberList })}
        >
          <UsersThree size={20} weight="bold" />
        </IconButton>
      </header>
      <MessageList channelId={channelId} marker={marker} />
      <Composer channelId={channelId} channelName={channel.name} />
    </div>
  );
}

// ------------------------------------------------------------- lista -----
type Row =
  | { kind: 'day'; ts: number; key: string }
  | { kind: 'new'; key: string }
  | { kind: 'msg'; m: ChatMessage; head: boolean; key: string };

export function MessageList({ channelId, marker, start }: { channelId: ID; marker: ID | null; start?: ReactNode }) {
  const history = useStore((s) => s.history[channelId]);
  const channel = useStore((s) => s.channels[channelId]);
  const meId = useStore((s) => s.me?.id);
  const density = useSettings((s) => s.density);
  const fontSize = useSettings((s) => s.chatFontSize);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const prevHeight = useRef(0);
  const prevCount = useRef(0);
  const prevLast = useRef<string | null>(null);
  const lastTop = useRef(0);
  const [away, setAway] = useState(false);
  const [unseen, setUnseen] = useState(0);
  const items = history?.items ?? [];

  // Tudo que já existia quando a lista carregou entra parado; só o que chega
  // depois (ao vivo) ganha animação de entrada.
  const baseline = useRef<string | null>(null);
  if (baseline.current === null && history?.loaded) baseline.current = items.length ? items[items.length - 1].id : '';

  // Gruda no fim quando chega mensagem nova (se a pessoa já estava no fim);
  // ao carregar antigas, mantém a posição de leitura.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const last = items[items.length - 1];
    // "Cresceu no fim" = chegou mensagem nova (carregar antigas cresce no topo).
    const grew = items.length > prevCount.current && (last?.key ?? last?.id) !== prevLast.current;
    prevLast.current = last?.key ?? last?.id ?? null;
    const mineJustSent = grew && last?.authorId === meId && last?.pending;
    if (mineJustSent) stick.current = true;

    if (stick.current) {
      const fresh = grew && prevCount.current > 0 && !reducedMotion();
      if (fresh) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      else el.scrollTop = el.scrollHeight;
    } else if (prevHeight.current && el.scrollHeight > prevHeight.current && el.scrollTop < 200 && !grew) {
      // Chegaram mensagens antigas no topo: mantém o que a pessoa estava lendo.
      el.scrollTop += el.scrollHeight - prevHeight.current;
    } else if (grew && prevCount.current > 0) {
      setUnseen((n) => n + 1);
    }
    prevHeight.current = el.scrollHeight;
    prevCount.current = items.length;
  }, [items.length, channelId, meId]);

  const onScroll = () => {
    const el = scroller.current!;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    // Só "solta" do fim quando a PESSOA rola para cima. Conteúdo novo chegando
    // (ou a rolagem suave ainda a caminho do fim) não conta como sair do fim.
    const wentUp = el.scrollTop < lastTop.current - 2;
    lastTop.current = el.scrollTop;
    if (distance < 80) stick.current = true;
    else if (wentUp) stick.current = false;
    const isAway = distance > 320;
    if (isAway !== away) setAway(isAway);
    if (stick.current && unseen) setUnseen(0);
    if (el.scrollTop < 160 && history?.hasMore && !history.loading) {
      prevHeight.current = el.scrollHeight;
      loadMessages(channelId, true);
    }
  };

  const toBottom = () => {
    const el = scroller.current;
    if (!el) return;
    stick.current = true;
    setUnseen(0);
    el.scrollTo({ top: el.scrollHeight, behavior: reducedMotion() ? 'auto' : 'smooth' });
  };

  const rows = useMemo(() => {
    const out: Row[] = [];
    let prev: ChatMessage | null = null;
    let markerPlaced = !marker;
    for (const m of items) {
      if (!prev || !sameDay(prev.createdAt, m.createdAt)) out.push({ kind: 'day', ts: m.createdAt, key: `d${m.id}` });
      let breakGroup = false;
      if (!markerPlaced && m.id > marker! && m.authorId !== meId && !m.pending) {
        out.push({ kind: 'new', key: 'new' });
        markerPlaced = true;
        breakGroup = true;
      }
      const head =
        breakGroup ||
        !prev ||
        prev.authorId !== m.authorId ||
        m.createdAt - prev.createdAt > 6 * 60_000 ||
        !sameDay(prev.createdAt, m.createdAt);
      out.push({ kind: 'msg', m, head, key: m.key ?? m.id });
      prev = m;
    }
    return out;
  }, [items, marker, meId]);

  const loadingFirst = !history?.loaded;

  return (
    <div className="messages-wrap">
      <div
        key={channelId}
        className={`messages density-${density}`}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label={`Mensagens em ${channel?.type === 'voice' ? '' : '#'}${channel?.name ?? 'canal'}`}
        ref={scroller}
        onScroll={onScroll}
        style={{ '--msg-size': `${fontSize}px` } as React.CSSProperties}
      >
        {history?.loaded && !history.hasMore && (start ?? <ChannelStart name={channel?.name ?? ''} voice={channel?.type === 'voice'} />)}
        {loadingFirst ? (
          <Skeleton />
        ) : (
          history?.loading && (
            <div className="messages-loading" aria-label="carregando">
              <span />
              <span />
              <span />
            </div>
          )
        )}
        {rows.map((r) =>
          r.kind === 'day' ? (
            <div key={r.key} className="day-rule" role="separator">
              <span className="label">{fmtDay(r.ts)}</span>
            </div>
          ) : r.kind === 'new' ? (
            <div key={r.key} className="new-rule" role="separator">
              <span className="label">novas</span>
            </div>
          ) : (
            <MessageItem key={r.key} message={r.m} head={r.head} fresh={baseline.current !== null && r.m.id > baseline.current} />
          ),
        )}
        <TypingLine channelId={channelId} />
      </div>
      <button className={`jump${away || unseen ? ' is-on' : ''}`} onClick={toBottom} tabIndex={away || unseen ? 0 : -1} aria-hidden={!(away || unseen)}>
        {unseen > 0 ? `${unseen} ${unseen === 1 ? 'mensagem nova' : 'mensagens novas'}` : 'Voltar ao fim'}
        <ArrowDown size={14} weight="bold" />
      </button>
    </div>
  );
}

function Skeleton() {
  // Larguras fixas: o "esqueleto" não pula entre renders.
  const rows = [
    [38, 72, 54],
    [26, 88],
    [44, 63, 31],
    [33, 80],
  ];
  return (
    <div className="skeleton" aria-label="carregando mensagens">
      {rows.map((lines, i) => (
        <div key={i} className="skeleton-row" style={{ animationDelay: `${i * 90}ms` }}>
          <i className="skeleton-avatar" />
          <div className="grow">
            <i className="skeleton-name" style={{ width: `${lines[0] + 40}px` }} />
            {lines.slice(1).map((w, j) => (
              <i key={j} className="skeleton-line" style={{ width: `${w}%` }} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ChannelStart({ name, voice }: { name: string; voice?: boolean }) {
  if (voice) {
    return (
      <div className="channel-start is-voice">
        <span className="channel-start-icon">
          <ChatCircleDots size={28} weight="bold" />
        </span>
        <h2>Chat da sala {name}</h2>
        <p>Link, print, o nome daquele jogo. Fica salvo mesmo depois que a call acaba.</p>
      </div>
    );
  }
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

const MessageItem = memo(function MessageItem({ message: m, head, fresh }: { message: ChatMessage; head: boolean; fresh: boolean }) {
  const author = useStore((s) => s.users[m.authorId]);
  const me = useStore((s) => s.me);
  const editing = useStore((s) => s.editing === m.id);
  const canModerate = useStore((s) => {
    const ch = s.channels[m.channelId];
    return ch ? s.servers[ch.serverId]?.role !== 'member' : false;
  });
  const mine = me?.id === m.authorId;
  const mentioned = me && !mine ? mentionsMe(m.content, me.username) : false;
  // Só anima na primeira montagem; re-render (edição, confirmação) não repete.
  const [animate] = useState(fresh);
  const blocked = useStore((s) => s.blocked.includes(m.authorId));
  const [peek, setPeek] = useState(false);
  if (blocked && !peek) {
    return (
      <div className={`msg-blocked${head ? ' is-head' : ''}`}>
        <span>Mensagem de alguém que você bloqueou.</span>
        <button className="link-btn" onClick={() => setPeek(true)}>
          mostrar
        </button>
      </div>
    );
  }

  return (
    <article
      className={`msg${head ? ' is-head' : ''}${mentioned ? ' is-mention' : ''}${editing ? ' is-editing' : ''}${m.pending ? ' is-pending' : ''}${animate ? ' is-fresh' : ''}`}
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
              {m.pending ? 'enviando…' : fmtStamp(m.createdAt)}
            </time>
          </header>
        )}
        {editing ? (
          <EditBox message={m} onDone={() => setState({ editing: null })} />
        ) : (
          (m.content || m.editedAt) && (
            <div className="msg-text">
              {renderMarkdown(m.content, me?.username)}
              {m.editedAt && (
                <span className="msg-edited" title={fmtFull(m.editedAt)}>
                  (editada)
                </span>
              )}
            </div>
          )
        )}
        <MessageImages attachments={m.attachments ?? []} />
      </div>
      {!editing && !m.pending && (
        <div className="msg-tools">
          {!mine && (
            <IconButton label="Denunciar" onClick={() => openModal({ kind: 'report', what: 'message', id: m.id })}>
              <Flag size={16} weight="bold" />
            </IconButton>
          )}
          {mine && (
            <IconButton label="Editar" onClick={() => setState({ editing: m.id })}>
              <PencilSimple size={16} weight="bold" />
            </IconButton>
          )}
          {(mine || canModerate) && (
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
          )}
        </div>
      )}
    </article>
  );
});

function EditBox({ message, onDone }: { message: ChatMessage; onDone: () => void }) {
  const [text, setText] = useState(message.content);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = Math.min(el.scrollHeight, 300) + 'px';
  }, [text]);
  const save = async () => {
    const content = text.trim();
    if (!content || content === message.content) return onDone();
    setBusy(true);
    try {
      await editMessage(message.id, content);
      onDone();
    } catch (err: any) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };
  return (
    <div className="edit-box">
      <textarea
        ref={ref}
        className="composer-input"
        value={text}
        rows={1}
        disabled={busy}
        maxLength={LIMITS.messageMax}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onDone();
          }
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            save();
          }
        }}
      />
      <p className="edit-hint">
        <button className="link-btn" onClick={onDone}>
          cancelar
        </button>{' '}
        (Esc) ·{' '}
        <button className="link-btn" onClick={save}>
          salvar
        </button>{' '}
        (Enter)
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
        .filter(([uid, exp]) => exp > now && uid !== s.me?.id && !s.blocked.includes(uid))
        .map(([uid]) => s.users[uid]?.displayName ?? 'alguém');
    }),
  );
  const text =
    names.length === 0
      ? ''
      : names.length === 1
        ? `${names[0]} está digitando`
        : names.length === 2
          ? `${names[0]} e ${names[1]} estão digitando`
          : 'Várias pessoas estão digitando';
  // Guarda o último texto para a saída não "piscar" vazia.
  const last = useRef(text);
  if (text) last.current = text;
  return (
    <div className={`typing${names.length ? ' is-on' : ''}`} aria-live="polite">
      <span className="typing-dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span>{last.current}…</span>
    </div>
  );
}

// -------------------------------------------------------- compositor -----
export function Composer({
  channelId,
  channelName,
  compact,
  placeholder,
}: {
  channelId: ID;
  channelName: string;
  compact?: boolean;
  /** texto do campo vazio (padrão: "Mensagem em #canal") */
  placeholder?: string;
}) {
  const [text, setText] = useState(() => drafts.get(channelId) ?? '');
  const images = usePendingImages(channelId);
  const uploading = images.some((p) => p.status === 'uploading');
  const readyImages = images.filter((p) => p.status === 'ready').length;
  const ref = useRef<HTMLTextAreaElement>(null);
  const lastTyping = useRef(0);

  useEffect(() => {
    // No chat da sala o foco não é roubado: a pessoa pode estar usando os atalhos da call.
    if (!compact) ref.current?.focus({ preventScroll: true });
  }, [channelId, compact]);

  useEffect(() => {
    if (text) drafts.set(channelId, text);
    else drafts.delete(channelId);
  }, [channelId, text]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = Math.min(el.scrollHeight, 240) + 'px';
  }, [text]);

  const submit = () => {
    const content = text.trim();
    if (content.length > LIMITS.messageMax) return;
    if (uploading) return toast('Espera as imagens terminarem de subir.', 'info');
    if (!content && !readyImages) return;
    const attachments = takeReadyImages(channelId);
    setText('');
    lastTyping.current = 0;
    sendMessage(channelId, content, attachments).catch((err) => {
      // Devolve o texto para a pessoa não perder o que escreveu.
      setText((t) => (t ? t : content));
      toast(err.message, 'error');
    });
  };

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    addImages(channelId, files);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    } else if (e.key === 'ArrowUp' && !text) {
      const me = get().me?.id;
      const mine = [...(get().history[channelId]?.items ?? [])].reverse().find((m) => m.authorId === me && !m.pending);
      if (mine) {
        e.preventDefault();
        setState({ editing: mine.id });
      }
    }
  };

  const remaining = LIMITS.messageMax - text.length;
  const canSend = Boolean(text.trim()) || readyImages > 0;

  return (
    <div className="composer">
      <PendingTray channelId={channelId} />
      <div className={`composer-box${canSend ? ' has-text' : ''}`}>
        <AttachButton onPick={() => pickImages().then((files) => addImages(channelId, files))} />
        <textarea
          ref={ref}
          className="composer-input"
          placeholder={placeholder ?? (compact ? `Mensagem na sala ${channelName}` : `Mensagem em #${channelName}`)}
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
          onPaste={onPaste}
          aria-label={compact ? `Mensagem no chat da sala ${channelName}` : `Mensagem em #${channelName}`}
        />
        {remaining < 200 && <span className={`composer-count mono${remaining < 0 ? ' is-over' : ''}`}>{remaining}</span>}
        <button className={`composer-send${uploading ? ' is-waiting' : ''}`} onClick={submit} disabled={!canSend} aria-label="Enviar" tabIndex={canSend ? 0 : -1}>
          <PaperPlaneRight size={18} weight="fill" />
        </button>
      </div>
      {!compact && (
      <p className="composer-hint">
        <b>Enter</b> envia · <b>Shift+Enter</b> quebra linha · <b>↑</b> edita a última · <code>**negrito**</code> <code>`código`</code> <code>||spoiler||</code>
      </p>
      )}
    </div>
  );
}
