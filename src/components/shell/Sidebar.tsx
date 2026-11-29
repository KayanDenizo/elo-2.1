import {
  CaretDown,
  GearSix,
  Hash,
  Headphones,
  House,
  Microphone,
  MicrophoneSlash,
  MonitorArrowUp,
  PhoneDisconnect,
  Plus,
  SpeakerHigh,
  SpeakerSlash,
  UserPlus,
  VideoCamera,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Channel, ID, VoiceState } from '../../../shared/protocol.ts';
import { PRESENCE_LABEL } from '../../lib/format.ts';
import { useSpeaking } from '../../lib/hooks.ts';
import { send } from '../../lib/socket.ts';
import {
  channelsOf,
  isUnread,
  openChannel,
  openMenu,
  openModal,
  setState,
  useStore,
  voiceIn,
} from '../../lib/store.ts';
import { useVoice, voice } from '../../lib/voice/engine.ts';
import { Avatar, IconButton, ServerIcon } from '../ui/index.tsx';

// =========================================================== servidor ====
export function ServerSidebar({ serverId }: { serverId: ID }) {
  const server = useStore((s) => s.servers[serverId]);
  const channels = useStore(useShallow((s) => channelsOf(s, serverId)));
  const [menuOpen, setMenuOpen] = useState(false);
  if (!server) return <aside className="sidebar" />;
  const admin = server.role !== 'member';
  const text = channels.filter((c) => c.type === 'text');
  const voiceChannels = channels.filter((c) => c.type === 'voice');

  return (
    <aside className="sidebar">
      <button
        className={`sidebar-head${menuOpen ? ' is-open' : ''}`}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenuOpen(true);
          openMenu({ x: r.left + 8, y: r.bottom + 4, kind: 'server', id: serverId });
          const close = () => (setMenuOpen(false), window.removeEventListener('pointerdown', close));
          setTimeout(() => window.addEventListener('pointerdown', close), 0);
        }}
      >
        <ServerIcon server={server} size={26} />
        <span className="sidebar-title">{server.name}</span>
        <CaretDown size={14} weight="bold" className="sidebar-caret" />
      </button>

      <div className="sidebar-scroll">
        <button className="invite-cta" onClick={() => openModal({ kind: 'invite', serverId })}>
          <UserPlus size={16} weight="bold" />
          Chamar a galera
        </button>

        <ChannelSection label="Texto" onAdd={admin ? () => openModal({ kind: 'create-channel', serverId, type: 'text' }) : undefined}>
          {text.map((c) => (
            <TextChannelRow key={c.id} channel={c} />
          ))}
        </ChannelSection>

        <ChannelSection label="Voz" onAdd={admin ? () => openModal({ kind: 'create-channel', serverId, type: 'voice' }) : undefined}>
          {voiceChannels.map((c) => (
            <VoiceChannelRow key={c.id} channel={c} />
          ))}
        </ChannelSection>
      </div>

      <VoicePanel />
      <UserPanel />
    </aside>
  );
}

function ChannelSection({ label, onAdd, children }: { label: string; onAdd?: () => void; children: React.ReactNode }) {
  return (
    <section className="ch-section">
      <header className="ch-section-head">
        <span className="label">{label}</span>
        <i className="ch-section-rule" />
        {onAdd && (
          <button className="ch-add" onClick={onAdd} aria-label={`Criar canal de ${label.toLowerCase()}`} data-tip="Criar canal">
            <Plus size={13} weight="bold" />
          </button>
        )}
      </header>
      <ul className="ch-list">{children}</ul>
    </section>
  );
}

function TextChannelRow({ channel }: { channel: Channel }) {
  const active = useStore((s) => s.view.kind === 'server' && s.view.channelId === channel.id);
  const unread = useStore((s) => !active && isUnread(s, channel));
  return (
    <li>
      <button
        className={`ch-row${active ? ' is-active' : ''}${unread ? ' is-unread' : ''}`}
        onClick={() => openChannel(channel.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          openMenu({ x: e.clientX, y: e.clientY, kind: 'channel', id: channel.id });
        }}
      >
        <Hash size={17} weight="bold" className="ch-icon" />
        <span className="ch-name">{channel.name}</span>
        {unread && <i className="ch-unread" aria-label="mensagens novas" />}
      </button>
    </li>
  );
}

