import { ArrowBendUpLeft, ArrowDown, ArrowElbowDownLeft, Flag, Hash, LockSimple, MagnifyingGlass, Megaphone, PencilSimple, PushPin, Smiley, Trash, UsersThree } from '@phosphor-icons/react';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { LIMITS, type Gif, type ID } from '../../../shared/protocol.ts';
import { backToLatest, deleteMessage, editMessage, loadMessages, loadNewer, sendMessage, togglePin } from '../../lib/actions.ts';
import { fmtDay, fmtFull, fmtStamp, fmtTime, sameDay } from '../../lib/format.ts';
import { isTouch, useDevice } from '../../lib/device.ts';
import { reducedMotion, usePresence } from '../../lib/motion.ts';
import { useSettings } from '../../lib/settings.ts';
import { send } from '../../lib/socket.ts';
import { get, markRead, nameOf, openMenu, openModal, pingsMe, setReplying, setState, takeUnreadMarker, toast, useStore, type ChatMessage } from '../../lib/store.ts';
import { HeadNews } from '../shell/WhatsNew.tsx';
import { BackButton } from '../shell/BackButton.tsx';
import { Avatar, IconButton } from '../ui/index.tsx';
import { DropOverlay, MessageImages, PendingTray, addImages, takeReadyImages, useImageDrop, usePendingImages } from './Attachments.tsx';
import { pickImages } from '../../lib/image.ts';
import { renderMarkdown } from './markdown.tsx';
import { MessageInvites } from './InviteCard.tsx';
import { MessageReactions, openReactionPicker } from './Reactions.tsx';
import { toggleSearch, useSearchHere } from './Search.tsx';
import { VoiceNoteButton, VoiceNotePlayer, VoiceRecorderBar } from './VoiceNote.tsx';
import { useRecorder } from '../../lib/voiceNote.ts';
import { PinMark, PinsButton } from './Pins.tsx';
import { ComposerPlus, PollCard } from './Poll.tsx';
import { quickReactions, toggleReaction } from '../../lib/reactions.ts';
import { isJumbo } from '../../lib/emoji.ts';
import { CallLogLine } from '../dm/Call.tsx';
import { ReplyBar, ReplyQuote, startReply } from './Reply.tsx';
import { commandOptions, CommandHint, CommandPicker, RollCard, submitCommand } from './Commands.tsx';
import type { CommandInfo } from '../../../shared/commands.ts';
import { MessageGif, Picker, PickerButtons, type PickerTab } from './Picker.tsx';
import { activeMention, mentionOptions, MentionPicker, ReachStrip, useReach, type MentionOption } from './Mentions.tsx';
import { decodeRoleMentions, encodeRoleMentions } from '../../../shared/perms.ts';
import { canI, colorRole, lockTip } from '../../lib/perms.ts';
import type { CSSProperties } from 'react';
import { RpgSideButton } from '../rpg/RpgSide.tsx';
import { rpgOn } from '../../lib/rpg.ts';

// Rascunho por canal: trocar de canal (ou de servidor) não perde o que estava escrito.
const drafts = new Map<ID, string>();

export function ChatView({ channelId }: { channelId: ID }) {
  const channel = useStore((s) => s.channels[channelId]);
  // tela estreita: em vez de coluna ao lado, gaveta
  const narrow = useDevice((s) => s.narrow);
  const membersShown = useStore((s) => (narrow ? s.membersOpen : s.memberList));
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
  const news = useStore((s) => s.updatesChannel === channelId);
  const rpg = useStore((s) => rpgOn(s, channel?.serverId));
  if (!channel) return null;
  return (
    <div className="chat" {...drop.props}>
      <DropOverlay on={drop.over} where={`em #${channel.name}`} />
      <header className={`chat-head${news ? ' is-news' : ''}`}>
        <BackButton />
        {news ? (
          <Megaphone size={20} weight="fill" className="chat-head-icon" aria-label="novidades da Sintonia" />
        ) : (
          <Hash size={20} weight="bold" className="chat-head-icon" />
        )}
        <h1 className="chat-title">{channel.name}</h1>
        {channel.roles && <ChannelLock channelId={channel.id} />}
        {channel.topic && (
          <>
            <i className="chat-head-sep" />
            <p className="chat-topic" title={channel.topic}>
              {channel.topic}
            </p>
          </>
        )}
        <span className="grow" />
        {rpg && <RpgSideButton serverId={channel.serverId} />}
        <SearchButton />
        <PinsButton />
        <IconButton label={pinned ? 'Desafixar canal' : 'Fixar no topo da lista'} active={pinned} tipSide="bottom" onClick={() => togglePin(channelId)}>
          <PushPin size={19} weight={pinned ? 'fill' : 'bold'} />
        </IconButton>
        <IconButton
          label={membersShown ? 'Esconder membros' : 'Mostrar membros'}
          active={membersShown}
          tipSide="bottom"
          onClick={() => setState(narrow ? { membersOpen: !membersShown } : { memberList: !membersShown })}
        >
          <UsersThree size={20} weight="bold" />
        </IconButton>
        <HeadNews />
      </header>
      <MessageList channelId={channelId} marker={marker} />
      <Composer channelId={channelId} channelName={channel.name} />
    </div>
  );
}

