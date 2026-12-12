import {
  CaretDown,
  ChatCircleDots,
  PushPin,
  Check,
  Copy,
  GearSix,
  Hash,
  ListChecks,
  LockSimple,
  Headphones,
  Megaphone,
  House,
  Microphone,
  MicrophoneSlash,
  MonitorArrowUp,
  Pause,
  PencilSimple,
  PhoneCall,
  PhoneDisconnect,
  Plus,
  SpeakerHigh,
  SpeakerSlash,
  UserCircle,
  UserPlus,
  VideoCamera,
  X,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { LIMITS, type Channel, type ChannelType, type ID, type PresenceStatus, type VoiceState } from '../../../shared/protocol.ts';
import { reorderChannels, reorderPins, updateMe } from '../../lib/actions.ts';
import { fmtTime, PRESENCE_LABEL } from '../../lib/format.ts';
import { useSpeaking } from '../../lib/hooks.ts';
import { useExiting, usePresence } from '../../lib/motion.ts';
import { fmtUntil, pausedUntil, resume } from '../../lib/privacy.ts';
import { useSettings } from '../../lib/settings.ts';
import { send, setPresence } from '../../lib/socket.ts';
import {
  channelsOf,
  dmList,
  get,
  isDmUnread,
  isUnread,
  nameOf,
  pingCount,
  openChannel,
  openDm,
  openMenu,
  openModal,
  setState,
  setVoiceChat,
  toast,
  useStore,
  voiceIn,
} from '../../lib/store.ts';
import { canI } from '../../lib/perms.ts';
import { answerCall } from '../../lib/calls.ts';
import { useVoice, voice } from '../../lib/voice/engine.ts';
import { Portal } from '../fx/Portal.tsx';
import { RowFx } from '../fx/VoiceFx.tsx';
import { PauseKeys } from '../settings/PrivacyPage.tsx';
import { Avatar, Button, IconButton, ServerIcon, useDismiss } from '../ui/index.tsx';
import { Equalizer } from '../voice/RadioPanel.tsx';

// =========================================================== servidor ====
export function ServerSidebar({ serverId }: { serverId: ID }) {
  const server = useStore((s) => s.servers[serverId]);
  const channels = useStore(useShallow((s) => channelsOf(s, serverId)));
  const pins = useStore((s) => s.pins);
  const menuOpen = useStore((s) => s.menu?.kind === 'server' && s.menu.id === serverId && Boolean(s.menu.anchored));
  const admin = useStore((s) => canI(s, serverId, 'manageChannels'));
  const canInvite = useStore((s) => canI(s, serverId, 'invite'));
  if (!server) return <aside className="sidebar" data-pane="sidebar" />;
  // Fixados sobem para o topo (na ordem em que foram fixados) e saem da seção de origem.
  const pinned = pins.map((id) => channels.find((c) => c.id === id)).filter((c): c is Channel => Boolean(c));
  const isPinned = (c: Channel) => pins.includes(c.id);
  // a lista de tarefas mora junto dos canais de texto
  const text = channels.filter((c) => c.type !== 'voice' && !isPinned(c));
  const voiceChannels = channels.filter((c) => c.type === 'voice' && !isPinned(c));

  return (
    <aside className="sidebar" data-pane="sidebar">
      <button
        className={`sidebar-head${menuOpen ? ' is-open' : ''}`}
        data-menu-toggle
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={(e) => {
          if (menuOpen) return openMenu(null);
          const r = e.currentTarget.getBoundingClientRect();
          openMenu({ x: r.left + 8, y: r.bottom + 6, kind: 'server', id: serverId, anchored: true });
        }}
      >
        <ServerIcon server={server} size={26} />
        <span className="sidebar-title">{server.name}</span>
        <CaretDown size={14} weight="bold" className="sidebar-caret" />
      </button>

      <div className="sidebar-scroll view-fade" key={serverId}>
        {canInvite && (
          <button className="invite-cta" onClick={() => openModal({ kind: 'invite', serverId })}>
            <UserPlus size={16} weight="bold" />
            Chamar a galera
          </button>
        )}

        {pinned.length > 0 && (
          <ChannelSection label="Fixados" icon={<PushPin size={11} weight="fill" />} serverId={serverId} type="pinned">
            {pinned.map((c) =>
              c.type !== 'voice' ? (
                <TextChannelRow key={c.id} channel={c} canSort={pinned.length > 1} section="pinned" />
              ) : (
                <VoiceChannelRow key={c.id} channel={c} canSort={pinned.length > 1} section="pinned" />
              ),
            )}
          </ChannelSection>
        )}

        <ChannelSection label="Texto" serverId={serverId} type="text" onAdd={admin ? () => openModal({ kind: 'create-channel', serverId, type: 'text' }) : undefined}>
          {text.map((c) => (
            <TextChannelRow key={c.id} channel={c} canSort={admin} />
          ))}
        </ChannelSection>

        <ChannelSection label="Voz" serverId={serverId} type="voice" onAdd={admin ? () => openModal({ kind: 'create-channel', serverId, type: 'voice' }) : undefined}>
          {voiceChannels.map((c) => (
            <VoiceChannelRow key={c.id} channel={c} canSort={admin} />
          ))}
        </ChannelSection>
      </div>

      <VoicePanel />
      <UserPanel />
    </aside>
  );
}

// ================================================= ordenar canais arrastando ===
// Dono/admin arrasta um canal dentro da própria seção (texto com texto, voz
// com voz). Uma linha mostra onde ele vai cair; soltando, a ordem muda na hora
// para todo mundo. Os fixados são de cada pessoa: qualquer um arrasta os seus,
// e a ordem nova vale só para ela. Pelo teclado: foco no canal + Alt+Shift+↑/↓.

interface ChannelDrag {
  id: ID;
  serverId: ID;
  type: Section;
}

/** Seção da barra: texto (com as listas de tarefas), voz ou os fixados. */
type Section = 'text' | 'voice' | 'pinned';
const sectionOf = (type: ChannelType): Section => (type === 'voice' ? 'voice' : 'text');

/** Meus fixados deste servidor, na minha ordem. */
function pinnedIn(serverId: ID) {
  const here = new Set(channelsOf(get(), serverId).map((c) => c.id));
  return get().pins.filter((id) => here.has(id));
}

function movePin(serverId: ID, id: ID, to: number) {
  const list = pinnedIn(serverId);
  if (!list.includes(id)) return;
  const ids = list.filter((x) => x !== id);
  ids.splice(Math.max(0, Math.min(ids.length, to)), 0, id);
  if (ids.join() === list.join()) return;
  // volta para os mesmos lugares da lista inteira: fixados de outros servidores não mexem
  const mine = new Set(list);
  let k = 0;
  reorderPins(get().pins.map((x) => (mine.has(x) ? ids[k++] : x)));
}

const useChannelDrag = create<{ drag: ChannelDrag | null }>(() => ({ drag: null }));

function moveChannel(serverId: ID, type: 'text' | 'voice', id: ID, to: number) {
  const list = channelsOf(get(), serverId)
    .filter((c) => sectionOf(c.type) === type)
    .map((c) => c.id);
  const from = list.indexOf(id);
  if (from < 0) return;
  const ids = list.filter((x) => x !== id);
  ids.splice(Math.max(0, Math.min(ids.length, to)), 0, id);
  if (ids.join() === list.join()) return;
  reorderChannels(serverId, type, ids).catch((err) => toast(err.message, 'error'));
}

function useChannelSort(channel: Channel, canSort: boolean, section: Section = sectionOf(channel.type)) {
  const drag = useChannelDrag((s) => s.drag);
  const [edge, setEdge] = useState<'before' | 'after' | null>(null);
  const ok = Boolean(drag && drag.serverId === channel.serverId && drag.type === section && drag.id !== channel.id);
  useEffect(() => {
    if (!ok) setEdge(null);
  }, [ok]);

  const siblings = () =>
    section === 'pinned'
      ? pinnedIn(channel.serverId)
      : channelsOf(get(), channel.serverId)
          .filter((c) => sectionOf(c.type) === section)
          .map((c) => c.id);
  const move = (id: ID, to: number) => (section === 'pinned' ? movePin(channel.serverId, id, to) : moveChannel(channel.serverId, section, id, to));

  const handle = canSort
    ? {
        draggable: true,
        onDragStart: (e: DragEvent) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('application/x-sintonia-channel', channel.id);
          useChannelDrag.setState({ drag: { id: channel.id, serverId: channel.serverId, type: section } });
        },
        onDragEnd: () => useChannelDrag.setState({ drag: null }),
        onKeyDown: (e: React.KeyboardEvent) => {
          if (!e.altKey || !e.shiftKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
          e.preventDefault();
          const at = siblings().indexOf(channel.id);
          move(channel.id, at + (e.key === 'ArrowUp' ? -1 : 1));
        },
      }
    : {};

  const target =
    ok && drag
      ? {
          onDragOver: (e: DragEvent<HTMLElement>) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const r = e.currentTarget.getBoundingClientRect();
            const next = e.clientY < r.top + r.height / 2 ? 'before' : 'after';
            if (next !== edge) setEdge(next);
          },
          onDragLeave: (e: DragEvent<HTMLElement>) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEdge(null);
          },
          onDrop: (e: DragEvent) => {
            e.preventDefault();
            const ids = siblings().filter((x) => x !== drag.id);
            const at = ids.indexOf(channel.id) + (edge === 'after' ? 1 : 0);
            setEdge(null);
            useChannelDrag.setState({ drag: null });
            move(drag.id, at);
          },
        }
      : {};

  const className = (drag?.id === channel.id ? ' is-ch-dragging' : '') + (ok && edge ? ` is-drop-${edge}` : '');
  return { handle, target, className };
}

