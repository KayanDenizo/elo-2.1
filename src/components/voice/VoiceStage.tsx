import {
  ArrowsIn,
  ArrowsOut,
  CameraRotate,
  ChatCircleDots,
  CornersOut,
  GameController,
  Headphones,
  Microphone,
  MicrophoneSlash,
  MonitorArrowUp,
  ArrowsLeftRight,
  MusicNotes,
  PencilLine,
  PhoneDisconnect,
  SpeakerHigh,
  SpeakerSlash,
  VideoCamera,
  VideoCameraSlash,
  Waveform,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ID, VoiceState } from '../../../shared/protocol.ts';
import { useBack } from '../../lib/back.ts';
import { canShareScreen, isTouch, useDevice } from '../../lib/device.ts';
import { useSpeaking } from '../../lib/hooks.ts';
import { useExiting, usePresence } from '../../lib/motion.ts';
import { useSettings } from '../../lib/settings.ts';
import { useComboLabel } from '../../lib/shortcuts.ts';
import { get as getStore, isUnread, nameOf, openMenu, openModal, setRadioPanel, setVoiceChat, useStore, voiceIn } from '../../lib/store.ts';
import { chessSupported } from '../../lib/chess.ts';
import { rpsSupported, useRpsActive } from '../../lib/rps.ts';
import { useVoice, voice } from '../../lib/voice/engine.ts';
import { StageFx, TileFx } from '../fx/VoiceFx.tsx';
import { HeadNews } from '../shell/WhatsNew.tsx';
import { Avatar, Button, Slider, SpeechBubble, VuMeter } from '../ui/index.tsx';
import { Equalizer, RadioPanel } from './RadioPanel.tsx';
import { ChessTable, ChessWatch, useChessTable } from './Chess.tsx';
import { SnakeArena, useSnakeStage } from './Snake.tsx';
import { BoardTable, useBoardStage } from './Board.tsx';
import { boardSupported, openBoard, useBoard } from '../../lib/board.ts';
import { GamesPanel, toggleGames, useGames, usePlaying } from './Games.tsx';
import { SoundboardPanel, SoundFlash, toggleSoundboard, useHasSoundboard, useSoundboard } from './Soundboard.tsx';
import { RpsSpectator, RpsStage } from './Rps.tsx';
import { VoiceChatPanel } from './VoiceChat.tsx';
import { BackButton } from '../shell/BackButton.tsx';

export const AUDIO_LABEL = {
  app: 'som só do app',
  system: 'som do PC, sem a chamada',
  loopback: 'som do PC inteiro',
  none: 'sem som',
} as const;