/** A lupa do topo: abre e fecha a busca do servidor (ou da conversa). */
export function SearchButton() {
  const on = useSearchHere();
  return (
    <IconButton label={on ? 'Fechar a busca' : 'Buscar mensagens (Ctrl+F)'} active={on} tipSide="bottom" onClick={toggleSearch}>
      <MagnifyingGlass size={19} weight="bold" />
    </IconButton>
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
  const wasDetached = useRef(false);
  const [away, setAway] = useState(false);
  const [unseen, setUnseen] = useState(0);
  const items = history?.items ?? [];
  const detached = Boolean(history?.detached);

  // Tudo que já existia quando a lista carregou entra parado; só o que chega
  // depois (ao vivo) ganha animação de entrada.
  const baseline = useRef<string | null>(null);
  const batch = useRef<number | undefined>(undefined);
  if (history?.loaded && (baseline.current === null || batch.current !== history.batch)) {
    batch.current = history.batch;
    baseline.current = items.length ? items[items.length - 1].id : '';
  }

  // Gruda no fim quando chega mensagem nova (se a pessoa já estava no fim);
  // ao carregar antigas, mantém a posição de leitura.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const last = items[items.length - 1];
    // "Cresceu no fim" = chegou mensagem nova (carregar antigas cresce no topo).
    // Lendo um pedaço antigo, o que entra embaixo é histórico, não novidade.
    const grew = !detached && !wasDetached.current && items.length > prevCount.current && (last?.key ?? last?.id) !== prevLast.current;
    if (detached) stick.current = false;
    else if (wasDetached.current && !history?.loaded) stick.current = true; // voltou ao fim
    wasDetached.current = detached;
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
  }, [items.length, channelId, meId, detached, history?.loaded]);

  // Pular até uma mensagem (clicou na citação ou na notificação).
  const jump = useStore((s) => (s.jump?.channelId === channelId ? s.jump : null));
  const [found, setFound] = useState<ID | null>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    const row = jump && el?.querySelector<HTMLElement>(`[data-mid="${jump.id}"]`);
    if (!jump || !el || !row) return;
    const far = Math.abs(row.getBoundingClientRect().top - el.getBoundingClientRect().top) > el.clientHeight * 3;
    stick.current = false;
    row.scrollIntoView({ block: 'center', behavior: far || reducedMotion() ? 'auto' : 'smooth' });
    lastTop.current = el.scrollTop;
    setState({ jump: null });
    setFound(null);
    requestAnimationFrame(() => setFound(jump.id));
  }, [jump, items, channelId]);
  useEffect(() => {
    if (!found) return;
    const t = setTimeout(() => setFound(null), 2400);
    return () => clearTimeout(t);
  }, [found]);

  // A área mudou de tamanho (abriu uma ligação, o campo cresceu): continua no fim.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [channelId]);

  const onScroll = () => {
    const el = scroller.current!;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    // Só "solta" do fim quando a PESSOA rola para cima. Conteúdo novo chegando
    // (ou a rolagem suave ainda a caminho do fim) não conta como sair do fim.
    const wentUp = el.scrollTop < lastTop.current - 2;
    lastTop.current = el.scrollTop;
    if (distance < 80 && !detached) stick.current = true;
    else if (wentUp) stick.current = false;
    const isAway = distance > 320;
    if (isAway !== away) setAway(isAway);
    if (stick.current && unseen) setUnseen(0);
    if (el.scrollTop < 160 && history?.hasMore && !history.loading) {
      prevHeight.current = el.scrollHeight;
      loadMessages(channelId, true);
    }
    if (detached && distance < 400 && !history?.loading) loadNewer(channelId);
  };

  const toBottom = () => {
    const el = scroller.current;
    if (!el) return;
    stick.current = true;
    setUnseen(0);
    if (detached) return void backToLatest(channelId);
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
        Boolean(m.reply) ||
        prev.authorId !== m.authorId ||
        m.createdAt - prev.createdAt > 6 * 60_000 ||
        !sameDay(prev.createdAt, m.createdAt);
      out.push({ kind: 'msg', m, head, key: m.key ?? m.id });
      prev = m;
    }
    return out;
  }, [items, marker, meId]);

  const loadingFirst = !history?.loaded;
  const below = away || unseen > 0 || detached;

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
            <MessageItem key={r.key} message={r.m} head={r.head} fresh={baseline.current !== null && r.m.id > baseline.current} found={found === r.m.id} />
          ),
        )}
        <TypingLine channelId={channelId} />
      </div>
      <button className={`jump${below ? ' is-on' : ''}`} onClick={toBottom} tabIndex={below ? 0 : -1} aria-hidden={!below}>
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
        <h2>Chat da sala {name}</h2>
        <p>Link, print, o nome daquele jogo. Fica salvo mesmo depois que a call acaba.</p>
      </div>
    );
  }
  return (
    <div className="channel-start">
      <h2>#{name}</h2>
      <p>O canal começa aqui.</p>
    </div>
  );
}

