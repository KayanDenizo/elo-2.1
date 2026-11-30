import {
  ArrowBendDownRight,
  ArrowClockwise,
  Headphones,
  MagnifyingGlass,
  MusicNotes,
  Pause,
  Play,
  Plus,
  Repeat,
  RepeatOnce,
  SkipBack,
  SkipForward,
  SpeakerHigh,
  SpinnerGap,
  Trash,
  Disc,
  X,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ID, MusicAction, MusicState, QueueItem, RepeatMode, Track } from '../../../shared/protocol.ts';
import { useCapabilities, useSpeaking } from '../../lib/hooks.ts';
import { becomeDj, stopDj } from '../../lib/radioDj.ts';
import { useSettings } from '../../lib/settings.ts';
import { send } from '../../lib/socket.ts';
import { connectSpotify, resync, searchTracks, trackByUri, trackUriFromText, useCanSearch, useSpotify, type SyncStatus } from '../../lib/spotify.ts';
import { musicPosition, openModal, toast, useStore } from '../../lib/store.ts';
import { useVoice } from '../../lib/voice/engine.ts';
import { Avatar, Button, IconButton, Slider, Switch } from '../ui/index.tsx';

const control = (channelId: ID, a: MusicAction) => send({ op: 'music.control', channelId, ...a });
const addTrack = (channelId: ID, track: Track, next = false) => send({ op: 'music.add', channelId, track, next });

export function fmtDuration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const openUrl = (uri: string) => `https://open.spotify.com/track/${uri.split(':').pop()}`;

export function RadioPanel({ channelId, leaving, onClose }: { channelId: ID; leaving: boolean; onClose: () => void }) {
  const m = useStore((s) => s.music[channelId] ?? null);
  const configured = useStore((s) => Boolean(s.spotifyClientId));
  // O servidor só aceita comandos de quem já está NA sala: enquanto a entrada
  // não é confirmada, os controles ficam travados (em vez de dar erro).
  const joined = useVoice((s) => s.channelId === channelId && s.status === 'connected');
  return (
    <aside className={`radio${leaving ? ' is-leaving' : ''}${joined ? '' : ' is-locked'}`} aria-label="Rádio da sala">
      <header className="radio-head">
        <MusicNotes size={18} weight="fill" className="radio-head-icon" />
        <h2 className="radio-title">Rádio da sala</h2>
        <span className="grow" />
        {m && <RepeatButton channelId={channelId} repeat={m.repeat} />}
        <IconButton label="Fechar rádio" tipSide="bottom" onClick={onClose}>
          <X size={17} weight="bold" />
        </IconButton>
      </header>
      {!configured ? (
        <SetupHint />
      ) : (
        <div className="radio-body">
          {!joined && (
            <p className="radio-lock">
              <SpinnerGap size={13} weight="bold" className="spin" /> Entrando na sala… os controles liberam assim que você conectar.
            </p>
          )}
          <NowPlaying channelId={channelId} m={m} />
          <SoundSource channelId={channelId} m={m} />
          <Search channelId={channelId} />
          <Queue channelId={channelId} m={m} />
        </div>
      )}
    </aside>
  );
}

function SetupHint() {
  return (
    <div className="radio-empty">
      <Disc size={40} weight="duotone" />
      <strong>Rádio desligada neste servidor</strong>
      <p>
        Quem cuida do servidor da Sintonia precisa criar um app no painel de desenvolvedor do Spotify e definir{' '}
        <code>SPOTIFY_CLIENT_ID</code> antes de subir o servidor. O passo a passo está no <code>DEPLOY.md</code>.
      </p>
    </div>
  );
}