export function VoiceStage({ channelId }: { channelId: ID }) {
  const channel = useStore((s) => s.channels[channelId]);
  const server = useStore((s) => (channel ? s.servers[channel.serverId] : null));
  const occupants = useStore(useShallow((s) => voiceIn(s, channelId)));
  const mine = useVoice((s) => s.channelId === channelId);
  const focus = useVoice((s) => s.focus);
  const mySession = useStore((s) => s.sessionId);
  const myPortal = useStore((s) => s.me?.portalColor);
  const myEffect = useStore((s) => s.me?.voiceEffect ?? 'portal');
  const duel = useRpsActive();
  const table = useChessTable(channelId);
  const arena = useSnakeStage(channelId) && !table;
  // o quadro dá lugar a um jogo ou à transmissão que eu escolhi ver grande
  const boardOpen = useBoardStage(channelId);
  const chatOpen = useStore((s) => s.voiceChatOpen);
  // Quem sai da sala é sugado pelo portal antes de o cartão sumir.
  const tiles = useExiting(occupants, (o) => o.sessionId, TILE_LEAVE_MS);
  // Eu saí desta sala agora: um portal abre e fecha na tela da sala.
  const [leftAt, setLeftAt] = useState(0);
  const wasMine = useRef(mine);
  useEffect(() => {
    if (wasMine.current && !mine) setLeftAt(Date.now());
    wasMine.current = mine;
  }, [mine]);

  if (!channel) return null;

  if (!mine) {
    return (
      <div className="stage is-preview">
        <div className="stage-main">
          <PhoneHead name={channel.name} />
          {leftAt > 0 && <StageFx key={leftAt} effect={myEffect} phase="out" color={myPortal} />}
          <div className="stage-preview">
            <p className="label">{server?.name}</p>
            <h1 className="display">{channel.name}</h1>
            <div className="preview-people">
              {occupants.length === 0 ? (
                <p className="preview-empty">Ninguém nesta dimensão ainda. Entra e espera a galera.</p>
              ) : (
                occupants.map((o) => <PreviewPerson key={o.sessionId} userId={o.userId} serverId={o.serverId} streaming={o.streaming} />)
              )}
            </div>
            <NowPlayingChip channelId={channelId} />
            <div className="preview-actions">
              <Button variant="primary" size="lg" icon={<SpeakerHigh size={20} weight="fill" />} onClick={() => voice.join(channelId)}>
                Entrar na voz
              </Button>
              {/* Dá para ler e escrever no chat da sala sem entrar na call. */}
              <Button size="lg" icon={<ChatCircleDots size={20} weight={chatOpen ? 'fill' : 'bold'} />} onClick={() => setVoiceChat(!chatOpen)}>
                {chatOpen ? 'Fechar chat' : 'Chat da sala'}
              </Button>
            </div>
          </div>
        </div>
        <VoiceChat channelId={channelId} />
      </div>
    );
  }

  const streamers = occupants.filter((o) => o.streaming);
  const focused = focus ? occupants.find((o) => o.sessionId === focus && o.streaming) : null;
  const board = boardOpen && !table && !arena && !focused;

  return (
    <div className={`stage${focused || table || arena || board ? ' is-focus' : ''}${duel ? ' has-rps' : ''}${table ? ' has-chess' : ''}`}>
      <div className="stage-main">
      <header className="stage-head">
        <BackButton />
        <SpeakerHigh size={20} weight="fill" className="stage-head-icon" />
        <h1>{channel.name}</h1>
        <NowPlayingChip channelId={channelId} />
        <span className="stage-count label">{occupants.length} na sala</span>
        <HeadNews />
      </header>

      {table || arena || board ? (
        // jogo ou quadro: ele no palco e as pessoas numa faixa embaixo
        <div className="stage-focus is-chess">
          {table ? <ChessTable key={table.id} game={table} /> : arena ? <SnakeArena /> : <BoardTable channelId={channelId} />}
          <div className="stage-strip">
            {streamers.map((s) => (
              <StreamTile key={`s-${s.sessionId}`} state={s} isMe={s.sessionId === mySession} />
            ))}
            {tiles.map(({ item: o, leaving }) => (
              <ParticipantTile key={o.sessionId} state={o} isMe={o.sessionId === mySession} leaving={leaving} />
            ))}
          </div>
        </div>
      ) : focused ? (
        <div className="stage-focus">
          <StreamTile state={focused} isMe={focused.sessionId === mySession} big />
          <div className="stage-strip">
            {streamers
              .filter((s) => s.sessionId !== focused.sessionId)
              .map((s) => (
                <StreamTile key={`s-${s.sessionId}`} state={s} isMe={s.sessionId === mySession} />
              ))}
            {tiles.map(({ item: o, leaving }) => (
              <ParticipantTile key={o.sessionId} state={o} isMe={o.sessionId === mySession} leaving={leaving} />
            ))}
          </div>
        </div>
      ) : (
        <div className="stage-grid" style={{ '--n': tiles.length + streamers.length } as CSSProperties}>
          {streamers.map((s) => (
            <StreamTile key={`s-${s.sessionId}`} state={s} isMe={s.sessionId === mySession} />
          ))}
          {tiles.map(({ item: o, leaving }) => (
            <ParticipantTile key={o.sessionId} state={o} isMe={o.sessionId === mySession} leaving={leaving} />
          ))}
        </div>
      )}

      <RpsSpectator channelId={channelId} />
      <ChessWatch channelId={channelId} />
      <RpsStage />
      <GamesPanel channelId={channelId} />
      <SoundboardPanel />
      <Dock />
      <JoinPortal key={channelId} channelId={channelId} />
      </div>
      <Radio channelId={channelId} />
      <VoiceChat channelId={channelId} />
    </div>
  );
}