const MessageItem = memo(function MessageItem({ message: m, head, fresh, found }: { message: ChatMessage; head: boolean; fresh: boolean; found: boolean }) {
  const author = useStore((s) => s.users[m.authorId]);
  const me = useStore((s) => s.me);
  const editing = useStore((s) => s.editing === m.id);
  const serverId = useStore((s) => s.channels[m.channelId]?.serverId);
  const name = useStore((s) => nameOf(s, m.authorId, serverId));
  const canReply = useStore((s) => (serverId ? canI(s, serverId, 'send') : !s.blocked.includes(s.dms[m.channelId]?.userId ?? '')));
  const canModerate = useStore((s) => (serverId ? canI(s, serverId, 'manageMessages') : false));
  // reagir: quem vê o canal (até no de avisos); no privado, se ninguém bloqueou
  const canReact = useStore((s) => (serverId ? true : !s.blocked.includes(s.dms[m.channelId]?.userId ?? '')));
  const tag = useStore((s) => (serverId ? colorRole(s, serverId, m.authorId) : null));
  const mine = me?.id === m.authorId;
  const mentioned = useStore((s) => !mine && pingsMe(s, m));
  // Só anima na primeira montagem; re-render (edição, confirmação) não repete.
  const [animate] = useState(fresh);
  const blocked = useStore((s) => s.blocked.includes(m.authorId));
  const [peek, setPeek] = useState(false);
  if (blocked && !peek) {
    return (
      <div className={`msg-blocked${head ? ' is-head' : ''}`} data-mid={m.id}>
        <span>Mensagem de alguém que você bloqueou.</span>
        <button className="link-btn" onClick={() => setPeek(true)}>
          mostrar
        </button>
      </div>
    );
  }

  return (
    <article
      className={`msg${head ? ' is-head' : ''}${mentioned ? ' is-mention' : ''}${editing ? ' is-editing' : ''}${m.pending ? ' is-pending' : ''}${animate ? ' is-fresh' : ''}${found ? ' is-found' : ''}`}
      data-mid={m.id}
      data-can-reply={(canReply && !m.call && !m.pending && !editing) || undefined}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu({ x: e.clientX, y: e.clientY, kind: 'message', id: m.id });
      }}
    >
      {head ? (
        <button className="msg-avatar" onClick={() => openModal({ kind: 'profile', userId: m.authorId })} aria-label={name}>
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
              {name}
            </button>
            {tag && (
              <span className="msg-role" style={{ '--rc': tag.color } as CSSProperties} title={`Cargo: ${tag.name}`}>
                {tag.name}
              </span>
            )}
            <time className="msg-time mono" title={fmtFull(m.createdAt)}>
              {m.pending ? 'enviando…' : fmtStamp(m.createdAt)}
            </time>
            {m.pinned && <PinMark pinned={m.pinned} serverId={serverId} />}
          </header>
        )}
        {!head && m.pinned && <PinMark pinned={m.pinned} serverId={serverId} loose />}
        {m.reply && <ReplyQuote reply={m.reply} channelId={m.channelId} serverId={serverId} />}
        {editing ? (
          <EditBox message={m} onDone={() => setState({ editing: null })} />
        ) : m.gif ? (
          <MessageGif gif={m.gif} />
        ) : m.call ? (
          <CallLogLine call={m.call} mine={mine} threadId={m.channelId} />
        ) : m.poll ? (
          <PollCard m={m} serverId={serverId} />
        ) : m.roll ? (
          <RollCard
            roll={m.roll}
            name={name}
            color={author?.accent}
            fresh={animate}
            text={m.roll.kind === 'eu' ? renderMarkdown(m.content, { me: me?.username, serverId, mentions: m.mentions }) : m.content}
          />
        ) : (
          (m.content || m.editedAt) && (
            <div className={`msg-text${isJumbo(m.content) ? ' is-jumbo' : ''}`}>
              {renderMarkdown(m.content, { me: me?.username, serverId, mentions: m.mentions })}
              {m.editedAt && (
                <span className="msg-edited" title={fmtFull(m.editedAt)}>
                  (editada)
                </span>
              )}
            </div>
          )
        )}
        <MessageImages attachments={(m.attachments ?? []).filter((a) => !a.mime.startsWith('audio/'))} />
        {(m.attachments ?? [])
          .filter((a) => a.mime.startsWith('audio/'))
          .map((a) => (
            <VoiceNotePlayer key={a.id} a={a} />
          ))}
        {!editing && !m.gif && !m.call && !m.roll && !m.poll && m.content && <MessageInvites content={m.content} />}
        <MessageReactions message={m} canReact={canReact && !m.pending} serverId={serverId} />
      </div>
      {!editing && !m.pending && (
        <div className="msg-tools">
          {canReact && (
            <>
              {quickReactions(3).map((e) => (
                <button key={e} type="button" className="icon-btn msg-quick" aria-label={`Reagir com ${e}`} onClick={() => toggleReaction(m.channelId, m.id, e)}>
                  {e}
                </button>
              ))}
              <IconButton label="Reagir" onClick={(e) => openReactionPicker(m, e.currentTarget.getBoundingClientRect())}>
                <Smiley size={16} weight="bold" />
              </IconButton>
            </>
          )}
          {canReply && !m.call && (
            <IconButton label="Responder" onClick={() => startReply(m)}>
              <ArrowBendUpLeft size={16} weight="bold" />
            </IconButton>
          )}
          {!mine && !m.call && (
            <IconButton label="Denunciar" onClick={() => openModal({ kind: 'report', what: 'message', id: m.id })}>
              <Flag size={16} weight="bold" />
            </IconButton>
          )}
          {mine && !m.gif && !m.call && !m.roll && !m.poll && (
            <IconButton label="Editar" onClick={() => setState({ editing: m.id })}>
              <PencilSimple size={16} weight="bold" />
            </IconButton>
          )}
          {(mine || canModerate) && (
            <IconButton
              label="Apagar"
              danger
              className="msg-del"
              onClick={(e) => {
                if (e.shiftKey) return void deleteMessage(m.id).catch((err) => toast(err.message, 'error'));
                openModal({
                  kind: 'confirm',
                  title: 'Apagar mensagem?',
                  body: 'Some para todo mundo e não tem volta. (Dica: segure Shift para apagar direto.)',
                  confirm: 'Apagar',
                  danger: true,
                  onConfirm: () => deleteMessage(m.id),
                });
              }}
            >
              <Trash size={16} weight="bold" />
              <span className="msg-del-now" aria-hidden="true">
                Apagar já
              </span>
            </IconButton>
          )}
        </div>
      )}
    </article>
  );
});