function ChannelSection({
  label,
  onAdd,
  addLabel,
  icon,
  children,
  serverId,
  type,
}: {
  label: string;
  onAdd?: () => void;
  /** texto do botão "+" (padrão: criar canal) */
  addLabel?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  /** com servidor e tipo, a seção acompanha quando um canal dela está sendo arrastado */
  serverId?: ID;
  type?: Section;
}) {
  const sorting = useChannelDrag((s) => Boolean(serverId && s.drag?.serverId === serverId && s.drag.type === type));
  return (
    <section className="ch-section">
      <header className="ch-section-head">
        <span className="label">
          {icon && <span className="ch-section-icon">{icon}</span>}
          {label}
        </span>
        <i className="ch-section-rule" />
        {onAdd && (
          <button className="ch-add" onClick={onAdd} aria-label={addLabel ?? `Criar canal de ${label.toLowerCase()}`} data-tip={addLabel ?? 'Criar canal'}>
            <Plus size={13} weight="bold" />
          </button>
        )}
      </header>
      <ul className={`ch-list${sorting ? ' is-sorting' : ''}`}>{children}</ul>
    </section>
  );
}

function TextChannelRow({ channel, canSort, section }: { channel: Channel; canSort: boolean; section?: Section }) {
  const active = useStore((s) => s.view.kind === 'server' && s.view.channelId === channel.id);
  const unread = useStore((s) => !active && isUnread(s, channel));
  const pings = useStore((s) => (active ? 0 : pingCount(s, channel.id)));
  // o canal de novidades da Sintonia: outra cor e um megafone no lugar do #
  const news = useStore((s) => s.updatesChannel === channel.id);
  const sort = useChannelSort(channel, canSort, section);
  return (
    <li className={sort.className.trim() || undefined} {...sort.target}>
      <button
        {...sort.handle}
        className={`ch-row${active ? ' is-active' : ''}${unread ? ' is-unread' : ''}${news ? ' is-news' : ''}`}
        onClick={() => openChannel(channel.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          openMenu({ x: e.clientX, y: e.clientY, kind: 'channel', id: channel.id });
        }}
      >
        {channel.type === 'tasks' ? (
          <ListChecks size={17} weight="bold" className="ch-icon" aria-label="lista de tarefas" />
        ) : news ? (
          <Megaphone size={17} weight="fill" className="ch-icon" aria-label="novidades da Sintonia" />
        ) : (
          <Hash size={17} weight="bold" className="ch-icon" />
        )}
        <span className="ch-name">{channel.name}</span>
        {channel.roles && <LockSimple size={12} weight="fill" className="ch-lock" aria-label="canal fechado" />}
        {pings > 0 ? (
          <span className="ping-badge mono" aria-label={`te chamaram ${pings} ${pings === 1 ? 'vez' : 'vezes'}`}>
            @{pings > 9 ? '9+' : pings}
          </span>
        ) : (
          unread && <i className="ch-unread" aria-label="mensagens novas" />
        )}
      </button>
    </li>
  );
}