/** Antes de entrar na sala não há cabeçalho; no celular, é por ele que se volta. */
function PhoneHead({ name }: { name: string }) {
  if (!useDevice((s) => s.phone)) return null;
  return (
    <header className="stage-head">
      <BackButton />
      <SpeakerHigh size={20} weight="bold" className="stage-head-icon" />
      <span className="stage-head-name">{name}</span>
    </header>
  );
}

/** Quanto dura o cartão sendo sugado pelo portal (tem que bater com o voice.css). */
const TILE_LEAVE_MS = 1500;

/** Entrou na sala agora: um portal abre e a galera "sai" dele. Voltar para a tela da sala não repete. */
function JoinPortal({ channelId }: { channelId: ID }) {
  const color = useStore((s) => s.me?.portalColor);
  const effect = useStore((s) => s.me?.voiceEffect ?? 'portal');
  // Toca quando a entrada é CONFIRMADA (junto com o cartão e o som), não no
  // clique — abrir o mic e o servidor responder leva um instante.
  const joinedAt = useStore((s) => {
    const me = s.sessionId ? s.voice[s.sessionId] : null;
    return me && me.channelId === channelId ? me.joinedAt : null;
  });
  const fresh = joinedAt !== null && Date.now() + getStore().clockOffset - joinedAt < 4000;
  return fresh ? <StageFx key={joinedAt} effect={effect} phase="in" color={color} /> : null;
}

/** A rádio e o chat da sala cobrem o palco (em vez de dividir o espaço com ele). */
const usePanelsFloat = () => useDevice((s) => s.phone || (s.touch && s.narrow));

function Radio({ channelId }: { channelId: ID }) {
  const open = useStore((s) => s.radioOpen);
  useBack(usePanelsFloat() && open, () => setRadioPanel(false));
  const { item, leaving } = usePresence(open ? true : null, 200);
  if (!item) return null;
  return <RadioPanel channelId={channelId} leaving={leaving} onClose={() => setRadioPanel(false)} />;
}

function VoiceChat({ channelId }: { channelId: ID }) {
  const open = useStore((s) => s.voiceChatOpen);
  useBack(usePanelsFloat() && open, () => setVoiceChat(false));
  const { item, leaving } = usePresence(open ? true : null, 200);
  if (!item) return null;
  return <VoiceChatPanel channelId={channelId} leaving={leaving} onClose={() => setVoiceChat(false)} />;
}

/** "♪ Faixa — Artista" no cabeçalho da sala; clicar abre a rádio. */
function NowPlayingChip({ channelId }: { channelId: ID }) {
  const cur = useStore((s) => {
    const m = s.music[channelId];
    return m && m.index >= 0 ? m.queue[m.index] : null;
  });
  const playing = useStore((s) => Boolean(s.music[channelId]?.playing));
  if (!cur) return null;
  return (
    <button className="np-chip" onClick={() => setRadioPanel(true)} title={`${cur.name} — ${cur.artists}`}>
      <Equalizer on={playing} small />
      <span>
        {cur.name} <small>· {cur.artists}</small>
      </span>
    </button>
  );
}

function PreviewPerson({ userId, serverId, streaming }: { userId: ID; serverId: ID; streaming: boolean }) {
  const user = useStore((s) => s.users[userId]);
  const name = useStore((s) => nameOf(s, userId, serverId));
  return (
    <span className="preview-person">
      <Avatar user={user} size={44} ring="var(--ink-2)" />
      <span>{name}</span>
      {streaming && <span className="live-tag">ao vivo</span>}
    </span>
  );
}

// ------------------------------------------------------------ vídeo -----
function Video({ stream, mirror, contain }: { stream: MediaStream | null; mirror?: boolean; contain?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Só as trilhas de vídeo: o áudio toca pelos <audio> do motor de voz.
    const v = stream ? new MediaStream(stream.getVideoTracks()) : null;
    el.srcObject = v;
    if (v) el.play().catch(() => {});
  }, [stream, stream?.getVideoTracks().map((t) => t.id).join()]);
  return <video ref={ref} autoPlay playsInline muted className={`tile-video${mirror ? ' is-mirror' : ''}${contain ? ' is-contain' : ''}`} />;
}

function hasLiveVideo(stream: MediaStream | null | undefined) {
  return Boolean(stream?.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted));
}