// ------------------------------------------------------- tocando agora ---
function NowPlaying({ channelId, m }: { channelId: ID; m: MusicState | null }) {
  const cur = m && m.index >= 0 ? m.queue[m.index] : null;
  const adder = useStore((s) => (cur ? s.users[cur.addedBy] : null));
  if (!m || !cur) {
    return (
      <div className="np is-idle">
        <span className="np-art is-empty">
          <Disc size={30} weight="duotone" />
        </span>
        <div className="np-text">
          <strong>Nada tocando</strong>
          <small>{m?.queue.length ? 'A fila acabou. Aperte play para recomeçar.' : 'Busque uma música — a primeira começa na hora.'}</small>
        </div>
        {m?.queue.length ? (
          <button className="np-play" onClick={() => control(channelId, { action: 'play' })} aria-label="Tocar">
            <Play size={20} weight="fill" />
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <div className={`np${m.playing ? ' is-playing' : ''}`} key={cur.qid}>
      <div className="np-row">
        <a className="np-art" href={openUrl(cur.uri)} target="_blank" rel="noreferrer noopener" title="Abrir no Spotify">
          {cur.image ? <img src={cur.image} alt="" draggable={false} /> : <MusicNotes size={26} weight="fill" />}
        </a>
        <div className="np-text">
          <strong title={cur.name}>{cur.name}</strong>
          <small title={cur.artists}>{cur.artists}</small>
          {adder && (
            <span className="np-by">
              <Avatar user={adder} size={14} /> pôs na fila
            </span>
          )}
        </div>
        <Equalizer on={m.playing} />
      </div>
      <Progress channelId={channelId} m={m} />
      <div className="np-controls">
        <IconButton label="Anterior" onClick={() => control(channelId, { action: 'prev' })}>
          <SkipBack size={19} weight="fill" />
        </IconButton>
        <button
          className="np-play"
          onClick={() => control(channelId, { action: m.playing ? 'pause' : 'play' })}
          aria-label={m.playing ? 'Pausar' : 'Tocar'}
        >
          {m.playing ? <Pause size={20} weight="fill" /> : <Play size={20} weight="fill" />}
        </button>
        <IconButton label="Próxima" onClick={() => control(channelId, { action: 'next' })}>
          <SkipForward size={19} weight="fill" />
        </IconButton>
      </div>
    </div>
  );
}

export function Equalizer({ on, small }: { on: boolean; small?: boolean }) {
  return (
    <span className={`eq${on ? ' is-on' : ''}${small ? ' is-small' : ''}`} aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

/** Barra de progresso que anda sozinha (mexe no DOM, sem re-render) e deixa pular. */
function Progress({ channelId, m }: { channelId: ID; m: MusicState }) {
  const offset = useStore((s) => s.clockOffset);
  const fill = useRef<HTMLDivElement>(null);
  const now = useRef<HTMLSpanElement>(null);
  const cur = m.queue[m.index];
  useEffect(() => {
    const tick = () => {
      const pos = musicPosition(m, offset);
      if (fill.current) fill.current.style.transform = `scaleX(${cur.durationMs ? pos / cur.durationMs : 0})`;
      if (now.current) now.current.textContent = fmtDuration(pos);
    };
    tick();
    if (!m.playing) return;
    const iv = setInterval(tick, 250);
    return () => clearInterval(iv);
  }, [m, offset, cur]);
  return (
    <div className="np-progress">
      <div
        className="np-bar"
        role="slider"
        aria-label="Posição da música"
        aria-valuemin={0}
        aria-valuemax={Math.round(cur.durationMs / 1000)}
        aria-valuenow={Math.round(musicPosition(m, offset) / 1000)}
        tabIndex={0}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
          control(channelId, { action: 'seek', positionMs: Math.round(frac * cur.durationMs) });
        }}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          const pos = musicPosition(m, offset) + (e.key === 'ArrowRight' ? 10_000 : -10_000);
          control(channelId, { action: 'seek', positionMs: Math.max(0, pos) });
        }}
      >
        <div className="np-bar-fill" ref={fill} />
      </div>
      <div className="np-times mono">
        <span ref={now}>0:00</span>
        <span>{fmtDuration(cur.durationMs)}</span>
      </div>
    </div>
  );
}

function RepeatButton({ channelId, repeat }: { channelId: ID; repeat: RepeatMode }) {
  const next: Record<RepeatMode, RepeatMode> = { off: 'all', all: 'one', one: 'off' };
  const label = repeat === 'off' ? 'Repetir: desligado' : repeat === 'all' ? 'Repetir: a fila toda' : 'Repetir: só esta';
  return (
    <IconButton label={label} tipSide="bottom" active={repeat !== 'off'} className={`radio-repeat${repeat !== 'off' ? ' is-lit' : ''}`} onClick={() => control(channelId, { action: 'repeat', repeat: next[repeat] })}>
      {repeat === 'one' ? <RepeatOnce size={18} weight="bold" /> : <Repeat size={18} weight="bold" />}
    </IconButton>
  );
}

// ------------------------------------------------------ de onde vem o som ----
// Com DJ: o som vem pela chamada (do Spotify de quem é o DJ).
// Sem DJ: cada pessoa com Premium ouve no próprio Spotify, sincronizado.
const PROBLEMS: SyncStatus[] = ['no-device', 'premium', 'not-allowed', 'error'];

function SoundSource({ channelId, m }: { channelId: ID; m: MusicState | null }) {
  const me = useStore((s) => s.me?.id);
  const dj = m?.dj ?? null;
  if (dj && dj === me) return <DjSelf channelId={channelId} />;
  if (dj) return <DjOther userId={dj} />;
  return <ListenAlong channelId={channelId} />;
}

function DjOther({ userId }: { userId: ID }) {
  const user = useStore((s) => s.users[userId]);
  const volume = useSettings((s) => s.radioVolume);
  const set = useSettings((s) => s.set);
  const live = useSpeaking('radio:in');
  return (
    <div className="dj">
      <div className="dj-row">
        <span className="dj-who">
          <Avatar user={user} size={34} />
          <span className="dj-badge" aria-hidden="true">
            <Headphones size={11} weight="fill" />
          </span>
        </span>
        <div className="dj-text">
          <strong>{user?.displayName ?? 'Alguém'} é o DJ</strong>
          <small>O som vem pela chamada. Não precisa de Spotify.</small>
        </div>
        <Equalizer on={live} small />
      </div>
      <div className="dj-volume">
        <SpeakerHigh size={16} weight="bold" aria-hidden="true" />
        <Slider label="Volume da rádio" value={volume} onChange={(v) => set({ radioVolume: v })} />
      </div>
    </div>
  );
}

function DjSelf({ channelId }: { channelId: ID }) {
  const sending = useVoice((s) => s.radioSending);
  const { sync, message } = useSpotify(useShallow((s) => ({ sync: s.sync, message: s.syncMessage })));
  const live = useSpeaking('self:radio');
  const problem = PROBLEMS.includes(sync);
  const status = !sending
    ? 'Ligando a captura do Spotify…'
    : problem
      ? message
      : sync === 'playing'
        ? 'Tocando no seu Spotify e indo para a sala.'
        : sync === 'paused'
          ? 'Pausado para todo mundo.'
          : sync === 'syncing'
            ? 'Sincronizando…'
            : 'Pronto. Ponha uma música na fila.';
  return (
    <div className={`dj is-self${problem ? ' has-problem' : ''}`}>
      <div className="dj-row">
        <span className="dj-icon">
          <Headphones size={20} weight="fill" />
        </span>
        <div className="dj-text">
          <strong>Você é o DJ</strong>
          <small>Seu Spotify toca a fila e só o som dele vai pela chamada.</small>
        </div>
        <Equalizer on={live} small />
      </div>
      <p className={`listen-status is-${sending ? sync : 'syncing'}`}>
        {(!sending || sync === 'syncing') && <SpinnerGap size={13} weight="bold" className="spin" />}
        <span className="grow">{status}</span>
        {problem && (
          <button className="link-btn" onClick={() => resync(true)}>
            <ArrowClockwise size={12} weight="bold" /> tentar de novo
          </button>
        )}
      </p>
      <p className="dj-tip">Use fone: no alto-falante, o seu microfone também pega a música.</p>
      <Button size="sm" variant="quiet" className="dj-stop" onClick={() => stopDj(channelId)}>
        Parar de ser o DJ
      </Button>
    </div>
  );
}

function ListenAlong({ channelId }: { channelId: ID }) {
  const { connected, sync, message, connecting, profile } = useSpotify(
    useShallow((s) => ({ connected: Boolean(s.tokens), sync: s.sync, message: s.syncMessage, connecting: s.connecting, profile: s.profile })),
  );
  const listen = useSettings((s) => s.spotifyListen);
  const setListen = useSettings((s) => s.set);
  const searchViaServer = useStore((s) => s.spotifySearch);

  if (!connected) {
    return (
      <div className="listen is-off">
        <p>
          {searchViaServer ? (
            <>
              Qualquer um põe música na fila. Para <b>tocar</b>, alguém com Spotify Premium conecta e vira o <b>DJ</b>: o som vai
              pela chamada para todo mundo.
            </>
          ) : (
            <>
              A fila é da sala; o som sai do <b>seu</b> Spotify, sincronizado com a galera. Conecte para buscar músicas e ouvir
              junto.
            </>
          )}
        </p>
        {window.eloDesktop ? (
          <Button variant="primary" size="sm" loading={connecting} icon={<MusicNotes size={16} weight="fill" />} onClick={connectSpotify}>
            Conectar Spotify
          </Button>
        ) : (
          <p className="listen-note">Conectar o Spotify funciona no app desktop.</p>
        )}
      </div>
    );
  }

  const status =
    !listen
      ? 'Desligado: você vê a fila, mas não toca no seu Spotify.'
      : sync === 'playing'
        ? 'Tocando no seu Spotify, junto com a sala.'
        : sync === 'paused'
          ? 'Pausado junto com a sala.'
          : sync === 'syncing'
            ? 'Sincronizando…'
            : message;
  const problem = listen && PROBLEMS.includes(sync);

  return (
    <div className={`listen${problem ? ' has-problem' : ''}`}>
      <Switch
        label="Ouvir no meu Spotify"
        description={profile ? <>Conectado como <b>{profile.name}</b></> : undefined}
        checked={listen}
        onChange={(v) => setListen({ spotifyListen: v })}
      />
      {status && (
        <p className={`listen-status is-${listen ? sync : 'off'}`}>
          {sync === 'syncing' && listen && <SpinnerGap size={13} weight="bold" className="spin" />}
          <span className="grow">{status}</span>
          {problem && (
            <button className="link-btn" onClick={() => resync(true)}>
              <ArrowClockwise size={12} weight="bold" /> tentar de novo
            </button>
          )}
        </p>
      )}
      <DjOffer channelId={channelId} premium={profile?.premium ?? null} />
    </div>
  );
}

/** "Ser o DJ": aparece para quem conectou o Spotify, quando a sala ainda não tem DJ. */
function DjOffer({ channelId, premium }: { channelId: ID; premium: boolean | null }) {
  const caps = useCapabilities();
  const [busy, setBusy] = useState(false);
  const blocked = !caps.desktop
    ? 'Só no app desktop da Sintonia.'
    : !caps.appAudio
      ? 'Precisa do app no Windows 10 (versão 2004) ou mais novo.'
      : premium === false
        ? 'Precisa do Spotify Premium.'
        : null;
  return (
    <div className="dj-offer">
      <div className="dj-offer-text">
        <strong>
          <Headphones size={14} weight="fill" /> Ser o DJ
        </strong>
        <small>{blocked ?? 'Toca no Spotify deste PC e manda o som pela chamada. Quem não tem Premium ouve também.'}</small>
      </div>
      <Button
        size="sm"
        variant="primary"
        disabled={Boolean(blocked) || busy}
        loading={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await becomeDj(channelId);
          } finally {
            setBusy(false);
          }
        }}
      >
        Ser o DJ
      </Button>
    </div>
  );
}