// ============================================ arrastar entre salas de voz ===
// Pega alguém da lista de uma sala e solta em outra sala do mesmo servidor.
// Eu sempre posso me arrastar; os outros, só se eu for dono ou admin. Ao
// passar por cima de uma sala, um mini portal abre nela (na cor de quem está
// sendo arrastado); soltando, a pessoa é sugada pelo portal de uma sala e
// sai pelo da outra.

interface VoiceDrag {
  sessionId: ID;
  userId: ID;
  serverId: ID;
  channelId: ID;
  portalColor: string | undefined;
}

const useVoiceDrag = create<{ drag: VoiceDrag | null }>(() => ({ drag: null }));

function moveToChannel(d: VoiceDrag, channelId: ID) {
  const s = get();
  if (d.sessionId === s.sessionId) {
    // Sou eu, nesta janela: é só trocar de sala (e a tela vem junto, se eu estava olhando a sala antiga).
    const viewing = s.view.kind === 'server' && s.view.channelId === d.channelId;
    voice.join(channelId);
    if (viewing) openChannel(channelId);
  } else {
    send({ op: 'voice.move', sessionId: d.sessionId, channelId });
  }
}

/** Deixa uma sala receber alguém arrastado. */
function useVoiceDrop(channel: Channel) {
  const drag = useVoiceDrag((s) => s.drag);
  const [over, setOver] = useState(false);
  const ok = Boolean(drag && drag.serverId === channel.serverId && drag.channelId !== channel.id);
  useEffect(() => {
    if (!ok) setOver(false);
  }, [ok]);
  if (!ok || !drag) return { props: {}, className: '', over: false, color: undefined };
  return {
    over,
    color: drag.portalColor,
    className: over ? ' is-drop-over' : ' is-drop-ok',
    props: {
      onDragOver: (e: DragEvent) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (!over) setOver(true);
      },
      onDragLeave: (e: DragEvent<HTMLElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        setOver(false);
        useVoiceDrag.setState({ drag: null });
        moveToChannel(drag, channel.id);
      },
    },
  };
}