// -------------------------------------------------------- participante ---
export function ParticipantTile({ state: v, isMe, leaving = false }: { state: VoiceState; isMe: boolean; leaving?: boolean }) {
  const user = useStore((s) => s.users[v.userId]);
  const name = useStore((s) => nameOf(s, v.userId, v.serverId));
  const remote = useVoice((s) => s.remote[v.sessionId]);
  const local = useVoice((s) => (isMe ? s.localVoice : null));
  const peerState = useVoice((s) => s.peerState[v.sessionId]);
  const tries = useVoice((s) => s.peerTries[v.sessionId] ?? 0);
  const levelKey = isMe ? 'self' : `voice:${v.sessionId}`;
  const speaking = useSpeaking(levelKey) && !v.muted;
  const stream = isMe ? local : remote?.voice ?? null;
  const backCamera = useVoice((s) => isMe && s.backCamera);
  const showVideo = v.camera && (isMe ? Boolean(local?.getVideoTracks().length) : hasLiveVideo(remote?.voice));
  const connecting = !isMe && !leaving && peerState !== 'connected';
  const effect = user?.voiceEffect ?? 'portal';
  // Acabou de entrar (não estava lá quando a tela abriu): chega com o efeito dela.
  const [arriving] = useState(() => {
    const s = getStore();
    return Date.now() + s.clockOffset - v.joinedAt < 2500;
  });
  const phase = leaving ? 'out' : arriving ? 'in' : null;

  return (
    <div
      className={`tile fx-${effect}${speaking ? ' is-speaking' : ''}${connecting ? ' is-connecting' : ''}${leaving ? ' is-leaving' : arriving ? ' is-arriving' : ''}`}
      aria-hidden={leaving || undefined}
      style={{ '--accent': user?.accent, '--portal-c': user?.portalColor } as CSSProperties}
      onContextMenu={(e) => {
        e.preventDefault();
        if (!isMe) openMenu({ x: e.clientX, y: e.clientY, kind: 'user', id: v.userId, serverId: v.serverId });
      }}
    >
      <TileFx effect={effect} phase={phase} />
      <SoundFlash userId={v.userId} />
      {showVideo ? (
        <Video stream={stream} mirror={isMe && !backCamera} />
      ) : (
        <div className="tile-avatar">
          <Avatar user={user} size={84} speaking={speaking} levelKey={levelKey} ring="var(--ink-1)" />
        </div>
      )}
      <div className="tile-foot">
        {showVideo && <SpeechBubble on={speaking} levelKey={levelKey} className="is-inline" />}
        <span className="tile-name">
          {name}
          {isMe && <small> (você)</small>}
        </span>
        {v.deafened ? (
          <SpeakerSlash size={16} weight="fill" className="tile-flag" />
        ) : v.muted ? (
          <MicrophoneSlash size={16} weight="fill" className="tile-flag" />
        ) : null}
      </div>
      {connecting && (
        <span className="tile-status label" title={tries ? 'A ligação direta com essa pessoa empacou. O app está refazendo sozinho, não precisa sair.' : undefined}>
          {tries ? 'tentando de novo' : 'conectando'}
        </span>
      )}
      {isMe && showVideo && isTouch() && (
        <button className="tile-flip" aria-label={backCamera ? 'Usar a câmera da frente' : 'Usar a câmera de trás'} onClick={() => void voice.flipCamera()}>
          <CameraRotate size={22} weight="bold" />
        </button>
      )}
      <VuMeter levelKey={levelKey} segments={18} className="tile-vu" />
    </div>
  );
}