function EditBox({ message, onDone }: { message: ChatMessage; onDone: () => void }) {
  const serverId = useStore((s) => s.channels[message.channelId]?.serverId);
  // cargos aparecem como "@Nome" enquanto edita
  const [original] = useState(() => decodeRoleMentions(message.content, (serverId && get().servers[serverId]?.roles) || []));
  const [text, setText] = useState(original);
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
    const raw = text.trim();
    if (!raw || raw === original) return onDone();
    const content = encodeForServer(serverId, raw);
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
          if (e.key === 'Enter' && !e.shiftKey && !isTouch()) {
            e.preventDefault();
            save();
          }
        }}
      />
      <p className="edit-hint">
        <button className="link-btn" onClick={onDone}>
          cancelar
        </button>
        <span className="key-hint"> (Esc) ·</span>{' '}
        <button className="link-btn" onClick={save}>
          salvar
        </button>
        <span className="key-hint"> (Enter)</span>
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
        .map(([uid]) => nameOf(s, uid, s.channels[channelId]?.serverId));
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
/** "@Nome do Cargo" vira o código do cargo; o resto vai como está. */
function encodeForServer(serverId: ID | undefined, text: string) {
  if (!serverId || !text.includes('@')) return text;
  const s = get();
  const usernames = Object.keys(s.members[serverId] ?? {}).map((id) => s.users[id]?.username ?? '');
  return encodeRoleMentions(text, s.servers[serverId]?.roles ?? [], usernames);
}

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
  const serverId = useStore((s) => s.channels[channelId]?.serverId);
  const rpgHere = useStore((s) => rpgOn(s, serverId));
  const canWrite = useStore((s) => !serverId || canI(s, serverId, 'send'));
  const canAttach = useStore((s) => !serverId || canI(s, serverId, 'attach'));

  // ----- "@" -----
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState(-1);
  const [active, setActive] = useState(0);
  const typed = serverId ? activeMention(text, caret) : null;
  const mention = typed && typed.start !== dismissed ? typed : null;
  const members = useStore((s) => (serverId ? s.members[serverId] : undefined));
  const roles = useStore((s) => (serverId ? s.servers[serverId]?.roles : undefined));
  const presence = useStore((s) => s.presence);
  const groups = useMemo(
    () => (mention && serverId ? mentionOptions(get(), serverId, mention.query) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mention?.query, mention?.start, serverId, members, roles, presence],
  );
  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const firstFree = flat.findIndex((o) => !o.locked);
  useEffect(() => setActive(Math.max(0, firstFree)), [mention?.query, mention?.start, firstFree]);
  useEffect(() => {
    if (!typed && dismissed !== -1) setDismissed(-1);
  }, [typed, dismissed]);
  const reach = useReach(serverId, text);

  // ----- "/" -----
  const [cmdActive, setCmdActive] = useState(0);
  const [cmdShut, setCmdShut] = useState(false);
  const cmds = cmdShut || images.length ? [] : commandOptions(text, serverId);
  useEffect(() => setCmdActive(0), [cmds.length]);
  useEffect(() => {
    if (!text.startsWith('/')) setCmdShut(false);
  }, [text]);
  const pickCommand = (c: CommandInfo) => {
    const next = `/${c.name} `;
    setText(next);
    setCaret(next.length);
    ref.current?.focus({ preventScroll: true });
  };

  const pick = (o: MentionOption) => {
    if (!mention || o.locked) return;
    const insert = `@${o.insert} `;
    const next = text.slice(0, mention.start) + insert + text.slice(caret);
    const pos = mention.start + insert.length;
    setText(next);
    setCaret(pos);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  };
  const move = (dir: 1 | -1) => {
    if (!flat.length) return;
    let i = active;
    for (let n = 0; n < flat.length; n++) {
      i = (i + dir + flat.length) % flat.length;
      if (!flat[i].locked) break;
    }
    setActive(i);
  };

  useEffect(() => {
    // No chat da sala o foco não é roubado: a pessoa pode estar usando os atalhos da call.
    // Com dedo também não: abrir a conversa não pode levantar o teclado por cima dela.
    if (!compact && !isTouch()) ref.current?.focus({ preventScroll: true });
  }, [channelId, compact]);

  useEffect(() => {
    if (text) drafts.set(channelId, text);
    else drafts.delete(channelId);
  }, [channelId, text]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.height = '0px';
      el.style.height = Math.min(el.scrollHeight, 240) + 'px';
    };
    fit();
    // coluna mais larga ou mais estreita = o texto quebra em outro lugar
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [text]);

  // ----- GIFs e emojis -----
  const [picker, setPicker] = useState<PickerTab | null>(null);
  const pickerView = usePresence(picker, 140);
  const pickerBtns = useRef<HTMLSpanElement>(null);
  const canGif = useStore((s) => Boolean(s.gifs)) && canAttach;
  const closePicker = () => {
    setPicker(null);
    if (!isTouch()) ref.current?.focus({ preventScroll: true });
  };
  /** Entra onde estava o cursor. keep = Shift segurado: a janelinha continua aberta. */
  const putEmoji = (char: string, keep: boolean) => {
    const el = ref.current;
    const from = el?.selectionStart ?? text.length;
    const to = el?.selectionEnd ?? from;
    const next = text.slice(0, from) + char + text.slice(to);
    if (next.length > LIMITS.messageMax) return;
    const pos = from + char.length;
    setText(next);
    setCaret(pos);
    // no celular os emojis ocupam o lugar do teclado e continuam abertos, como nele
    const stay = keep || isTouch();
    if (!stay) setPicker(null);
    requestAnimationFrame(() => {
      if (!el) return;
      if (!stay) el.focus({ preventScroll: true });
      el.setSelectionRange(pos, pos);
    });
  };
  // ----- responder -----
  const replying = useStore((s) => s.replying[channelId]);
  useEffect(() => {
    if (replying) ref.current?.focus({ preventScroll: true });
  }, [replying?.ref.id]);

  const sendGif = ({ url, width, height, title }: Gif) => {
    closePicker();
    setReplying(channelId, null);
    sendMessage(channelId, '', [], { url, width, height, title }, replying).catch((err) => toast(err.message, 'error'));
  };

  const submit = () => {
    const content = text.trim();
    if (content.length > LIMITS.messageMax) return;
    if (uploading) return toast('Espera as imagens terminarem de subir.', 'info');
    if (!content && !readyImages) return;
    if (!images.length) {
      const ran = submitCommand(channelId, content, () => setText((t) => t || content));
      if (typeof ran === 'string') return toast(ran, 'info');
      if (ran) {
        setText('');
        setCaret(0);
        return setReplying(channelId, null);
      }
    }
    const attachments = takeReadyImages(channelId);
    setText('');
    setCaret(0);
    lastTyping.current = 0;
    setReplying(channelId, null);
    sendMessage(channelId, encodeForServer(serverId, content), attachments, undefined, replying).catch((err) => {
      // Devolve o texto para a pessoa não perder o que escreveu.
      setText((t) => (t ? t : content));
      if (replying && err.code !== 'reply_gone' && !get().replying[channelId]) setReplying(channelId, replying);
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
    if (mention && flat.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        return move(e.key === 'ArrowDown' ? 1 : -1);
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        e.preventDefault();
        const o = flat[active];
        if (o && !o.locked) pick(o);
        else setDismissed(mention.start);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        return setDismissed(mention.start);
      }
    }
    if (cmds.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        return setCmdActive((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + cmds.length) % cmds.length);
      }
      const c = cmds[Math.min(cmdActive, cmds.length - 1)]!;
      // o nome já está completo e ele roda sozinho: Enter manda; Tab só completa
      const whole = text === `/${c.name}` && (c.name === 'dado' || c.name === 'moeda' || c.name === 'sortear');
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && !whole)) {
        e.preventDefault();
        return pickCommand(c);
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        return setCmdShut(true);
      }
    }
    if (e.key === 'Escape' && replying) {
      e.preventDefault();
      e.stopPropagation();
      return setReplying(channelId, null);
    }
    // No teclado do celular, Enter quebra linha; quem envia é o botão.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isTouch()) {
      e.preventDefault();
      submit();
    } else if (e.key === 'ArrowUp' && !text) {
      const me = get().me?.id;
      const mine = [...(get().history[channelId]?.items ?? [])].reverse().find((m) => m.authorId === me && !m.pending && !m.gif && !m.call && !m.roll && !m.poll);
      if (mine) {
        e.preventDefault();
        setState({ editing: mine.id });
      }
    }
  };

  const remaining = LIMITS.messageMax - text.length;
  const canSend = Boolean(text.trim()) || readyImages > 0;
  const recording = useRecorder((s) => s.channelId === channelId && s.phase !== 'idle');

  if (!canWrite) {
    return (
      <div className="composer">
        <div className="composer-box is-locked" role="note">
          <LockSimple size={16} weight="bold" />
          <span>Seu cargo não deixa escrever aqui. Quem cuida dos cargos pode liberar.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="composer">
      {mention && flat.length > 0 && <MentionPicker groups={groups} active={active} onPick={pick} onHover={setActive} />}
      {cmds.length > 0 && <CommandPicker items={cmds} active={Math.min(cmdActive, cmds.length - 1)} onPick={pickCommand} onHover={setCmdActive} />}
      {pickerView.item && (
        <Picker
          tab={pickerView.item === 'gif' && !canGif ? 'emoji' : pickerView.item}
          onTab={setPicker}
          canGif={canGif}
          leaving={pickerView.leaving}
          toggles={pickerBtns}
          onClose={closePicker}
          onEmoji={putEmoji}
          onGif={sendGif}
        />
      )}
      <PendingTray channelId={channelId} />
      {!images.length && <CommandHint text={text} />}
      {reach && <ReachStrip reach={reach} />}
      <ReplyBar channelId={channelId} serverId={serverId} />
      {recording ? (
        <VoiceRecorderBar channelId={channelId} />
      ) : (
      <div className={`composer-box${canSend ? ' has-text' : ''}`}>
        <ComposerPlus channelId={channelId} canAttach={canAttach} onImage={() => pickImages().then((files) => addImages(channelId, files))} />
        <textarea
          ref={ref}
          className="composer-input"
          placeholder={placeholder ?? (compact ? `Mensagem na sala ${channelName}` : `Mensagem em #${channelName}`)}
          value={text}
          rows={1}
          maxLength={LIMITS.messageMax}
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart ?? e.target.value.length);
            if (e.target.value && Date.now() - lastTyping.current > 2500) {
              lastTyping.current = Date.now();
              send({ op: 'typing', channelId });
            }
          }}
          onKeyDown={onKeyDown}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
          onBlur={() => mention && setDismissed(mention.start)}
          onPaste={onPaste}
          aria-expanded={Boolean(mention && flat.length)}
          aria-autocomplete="list"
          aria-label={compact ? `Mensagem no chat da sala ${channelName}` : `Mensagem em #${channelName}`}
        />
        {remaining < 200 && <span className={`composer-count mono${remaining < 0 ? ' is-over' : ''}`}>{remaining}</span>}
        <PickerButtons open={picker} canGif={canGif} boxRef={pickerBtns} onToggle={(t) => setPicker((p) => (p === t ? null : t))} />
        {canAttach && !canSend && !images.length && <VoiceNoteButton channelId={channelId} />}
        {/* sem tirar o foco do campo: o teclado do celular continua aberto para a próxima */}
        <button className={`composer-send${uploading ? ' is-waiting' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={submit} disabled={!canSend} aria-label="Enviar" tabIndex={canSend ? 0 : -1}>
          <ArrowElbowDownLeft size={17} weight="bold" />
        </button>
      </div>
      )}
      {!compact && (
      <p className="composer-hint">
        <b>Enter</b> envia · <b>Shift+Enter</b> quebra linha · <b>↑</b> edita a última · <b>@</b> marca alguém · <b>/</b> comandos ·{' '}
        {rpgHere ? (
          <>
            <code>d20</code> <code>2d6+3</code> <code>1d20+FOR</code> rolam o dado
          </>
        ) : (
          <>
            <code>**negrito**</code> <code>||spoiler||</code> <code># título</code>
          </>
        )}
      </p>
      )}
    </div>
  );
}

/** Cadeado ao lado do nome: quem enxerga este canal. */
function ChannelLock({ channelId }: { channelId: ID }) {
  const tip = useStore((s) => lockTip(s, channelId));
  return (
    <span className="chat-lock" data-tip={tip} data-tip-side="bottom" role="img" aria-label={tip}>
      <LockSimple size={15} weight="fill" />
    </span>
  );
}