/** Quanto dura a saída pelo portal na lista (tem que bater com o fx.css). */
const LEAVE_MS = 1300;

/** Quem está na sala + quem acabou de sair (sendo sugado de volta pelo portal). */
function VoiceUsers({ occupants }: { occupants: VoiceState[] }) {
  const rows = useExiting(occupants, (o) => o.sessionId, LEAVE_MS);
  if (!rows.length) return null;
  return (
    <ul className="voice-users">
      {rows.map(({ item: o, leaving }) => (
        <VoiceUserRow key={o.sessionId} state={o} leaving={leaving} />
      ))}
    </ul>
  );
}

function VoiceChannelRow({ channel, canSort, section }: { channel: Channel; canSort: boolean; section?: Section }) {
  const occupants = useStore(useShallow((s) => voiceIn(s, channel.id)));
  const viewing = useStore((s) => s.view.kind === 'server' && s.view.channelId === channel.id);
  const mine = useVoice((s) => s.channelId === channel.id);
  const live = occupants.some((o) => o.streaming);
  // Mensagem nova no chat da sala (que não estou vendo agora).
  const chatUnread = useStore((s) => !(viewing && s.voiceChatOpen) && isUnread(s, channel));
  const pings = useStore((s) => (viewing && s.voiceChatOpen ? 0 : pingCount(s, channel.id)));
  const song = useStore((s) => {
    const m = s.music[channel.id];
    return m?.playing && m.queue[m.index] ? `${m.queue[m.index].name} · ${m.queue[m.index].artists}` : null;
  });
  const drop = useVoiceDrop(channel);
  const sort = useChannelSort(channel, canSort, section);
  return (
    <li
      className={`ch-voice${drop.className}${sort.className}`}
      {...drop.props}
      {...sort.target}
      style={{ '--portal-c': drop.color } as CSSProperties}
    >
      {drop.over && <Portal size={22} mini className="drop-portal" />}
      <button
        {...sort.handle}
        className={`ch-row is-voice${viewing ? ' is-active' : ''}${mine ? ' is-connected' : ''}`}
        onClick={() => {
          openChannel(channel.id);
          if (!mine) voice.join(channel.id);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          openMenu({ x: e.clientX, y: e.clientY, kind: 'channel', id: channel.id });
        }}
      >
        <SpeakerHigh size={17} weight={mine ? 'fill' : 'bold'} className="ch-icon" />
        <span className="ch-name">{channel.name}</span>
        {channel.roles && <LockSimple size={12} weight="fill" className="ch-lock" aria-label="canal fechado" />}
        {pings > 0 ? (
          <span className="ping-badge mono" aria-label={`te chamaram ${pings} ${pings === 1 ? 'vez' : 'vezes'} no chat da sala`}>
            @{pings > 9 ? '9+' : pings}
          </span>
        ) : chatUnread && (
          <span className="ch-chat-unread" data-tip="Mensagem nova no chat da sala" aria-label="mensagem nova no chat da sala">
            <ChatCircleDots size={14} weight="fill" />
          </span>
        )}
        {song && (
          <span className="ch-music" data-tip={`♪ ${song}`} aria-label={`Tocando ${song}`}>
            <Equalizer on small />
          </span>
        )}
        {live && <span className="live-tag">ao vivo</span>}
        {occupants.length > 0 && !live && <span className="ch-count mono">{occupants.length}</span>}
      </button>
      {/* Aparecem ao passar o mouse na sala: abrir o chat dela (sem entrar na voz) e convidar. */}
      <div className="ch-actions">
        <IconButton
          label="Abrir chat"
          className={chatUnread ? 'has-unread' : ''}
          onClick={() => {
            setVoiceChat(true);
            openChannel(channel.id);
          }}
        >
          <ChatCircleDots size={15} weight={chatUnread ? 'fill' : 'bold'} />
        </IconButton>
        <IconButton label="Convidar" onClick={() => openModal({ kind: 'invite', serverId: channel.serverId })}>
          <UserPlus size={15} weight="bold" />
        </IconButton>
      </div>
      <VoiceUsers occupants={occupants} />
    </li>
  );
}