// -------------------------------------------------------- transmissão ----
export function StreamTile({ state: v, isMe, big }: { state: VoiceState; isMe: boolean; big?: boolean }) {
  const name = useStore((s) => nameOf(s, v.userId, v.serverId));
  const remote = useVoice((s) => s.remote[v.sessionId]);
  const local = useVoice((s) => (isMe ? s.localScreen : null));
  const info = useVoice((s) => (isMe ? s.stream : null));
  const volume = useVoice((s) => s.streamVolumes[v.sessionId]);
  const watchVolume = useSettings((s) => s.watchVolume);
  const focus = useVoice((s) => s.focus);
  const ref = useRef<HTMLDivElement>(null);
  const stream = isMe ? local : remote?.screen ?? null;
  const live = isMe ? Boolean(local) : hasLiveVideo(remote?.screen);
  const hasAudio = Boolean(stream?.getAudioTracks().length);
  const focused = focus === v.sessionId;

  return (
    <div ref={ref} className={`tile is-stream${big ? ' is-big' : ''}`} onDoubleClick={() => ref.current?.requestFullscreen?.()}>
      {live ? (
        <Video stream={stream} contain />
      ) : (
        <div className="tile-avatar">
          <p className="label">esperando imagem…</p>
        </div>
      )}
      <div className="stream-top">
        <span className="live-tag is-big">ao vivo</span>
        <span className="stream-who">{isMe ? `Você · ${info?.sourceName ?? ''}` : name}</span>
        {isMe && info && <span className={`stream-audio${info.audioActive ? '' : ' is-off'}`}>{info.audioActive ? AUDIO_LABEL[info.audio] : 'sem som'}</span>}
      </div>
      <div className="stream-controls">
        {!isMe && hasAudio && (
          <div className="stream-volume" onClick={(e) => e.stopPropagation()}>
            <SpeakerHigh size={16} weight="fill" />
            <Slider label="Volume da transmissão" value={volume ?? watchVolume} onChange={(val) => voice.setStreamVolume(v.sessionId, val)} />
          </div>
        )}
        <span className="grow" />
        <button className="stream-btn" onClick={() => voice.setFocus(focused ? null : v.sessionId)} aria-label={focused ? 'Sair do foco' : 'Focar'} data-tip={focused ? 'Sair do foco' : 'Focar'}>
          {focused ? <ArrowsIn size={18} weight="bold" /> : <ArrowsOut size={18} weight="bold" />}
        </button>
        {/* o iPhone não abre página em tela cheia */}
        {document.fullscreenEnabled && (
          <button className="stream-btn" onClick={() => ref.current?.requestFullscreen?.()} aria-label="Tela cheia" data-tip="Tela cheia">
            <CornersOut size={18} weight="bold" />
          </button>
        )}
      </div>
      {hasAudio && <VuMeter levelKey={isMe ? 'self:screen' : `screen:${v.sessionId}`} segments={24} className="tile-vu is-stream" />}
    </div>
  );
}