// -------------------------------------------------------------- busca ----
function Search({ channelId }: { channelId: ID }) {
  const canSearch = useCanSearch();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Track[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<string | null>(null);

  useEffect(() => {
    const query = q.trim();
    if (!query) {
      setResults(null);
      return;
    }
    let alive = true;
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const uri = trackUriFromText(query);
        const list = uri ? [await trackByUri(uri)].filter(Boolean) as Track[] : await searchTracks(query);
        if (alive) setResults(list);
      } catch (err: any) {
        if (alive) {
          setResults([]);
          toast(err.message, 'error');
        }
      }
      if (alive) setBusy(false);
    }, 320);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q]);

  if (!canSearch) return null;

  const add = (t: Track, next = false) => {
    addTrack(channelId, t, next);
    setAdded(t.uri);
    setTimeout(() => setAdded((a) => (a === t.uri ? null : a)), 1200);
  };

  return (
    <div className="radio-search">
      <label className="search-box">
        <MagnifyingGlass size={16} weight="bold" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && q) {
              e.stopPropagation();
              setQ('');
            }
            if (e.key === 'Enter' && results?.[0]) add(results[0]);
          }}
          placeholder="Buscar música ou colar link do Spotify"
          spellCheck={false}
          aria-label="Buscar música no Spotify"
        />
        {busy ? (
          <SpinnerGap size={15} weight="bold" className="spin" />
        ) : q ? (
          <button className="search-clear" onClick={() => setQ('')} aria-label="Limpar busca">
            <X size={12} weight="bold" />
          </button>
        ) : null}
      </label>
      {results && (
        <ul className="results">
          {results.length === 0 && !busy && <li className="results-empty">Nada encontrado.</li>}
          {results.map((t, i) => (
            <li key={t.uri} className={`track${added === t.uri ? ' is-added' : ''}`} style={{ '--i': i } as CSSProperties}>
              <TrackArt image={t.image} />
              <span className="track-text">
                <strong title={t.name}>{t.name}</strong>
                <small title={t.artists}>{t.artists}</small>
              </span>
              <span className="track-time mono">{fmtDuration(t.durationMs)}</span>
              <span className="track-actions">
                <IconButton label="Tocar a seguir" onClick={() => add(t, true)}>
                  <ArrowBendDownRight size={16} weight="bold" />
                </IconButton>
                <IconButton label="Pôr na fila" className="is-add" onClick={() => add(t)}>
                  <Plus size={16} weight="bold" />
                </IconButton>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TrackArt({ image }: { image: string | null }) {
  return <span className="track-art">{image ? <img src={image} alt="" draggable={false} loading="lazy" /> : <MusicNotes size={16} weight="fill" />}</span>;
}

// --------------------------------------------------------------- fila ----
function Queue({ channelId, m }: { channelId: ID; m: MusicState | null }) {
  if (!m || m.queue.length === 0) return null;
  const upNext = m.queue.length - Math.max(0, m.index + 1);
  return (
    <section className="queue">
      <header className="queue-head">
        <span className="label">fila · {upNext > 0 ? `${upNext} a seguir` : 'acabando'}</span>
        <span className="grow" />
        <button
          className="link-btn"
          onClick={() =>
            openModal({
              kind: 'confirm',
              title: 'Limpar a fila?',
              body: 'Todas as músicas saem da fila e a rádio para — para todo mundo na sala.',
              confirm: 'Limpar fila',
              danger: true,
              onConfirm: () => control(channelId, { action: 'clear' }),
            })
          }
        >
          limpar
        </button>
      </header>
      <ol className="queue-list">
        {m.queue.map((q, i) => (
          <QueueRow key={q.qid} item={q} i={i} m={m} channelId={channelId} />
        ))}
      </ol>
    </section>
  );
}

function QueueRow({ item, i, m, channelId }: { item: QueueItem; i: number; m: MusicState; channelId: ID }) {
  const adder = useStore((s) => s.users[item.addedBy]);
  const current = i === m.index;
  const played = m.index >= 0 && i < m.index;
  return (
    <li className={`track is-queued${current ? ' is-current' : ''}${played ? ' is-played' : ''}`}>
      <button className="track-main" onClick={() => !current && control(channelId, { action: 'jump', qid: item.qid })} title={current ? undefined : 'Tocar agora'}>
        <span className="track-num mono">{current ? <Equalizer on={m.playing} small /> : i + 1}</span>
        <TrackArt image={item.image} />
        <span className="track-text">
          <strong title={item.name}>{item.name}</strong>
          <small title={item.artists}>
            {adder && <Avatar user={adder} size={13} />}
            {item.artists}
          </small>
        </span>
        <span className="track-time mono">{fmtDuration(item.durationMs)}</span>
      </button>
      <span className="track-actions">
        {!current && i !== m.index + 1 && (
          <IconButton label="Tocar a seguir" onClick={() => control(channelId, { action: 'move', qid: item.qid, to: m.index < 0 ? 0 : i < m.index ? m.index : m.index + 1 })}>
            <ArrowBendDownRight size={15} weight="bold" />
          </IconButton>
        )}
        <IconButton label="Tirar da fila" danger onClick={() => control(channelId, { action: 'remove', qid: item.qid })}>
          <Trash size={15} weight="bold" />
        </IconButton>
      </span>
    </li>
  );
}