export function VoiceUserRow({ state: v, leaving = false }: { state: VoiceState; leaving?: boolean }) {
  const user = useStore((s) => s.users[v.userId]);
  const name = useStore((s) => nameOf(s, v.userId, v.serverId));
  const mySession = useStore((s) => s.sessionId);
  const isMe = v.sessionId === mySession;
  const connected = useVoice((s) => Boolean(s.remote[v.sessionId]) || isMe);
  const speaking = useSpeaking(connected ? (isMe ? 'self' : `voice:${v.sessionId}`) : null);
  // Acabou de entrar (não é quem já estava lá quando a lista abriu): chega por um portal.
  const [arriving] = useState(() => {
    const s = get();
    return Date.now() + s.clockOffset - v.joinedAt < 2500;
  });
  // Arrastar: eu mesmo sempre; os outros, se eu for dono/admin do servidor.
  const canDrag = useStore((s) => !leaving && (v.userId === s.me?.id || canI(s, v.serverId, 'moveMembers')));
  const dragging = useVoiceDrag((s) => s.drag?.sessionId === v.sessionId);
  const effect = user?.voiceEffect ?? 'portal';
  const cls = [`fx-${effect}`, leaving ? 'is-leaving' : arriving ? 'is-arriving' : '', dragging ? 'is-drag-source' : ''].filter(Boolean).join(' ');
  return (
    <li className={cls || undefined} style={{ '--portal-c': user?.portalColor } as CSSProperties} aria-hidden={leaving || undefined}>
      <button
        className="voice-user"
        draggable={canDrag}
        title={canDrag ? (isMe ? 'Arraste para outra sala para trocar de call' : 'Arraste para levar para outra sala') : undefined}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('application/x-sintonia-voice', v.sessionId);
          const avatar = e.currentTarget.querySelector('.voice-user-avatar > .avatar');
          if (avatar) e.dataTransfer.setDragImage(avatar, 11, 11);
          useVoiceDrag.setState({
            drag: { sessionId: v.sessionId, userId: v.userId, serverId: v.serverId, channelId: v.channelId, portalColor: user?.portalColor },
          });
        }}
        onDragEnd={() => useVoiceDrag.setState({ drag: null })}
        onClick={() => openModal({ kind: 'profile', userId: v.userId })}
        onContextMenu={(e) => {
          e.preventDefault();
          openMenu({ x: e.clientX, y: e.clientY, kind: 'user', id: v.userId, serverId: v.serverId });
        }}
      >
        <span className="voice-user-avatar">
          <RowFx effect={effect} phase={leaving ? 'out' : arriving ? 'in' : null} />
          <Avatar user={user} size={22} speaking={speaking && !v.muted} levelKey={connected ? (isMe ? 'self' : `voice:${v.sessionId}`) : null} />
        </span>
        <span className={`voice-user-name${speaking && !v.muted ? ' is-speaking' : ''}`}>{name}</span>
        <span className="voice-user-flags">
          {v.streaming && <span className="live-tag">ao vivo</span>}
          {v.camera && <VideoCamera size={14} weight="fill" />}
          {v.deafened ? <SpeakerSlash size={14} weight="fill" className="is-off" /> : v.muted && <MicrophoneSlash size={14} weight="fill" className="is-off" />}
        </span>
      </button>
    </li>
  );
}

// ================================================================ início ===
export function HomeSidebar() {
  const active = useStore(
    useShallow((s) => {
      const byChannel = new Map<ID, number>();
      for (const v of Object.values(s.voice)) byChannel.set(v.channelId, (byChannel.get(v.channelId) ?? 0) + 1);
      return [...byChannel.keys()].map((id) => s.channels[id]).filter(Boolean);
    }),
  );
  return (
    <aside className="sidebar" data-pane="sidebar">
      <div className="sidebar-head is-static">
        <House size={18} weight="bold" />
        <span className="sidebar-title">Início</span>
      </div>
      <div className="sidebar-scroll">
        <DmSection />
        <ChannelSection label="Em voz agora">
          {active.length === 0 && <li className="ch-empty">Ninguém em voz. Silêncio de rádio.</li>}
          {active.map((c) => (
            <HomeVoiceRow key={c.id} channel={c} />
          ))}
        </ChannelSection>
      </div>
      <VoicePanel />
      <UserPanel />
    </aside>
  );
}