// --------------------------------------------------------------- dock ----
/** call = ligação no privado: sem chat da sala, rádio e jogos (a conversa já está embaixo). */
export function Dock({ call = false }: { call?: boolean }) {
  const { muted, deafened, camera, streaming, micError } = useVoice(
    useShallow((s) => ({ muted: s.muted, deafened: s.deafened, camera: s.camera, streaming: s.streaming, micError: s.micError })),
  );
  const radioOpen = useStore((s) => s.radioOpen);
  const chatOpen = useStore((s) => s.voiceChatOpen);
  const myChannel = useVoice((s) => s.channelId);
  const chatUnread = useStore((s) => {
    const ch = myChannel ? s.channels[myChannel] : null;
    return Boolean(ch && !s.voiceChatOpen && isUnread(s, ch));
  });
  const radioPlaying = useStore((s) => Boolean(myChannel && s.music[myChannel]?.playing));
  const games = useStore((s) => rpsSupported(s) || chessSupported(s));
  const playing = usePlaying();
  const gamesOpen = useGames((s) => s.open);
  const hasBoard = useStore(boardSupported);
  const board = useBoard((s) => s.board?.channelId === myChannel);
  const focus = useVoice((s) => s.focus);
  const boardShown = useBoard((s) => !s.hidden) && board && !focus;
  const muteKey = useComboLabel('mute');
  const deafKey = useComboLabel('deafen');
  const hasSounds = useHasSoundboard();
  const soundsOpen = useSoundboard((s) => s.open === 'dock');
  return (
    <div className="dock" role="toolbar" aria-label="Controles da voz">
      <DockBtn label={muted ? 'Ligar microfone' : 'Silenciar'} off={muted} onClick={() => voice.setMuted(!muted)} hint={micError ?? muteKey}>
        {muted ? <MicrophoneSlash size={22} weight="fill" /> : <Microphone size={22} weight="bold" />}
      </DockBtn>
      <DockBtn label={deafened ? 'Voltar a ouvir' : 'Ensurdecer'} off={deafened} onClick={() => voice.setDeafened(!deafened)} hint={deafKey}>
        {deafened ? <SpeakerSlash size={22} weight="fill" /> : <Headphones size={22} weight="bold" />}
      </DockBtn>
      <DockBtn label={camera ? 'Desligar câmera' : 'Ligar câmera'} on={camera} onClick={() => voice.toggleCamera()}>
        {camera ? <VideoCamera size={22} weight="fill" /> : <VideoCameraSlash size={22} weight="bold" />}
      </DockBtn>
      {canShareScreen() && (
        <DockBtn
          label={streaming ? 'Parar transmissão' : 'Transmitir'}
          live={streaming}
          onClick={() => (streaming ? voice.stopStream() : openModal({ kind: 'go-live' }))}
        >
          <MonitorArrowUp size={22} weight={streaming ? 'fill' : 'bold'} />
        </DockBtn>
      )}
      {canShareScreen() && streaming && (
        <DockBtn label="Trocar o que transmite" onClick={() => openModal({ kind: 'go-live', swap: true })}>
          <ArrowsLeftRight size={22} weight="bold" />
        </DockBtn>
      )}
      {!call && (
        <>
      <DockBtn label={chatOpen ? 'Esconder o chat' : chatUnread ? 'Chat da sala · mensagem nova' : 'Chat da sala'} on={chatOpen} dot={chatUnread} onClick={() => setVoiceChat(!chatOpen)}>
        <ChatCircleDots size={22} weight={chatOpen ? 'fill' : 'bold'} />
      </DockBtn>
      <DockBtn label={radioOpen ? 'Esconder a rádio' : 'Rádio da sala'} on={radioOpen} onClick={() => setRadioPanel(!radioOpen)}>
        {radioPlaying && !radioOpen ? <Equalizer on small /> : <MusicNotes size={22} weight={radioOpen ? 'fill' : 'bold'} />}
      </DockBtn>
        </>
      )}
      {games && !call && (
        <span data-games-toggle className="dock-toggle">
          <DockBtn label={gamesOpen ? 'Fechar jogos' : playing ? 'Jogos · partida rolando' : 'Jogos'} on={gamesOpen || playing} onClick={toggleGames}>
            <GameController size={22} weight={gamesOpen || playing ? 'fill' : 'bold'} />
          </DockBtn>
        </span>
      )}
      {hasSounds && !call && (
        <span data-soundboard-toggle="dock" className="dock-toggle">
          <DockBtn label={soundsOpen ? 'Fechar efeitos sonoros' : 'Efeitos sonoros'} on={soundsOpen} onClick={() => toggleSoundboard('dock')}>
            <Waveform size={22} weight={soundsOpen ? 'fill' : 'bold'} />
          </DockBtn>
        </span>
      )}
      {hasBoard && !call && (
        <DockBtn
          label={boardShown ? 'Esconder o quadro' : board ? 'Ver o quadro de ideias' : 'Abrir o quadro de ideias'}
          on={boardShown}
          dot={board && !boardShown}
          onClick={() => {
            if (boardShown) return useBoard.setState({ hidden: true });
            voice.setFocus(null);
            if (board) useBoard.setState({ hidden: false });
            else openBoard();
          }}
        >
          <PencilLine size={22} weight={boardShown ? 'fill' : 'bold'} />
        </DockBtn>
      )}
      <i className="dock-sep" />
      <button className="dock-leave" onClick={() => voice.leave()} aria-label={call ? 'Desligar' : 'Sair da voz'} data-tip={call ? 'Desligar' : 'Sair da voz'}>
        <PhoneDisconnect size={22} weight="fill" />
      </button>
    </div>
  );
}

function DockBtn({
  label,
  hint,
  off,
  on,
  live,
  dot,
  onClick,
  children,
}: {
  label: string;
  hint?: string;
  off?: boolean;
  on?: boolean;
  live?: boolean;
  /** pontinho de "tem coisa nova" no canto do botão */
  dot?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      className={`dock-btn${off ? ' is-off' : ''}${on ? ' is-on' : ''}${live ? ' is-live' : ''}`}
      onClick={onClick}
      aria-label={label}
      aria-pressed={off || on || live}
      data-tip={hint ? `${label} · ${hint}` : label}
    >
      {children}
      {dot && <i className="dock-dot" aria-hidden="true" />}
    </button>
  );
}