function VoiceChannelRow({ channel }: { channel: Channel }) {
  const occupants = useStore(useShallow((s) => voiceIn(s, channel.id)));
  const viewing = useStore((s) => s.view.kind === 'server' && s.view.channelId === channel.id);
  const mine = useVoice((s) => s.channelId === channel.id);
  const live = occupants.some((o) => o.streaming);
  return (
    <li>
      <button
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
        {live && <span className="live-tag">ao vivo</span>}
        {occupants.length > 0 && !live && <span className="ch-count mono">{occupants.length}</span>}
      </button>
      {occupants.length > 0 && (
        <ul className="voice-users">
          {occupants.map((o) => (
            <VoiceUserRow key={o.sessionId} state={o} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function VoiceUserRow({ state: v }: { state: VoiceState }) {
  const user = useStore((s) => s.users[v.userId]);
  const mySession = useStore((s) => s.sessionId);
  const isMe = v.sessionId === mySession;
  const connected = useVoice((s) => Boolean(s.remote[v.sessionId]) || isMe);
  const speaking = useSpeaking(connected ? (isMe ? 'self' : `voice:${v.sessionId}`) : null);
  return (
    <li>
      <button
        className="voice-user"
        onClick={() => openModal({ kind: 'profile', userId: v.userId })}
        onContextMenu={(e) => {
          e.preventDefault();
          openMenu({ x: e.clientX, y: e.clientY, kind: 'user', id: v.userId, serverId: v.serverId });
        }}
      >
        <Avatar user={user} size={22} speaking={speaking && !v.muted} />
        <span className={`voice-user-name${speaking && !v.muted ? ' is-speaking' : ''}`}>{user?.displayName}</span>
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
    <aside className="sidebar">
      <div className="sidebar-head is-static">
        <House size={18} weight="bold" />
        <span className="sidebar-title">Início</span>
      </div>
      <div className="sidebar-scroll">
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

function HomeVoiceRow({ channel }: { channel: Channel }) {
  const server = useStore((s) => s.servers[channel.serverId]);
  const occupants = useStore(useShallow((s) => voiceIn(s, channel.id)));
  return (
    <li>
      <button className="ch-row is-voice" onClick={() => openChannel(channel.id)}>
        <SpeakerHigh size={17} weight="bold" className="ch-icon" />
        <span className="ch-name">
          {channel.name}
          <small> · {server?.name}</small>
        </span>
      </button>
      <ul className="voice-users">
        {occupants.map((o) => (
          <VoiceUserRow key={o.sessionId} state={o} />
        ))}
      </ul>
    </li>
  );
}

// ======================================================== painel de voz ===
function VoicePanel() {
  const { channelId, status, ping, route, camera, streaming } = useVoice(
    useShallow((s) => ({ channelId: s.channelId, status: s.status, ping: s.ping, route: s.route, camera: s.camera, streaming: s.streaming })),
  );
  const channel = useStore((s) => (channelId ? s.channels[channelId] : null));
  const server = useStore((s) => (channel ? s.servers[channel.serverId] : null));
  if (!channelId || !channel) return null;

  const quality = ping === null ? 0 : ping < 80 ? 3 : ping < 180 ? 2 : 1;
  const tip =
    status !== 'connected'
      ? 'Conectando…'
      : ping === null
        ? 'Sozinho no canal'
        : `${ping} ms · ${route === 'relay' ? 'via servidor TURN' : 'conexão direta'}`;

  return (
    <div className={`voice-panel is-${status}`}>
      <div className="voice-panel-top">
        <span className={`bars q${quality}`} data-tip={tip} aria-label={tip}>
          <i />
          <i />
          <i />
        </span>
        <button className="voice-panel-where" onClick={() => openChannel(channel.id)}>
          <strong>{status === 'connected' ? 'Voz conectada' : 'Conectando…'}</strong>
          <span>
            {channel.name} / {server?.name}
          </span>
        </button>
        <IconButton label="Sair da voz" danger onClick={() => voice.leave()}>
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
  const [statusMenu, setStatusMenu] = useState(false);
  if (!me) return null;

  return (
    <div className="user-panel">
      <button className="user-chip" onClick={() => setStatusMenu((v) => !v)} aria-haspopup="menu" aria-expanded={statusMenu}>
        <Avatar user={me} size={34} status={status} speaking={speaking && !muted} ring="var(--ink-0)" />
        <span className="user-chip-text">
          <strong>{me.displayName}</strong>
          <span>{PRESENCE_LABEL[status]}</span>
        </span>
      </button>
      {statusMenu && (
        <div className="status-menu" role="menu" onMouseLeave={() => setStatusMenu(false)}>
          {(['online', 'idle', 'dnd'] as const).map((st) => (
            <button
              key={st}
              role="menuitem"
              className={`menu-item${status === st ? ' is-on' : ''}`}
              onClick={() => {
                send({ op: 'presence', status: st });
                setStatusMenu(false);
              }}
            >
              <i className={`status-dot status-${st} is-inline`} />
              {PRESENCE_LABEL[st]}
            </button>
          ))}
          <div className="menu-sep" />
          <p className="status-menu-handle mono">@{me.username}</p>
        </div>
      )}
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