function DmSection() {
  const threads = useStore(useShallow((s) => dmList(s)));
  return (
    <ChannelSection label="Mensagens diretas" onAdd={() => openModal({ kind: 'new-dm' })} addLabel="Nova conversa">
      {threads.length === 0 && (
        <li className="ch-empty">
          Ninguém no privado ainda. Clique no <b>+</b> ou no perfil de alguém e mande um oi.
        </li>
      )}
      {threads.map((t) => (
        <DmRow key={t.id} threadId={t.id} />
      ))}
    </ChannelSection>
  );
}

function DmRow({ threadId }: { threadId: ID }) {
  const thread = useStore((s) => s.dms[threadId]);
  const user = useStore((s) => (thread ? s.users[thread.userId] : undefined));
  const status = useStore((s) => (thread ? (s.presence[thread.userId] ?? 'offline') : 'offline'));
  const active = useStore((s) => s.view.kind === 'dm' && s.view.threadId === threadId);
  const unread = useStore((s) => !active && Boolean(thread) && isDmUnread(s, thread!));
  const typing = useStore((s) => {
    const t = thread ? s.typing[threadId]?.[thread.userId] : 0;
    return Boolean(t && t > Date.now());
  });
  const calling = useStore((s) => Boolean(s.calls[threadId] && s.calls[threadId].from !== s.me?.id));
  const inCall = useStore((s) => Object.values(s.voice).some((v) => v.channelId === threadId));
  if (!thread) return null;
  return (
    <li>
      <button
        className={`dm-row${active ? ' is-active' : ''}${unread ? ' is-unread' : ''}`}
        onClick={() => openDm(threadId)}
        onContextMenu={(e) => {
          e.preventDefault();
          openMenu({ x: e.clientX, y: e.clientY, kind: 'user', id: thread.userId });
        }}
      >
        <Avatar user={user} size={30} status={status} ring={active ? 'var(--ink-4)' : 'var(--ink-1)'} />
        <span className="dm-row-text">
          <span className="dm-row-name">{user?.displayName ?? 'alguém'}</span>
          <span className="dm-row-sub">{calling ? 'te ligando…' : inCall ? 'em ligação' : typing ? 'digitando…' : user?.statusText || `@${user?.username ?? ''}`}</span>
        </span>
        {(calling || inCall) && <PhoneCall size={17} weight="fill" className="dm-row-call" />}
        {unread && <i className="dm-row-dot" aria-label="mensagem nova" />}
      </button>
    </li>
  );
}

function HomeVoiceRow({ channel }: { channel: Channel }) {
  const server = useStore((s) => s.servers[channel.serverId]);
  const occupants = useStore(useShallow((s) => voiceIn(s, channel.id)));
  const drop = useVoiceDrop(channel);
  return (
    <li className={`ch-voice${drop.className}`} {...drop.props} style={{ '--portal-c': drop.color } as CSSProperties}>
      {drop.over && <Portal size={22} mini className="drop-portal" />}
      <button className="ch-row is-voice" onClick={() => openChannel(channel.id)}>
        <SpeakerHigh size={17} weight="bold" className="ch-icon" />
        <span className="ch-name">
          {channel.name}
          <small> · {server?.name}</small>
        </span>
      </button>
      <VoiceUsers occupants={occupants} />
    </li>
  );
}

// ======================================================== painel de voz ===
/** Caí (ou recarreguei) no meio de uma ligação e a outra pessoa ainda está lá. */
function PendingCall() {
  const threadId = useStore(
    (s) => Object.values(s.voice).find((v) => !v.serverId && v.userId !== s.me?.id && s.dms[v.channelId] && !s.calls[v.channelId])?.channelId ?? null,
  );
  const name = useStore((s) => (threadId ? nameOf(s, s.dms[threadId].userId) : ''));
  if (!threadId) return null;
  return (
    <div className="voice-panel">
      <div className="voice-panel-top">
        <span className="voice-panel-where">
          <strong>{name} está te esperando</strong>
          <span>a ligação continua</span>
        </span>
        <Button size="sm" variant="primary" onClick={() => answerCall(threadId)}>
          Voltar
        </Button>
      </div>
    </div>
  );
}

