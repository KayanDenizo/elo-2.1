// Recado de voz na tela: o botão do microfone no campo, a faixa de gravação
// (luz vermelha de "no ar", tempo em mono e o nível ao vivo) e o tocador na
// mensagem, com a forma da onda que a gente clica para pular.
import { Microphone, PaperPlaneRight, Pause, Play, Trash } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { LIMITS, type Attachment, type ID } from '../../../shared/protocol.ts';
import { settings } from '../../lib/settings.ts';
import { toast } from '../../lib/store.ts';
import { cancelVoiceNote, finishVoiceNote, LIVE_BARS, startVoiceNote, useRecorder } from '../../lib/voiceNote.ts';
import { mediaUrl } from './Attachments.tsx';

const clock = (secs: number) => {
  const s = Math.max(0, Math.floor(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function VoiceNoteButton({ channelId }: { channelId: ID }) {
  const busy = useRecorder((s) => s.phase !== 'idle');
  return (
    <button
      type="button"
      className="icon-btn composer-mic"
      aria-label="Gravar recado de voz"
      data-tip="Recado de voz"
      disabled={busy}
      onClick={() => void startVoiceNote(channelId)}
    >
      <Microphone size={20} weight="bold" />
    </button>
  );
}

/** A faixa que toma o lugar do campo enquanto grava. */
export function VoiceRecorderBar({ channelId }: { channelId: ID }) {
  const { phase, startedAt, levels } = useRecorder();
  const mine = useRecorder((s) => s.channelId === channelId);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (phase !== 'recording') return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [phase]);
  // Esc cancela; Enter manda
  useEffect(() => {
    if (!mine || phase !== 'recording') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') (e.stopPropagation(), cancelVoiceNote());
      else if (e.key === 'Enter') (e.preventDefault(), void finishVoiceNote());
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mine, phase]);
  if (!mine || phase === 'idle') return null;
  const secs = phase === 'recording' ? (now - startedAt) / 1000 : 0;
  const bars = [...Array(Math.max(0, LIVE_BARS - levels.length)).fill(0), ...levels];
  const near = LIMITS.voiceSeconds - secs < 15;
  return (
    <div className={`composer-box vn-rec is-${phase}`} role="group" aria-label="Gravando recado de voz">
      <button type="button" className="icon-btn vn-rec-x" aria-label="Cancelar o recado" data-tip="Cancelar (Esc)" onClick={cancelVoiceNote} disabled={phase === 'sending'}>
        <Trash size={18} weight="bold" />
      </button>
      <span className="vn-rec-lamp" aria-hidden="true" />
      <span className="vn-rec-label">{phase === 'asking' ? 'Abrindo o microfone…' : phase === 'sending' ? 'Enviando…' : 'Gravando'}</span>
      <span className="vn-rec-bars" aria-hidden="true">
        {bars.map((v, i) => (
          <i key={i} style={{ '--h': Math.max(0.08, v) } as CSSProperties} />
        ))}
      </span>
      <span className={`vn-rec-time mono${near ? ' is-near' : ''}`} aria-live="off">
        {clock(secs)}
        <small> / {clock(LIMITS.voiceSeconds)}</small>
      </span>
      <button type="button" className="composer-send vn-rec-send" aria-label="Enviar o recado" data-tip="Enviar (Enter)" onClick={() => void finishVoiceNote()} disabled={phase !== 'recording'}>
        <PaperPlaneRight size={17} weight="fill" />
      </button>
    </div>
  );
}

// -------------------------------------------------------------- tocador ----
/** Um recado tocando por vez no app todo. */
let current: { audio: HTMLAudioElement; stop: () => void } | null = null;
const RATES = [1, 1.5, 2];

function decodePeaks(b64: string | undefined): number[] {
  try {
    if (b64) {
      const raw = atob(b64);
      if (raw.length) return Array.from(raw, (c) => c.charCodeAt(0) / 255);
    }
  } catch {}
  return Array.from({ length: LIMITS.voicePeaks }, (_, i) => 0.25 + 0.2 * Math.abs(Math.sin(i * 0.7)));
}

export function VoiceNotePlayer({ a }: { a: Attachment }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [rate, setRate] = useState(1);
  const [broken, setBroken] = useState(false);
  const peaks = useMemo(() => decodePeaks(a.peaks), [a.peaks]);
  const total = a.seconds ?? 0;

  // tocando: o progresso anda junto com a tela
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const step = () => {
      if (audio.current) setAt(audio.current.currentTime);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  useEffect(() => () => audio.current?.pause(), []);

  const el = () => {
    if (audio.current) return audio.current;
    const x = new Audio(mediaUrl(a));
    x.preload = 'auto';
    const sink = settings().outputDeviceId;
    const anyX = x as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (sink && sink !== 'default' && anyX.setSinkId) anyX.setSinkId(sink).catch(() => {});
    x.onended = () => {
      setPlaying(false);
      setAt(0);
      if (current?.audio === x) current = null;
    };
    x.onerror = () => {
      setPlaying(false);
      setBroken(true);
      toast('Não deu para tocar esse recado neste aparelho.', 'error');
    };
    audio.current = x;
    return x;
  };
  const toggle = () => {
    const x = el();
    if (playing) {
      x.pause();
      setPlaying(false);
      return;
    }
    if (current && current.audio !== x) current.stop();
    current = { audio: x, stop: () => (x.pause(), setPlaying(false)) };
    x.playbackRate = rate;
    void x.play().then(
      () => setPlaying(true),
      () => setPlaying(false),
    );
  };
  const seek = (fraction: number) => {
    const x = el();
    const len = Number.isFinite(x.duration) && x.duration > 0 ? x.duration : total;
    x.currentTime = Math.max(0, Math.min(len - 0.05, fraction * len));
    setAt(x.currentTime);
  };
  const nextRate = () => {
    const r = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    setRate(r);
    if (audio.current) audio.current.playbackRate = r;
  };
  const progress = total ? Math.min(1, at / total) : 0;

  return (
    <div className={`vn${playing ? ' is-playing' : ''}${broken ? ' is-broken' : ''}`}>
      <button type="button" className="vn-play" onClick={toggle} aria-label={playing ? 'Pausar o recado' : 'Ouvir o recado'}>
        {playing ? <Pause size={16} weight="fill" /> : <Play size={16} weight="fill" />}
      </button>
      <span
        className="vn-wave"
        role="slider"
        tabIndex={0}
        aria-label="Posição no recado"
        aria-valuemin={0}
        aria-valuemax={Math.round(total)}
        aria-valuenow={Math.round(at)}
        aria-valuetext={`${clock(at)} de ${clock(total)}`}
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          seek((e.clientX - r.left) / r.width);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            seek((at + (e.key === 'ArrowRight' ? 5 : -5)) / (total || 1));
          }
        }}
      >
        {peaks.map((v, i) => (
          <i key={i} className={(i + 0.5) / peaks.length <= progress ? 'is-past' : ''} style={{ '--h': Math.max(0.12, v) } as CSSProperties} />
        ))}
      </span>
      <span className="vn-time mono">{playing || at > 0 ? clock(at) : clock(total)}</span>
      <button type="button" className="vn-rate mono" onClick={nextRate} aria-label={`Velocidade ${rate}x`} data-tip="Velocidade">
        {String(rate).replace('.', ',')}×
      </button>
    </div>
  );
}