function VoicePanel() {
  const { channelId, status, ping, route, camera, streaming } = useVoice(
    useShallow((s) => ({ channelId: s.channelId, status: s.status, ping: s.ping, route: s.route, camera: s.camera, streaming: s.streaming })),
  );
  const channel = useStore((s) => (channelId ? s.channels[channelId] : null));
  const server = useStore((s) => (channel ? s.servers[channel.serverId] : null));
  const dm = useStore((s) => (channelId ? s.dms[channelId] : null));
  const dmName = useStore((s) => (dm ? nameOf(s, dm.userId) : ''));
  const calling = useStore((s) => Boolean(dm && s.calls[dm.id]));
  if (!channelId) return <PendingCall />;
  if (!channel && !dm) return null;

  const quality = ping === null ? 0 : ping < 80 ? 3 : ping < 180 ? 2 : 1;
  const tip =
    status !== 'connected'
      ? 'Abrindo portal…'
      : ping === null
        ? dm
          ? 'Esperando a outra pessoa'
          : 'Sozinho no canal'
        : `${ping} ms · ${route === 'relay' ? 'via servidor TURN' : 'conexão direta'}`;

  return (
    <div className={`voice-panel is-${status}`}>
      <div className="voice-panel-top">
        <span className={`bars q${quality}`} data-tip={tip} aria-label={tip}>
          <i />
          <i />
          <i />
        </span>
        <button className="voice-panel-where" onClick={() => (channel ? openChannel(channel.id) : openDm(channelId))}>
          <strong>{status !== 'connected' ? 'Abrindo portal…' : channel ? 'Voz conectada' : calling ? 'Chamando…' : 'Em ligação'}</strong>
          <span>{channel ? `${channel.name} / ${server?.name}` : dmName}</span>
        </button>
        <IconButton label={channel ? 'Sair da voz' : 'Desligar'} danger onClick={() => voice.leave()}>
          <PhoneDisconnect size={19} weight="fill" />
        </IconButton>
      </div>
      <div className="voice-panel-actions">
        <button className={`vp-btn${camera ? ' is-on' : ''}`} onClick={() => voice.toggleCamera()}>
          <VideoCamera size={17} weight={camera ? 'fill' : 'bold'} />
          Câmera
        </button>
        <button
          className={`vp-btn${streaming ? ' is-live' : ''}`}
          onClick={() => (streaming ? voice.stopStream() : openModal({ kind: 'go-live' }))}
        >
          <MonitorArrowUp size={17} weight={streaming ? 'fill' : 'bold'} />
          {streaming ? 'Parar' : 'Transmitir'}
        </button>
      </div>
    </div>
  );
}

// ======================================================== painel do eu ===
function UserPanel() {
  const me = useStore((s) => s.me);
  const status = useStore((s) => (s.me ? s.presence[s.me.id] : 'online')) || 'online';
  const { muted, deafened, inVoice } = useVoice(useShallow((s) => ({ muted: s.muted, deafened: s.deafened, inVoice: Boolean(s.channelId) })));
  const speaking = useSpeaking(inVoice ? 'self' : null);
  const paused = useStore(pausedUntil);
  const [open, setOpen] = useState(false);
  const pop = usePresence(open ? true : null, 140);
  const popRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
  useDismiss(popRef, open, () => setOpen(false), chipRef);
  if (!me) return null;

  return (
    <div className="user-panel">
      <button
        ref={chipRef}
        className={`user-chip${open ? ' is-open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Avatar user={me} size={34} status={paused ? 'offline' : status} speaking={speaking && !muted} levelKey={inVoice ? 'self' : null} ring="var(--ink-0)" />
        <span className="user-chip-text">
          <strong>{me.displayName}</strong>
          <span className="user-chip-sub">
            <span className="user-chip-swap">
              <span>{paused ? `Em pausa até ${fmtTime(paused)}` : me.statusText || PRESENCE_LABEL[status]}</span>
              <span className="mono">@{me.username}</span>
            </span>
          </span>
        </span>
      </button>
      {pop.item && <MePopover ref={popRef} leaving={pop.leaving} status={paused ? 'offline' : status} onClose={() => setOpen(false)} />}
      <IconButton label={muted ? 'Ligar microfone' : 'Silenciar'} active={muted} className={muted ? 'is-off' : ''} onClick={() => voice.setMuted(!muted)}>
        {muted ? <MicrophoneSlash size={19} weight="fill" /> : <Microphone size={19} weight="bold" />}
      </IconButton>
      <IconButton label={deafened ? 'Voltar a ouvir' : 'Ensurdecer'} active={deafened} className={deafened ? 'is-off' : ''} onClick={() => voice.setDeafened(!deafened)}>
        {deafened ? <SpeakerSlash size={19} weight="fill" /> : <Headphones size={19} weight="bold" />}
      </IconButton>
      <IconButton label="Configurações" onClick={() => setState({ settingsOpen: 'account' })}>
        <GearSix size={19} weight="bold" />
      </IconButton>
    </div>
  );
}

// ----------------------------------------------------- popover do eu -----
function MePopover({
  ref,
  leaving,
  status,
  onClose,
}: {
  ref: React.Ref<HTMLDivElement>;
  leaving: boolean;
  status: PresenceStatus;
  onClose: () => void;
}) {
  const me = useStore((s) => s.me)!;
  const chosen = useSettings((s) => s.presence);
  const paused = useStore(pausedUntil);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(me.statusText ?? '');
  const [saving, setSaving] = useState(false);

  const saveNote = async (value: string) => {
    const next = value.trim();
    if (next === (me.statusText ?? '')) return setEditing(false);
    setSaving(true);
    try {
      await updateMe({ statusText: next });
      setEditing(false);
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setSaving(false);
  };

  return (
    <div
      ref={ref}
      className={`me-pop${leaving ? ' is-leaving' : ''}`}
      role="dialog"
      aria-label="Seu perfil e status"
      style={{ '--accent': me.accent } as React.CSSProperties}
    >
      <div className="me-pop-banner" />
      <div className="me-pop-id">
        <Avatar user={me} size={56} status={status} ring="var(--ink-0)" />
        <span className="grow">
          <strong>{me.displayName}</strong>
          <span className="mono">@{me.username}</span>
        </span>
      </div>

      {editing ? (
        <form
          className="me-pop-note is-editing"
          onSubmit={(e) => {
            e.preventDefault();
            saveNote(note);
          }}
        >
          <ChatCircleDots size={16} weight="fill" />
          <input
            className="me-pop-note-input"
            value={note}
            maxLength={LIMITS.statusTextMax}
            placeholder="Jogando CS, volto às 22h…"
            autoFocus
            disabled={saving}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setNote(me.statusText ?? '');
                setEditing(false);
              }
            }}
            onBlur={() => saveNote(note)}
          />
        </form>
      ) : (
        <button className={`me-pop-note${me.statusText ? '' : ' is-empty'}`} onClick={() => (setNote(me.statusText ?? ''), setEditing(true))}>
          <ChatCircleDots size={16} weight={me.statusText ? 'fill' : 'bold'} />
          <span className="grow">{me.statusText || 'Deixar um recado'}</span>
          {me.statusText ? (
            <span
              role="button"
              tabIndex={0}
              className="me-pop-note-clear"
              aria-label="Apagar recado"
              onClick={(e) => {
                e.stopPropagation();
                saveNote('');
              }}
            >
              <X size={12} weight="bold" />
            </span>
          ) : (
            <PencilSimple size={14} weight="bold" className="me-pop-note-pen" />
          )}
        </button>
      )}

      <div className="me-pop-list" role="menu">
        {(['online', 'idle', 'dnd'] as const).map((st) => (
          <button key={st} role="menuitemradio" aria-checked={chosen === st} className={`menu-item${chosen === st ? ' is-on' : ''}`} onClick={() => setPresence(st)}>
            <i className={`status-dot status-${st} is-inline`} />
            <span className="grow">{PRESENCE_LABEL[st]}</span>
            {st === 'dnd' && <small>sem sons nem avisos</small>}
            {chosen === st && <Check size={14} weight="bold" className="menu-check" />}
          </button>
        ))}
        <div className="me-pop-pause">
          <p>
            <Pause size={14} weight="fill" />
            <span className="grow">{paused ? `Em pausa até ${fmtUntil(paused)}` : 'Pausar tudo por'}</span>
            <button type="button" className="link-btn" onClick={() => (paused ? resume() : (onClose(), setState({ settingsOpen: 'privacy' })))}>
              {paused ? 'voltar agora' : 'o que é?'}
            </button>
          </p>
          {!paused && <PauseKeys small onPick={onClose} />}
        </div>
        <div className="menu-sep" />
        <button
          role="menuitem"
          className="menu-item"
          onClick={() => {
            onClose();
            openModal({ kind: 'profile', userId: me.id });
          }}
        >
          <UserCircle size={16} weight="bold" />
          Ver meu perfil
        </button>
        <button
          role="menuitem"
          className="menu-item"
          onClick={() => {
            onClose();
            setState({ settingsOpen: 'account' });
          }}
        >
          <PencilSimple size={16} weight="bold" />
          Editar perfil
        </button>
        <button
          role="menuitem"
          className="menu-item"
          onClick={() => {
            navigator.clipboard.writeText(`@${me.username}`).catch(() => {});
            toast('Usuário copiado.', 'ok');
            onClose();
          }}
        >
          <Copy size={16} weight="bold" />
          Copiar @{me.username}
        </button>
      </div>
    </div>
  );
}
