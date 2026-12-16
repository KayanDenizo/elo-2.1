// Configurações do servidor → Sons. Duas partes:
//   · Efeitos sonoros: a biblioteca que a sala toca (o botão na barra da sala).
//   · Sons da sala: entrar, sair, mutar, desmutar e a entrada/saída de cada
//     efeito (Sandevistan, Roadrunner, Vergil), trocados por arquivos daqui.
// Tudo vira um WAV mono de até LIMITS.soundSeconds, recortado neste aparelho,
// e vale para todo mundo do servidor. Sem som escolhido, toca o da Sintonia.
import { Check, PencilSimple, Play, Plus, Stop, Trash, X } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { LIMITS, type BoardSound, type ID, type Server, type ServerSoundSlot, type VoiceEffect } from '../../../shared/protocol.ts';
import { api, apiUpload } from '../../lib/api.ts';
import { clipWav, decodeFile } from '../../lib/mateMusic.ts';
import { soundUrl } from '../../lib/serverSounds.ts';
import { play, playBuffer, playSoundFile, stopSoundFiles, type Sound } from '../../lib/sounds.ts';
import { setState, toast, useStore } from '../../lib/store.ts';
import { Button, IconButton } from '../ui/index.tsx';
import { EFFECT_INFO } from '../fx/VoiceFx.tsx';

const MAX = LIMITS.soundSeconds;
/** Arquivo de música inteiro dá para abrir; só o trecho vai para o servidor. */
const FILE_MAX = 40 * 1024 * 1024;
const NO_SOUNDS: BoardSound[] = [];
const QUICK_EMOJI = ['🔊', '😂', '👏', '🥁', '📯', '💥', '🎺', '🐐', '💀', '🔥', '🚨', '🤫'];

const applied = (server: Server) =>
  setState((s) => ({ servers: { ...s.servers, [server.id]: { ...s.servers[server.id]!, sounds: server.sounds, soundboard: server.soundboard } } }));
const secs = (v: number) => `${v.toFixed(1).replace('.', ',')} s`;

export function ServerSoundsEditor({ serverId }: { serverId: ID }) {
  useEffect(() => () => stopSoundFiles(), []);
  return (
    <div className="form-stack snd-editor">
      <p className="field-hint">
        Os sons daqui valem para todo mundo deste servidor. Cada som tem até {MAX} segundos: escolha um arquivo (MP3, M4A, OGG, WAV…), marque o trecho e salve.
      </p>
      <BoardLibrary serverId={serverId} />
      <section className="snd-part">
        <h3 className="snd-legend">
          <span>Sons da sala</span>
          <i />
        </h3>
        <div className="snd-rows">
          {ROOM_SLOTS.map((r) => (
            <SlotRow key={r.slot} serverId={serverId} {...r} />
          ))}
        </div>
      </section>
      <section className="snd-part">
        <h3 className="snd-legend">
          <span>Entrada com efeito</span>
          <i />
        </h3>
        <p className="field-hint">Quem escolheu um efeito de entrada no perfil entra e sai com o som dele. Troque aqui pelo som que combinar com o seu servidor.</p>
        <div className="snd-rows">
          {EFFECT_SLOTS.map((r) => (
            <SlotRow key={r.slot} serverId={serverId} {...r} />
          ))}
        </div>
      </section>
    </div>
  );
}

const ROOM_SLOTS: { slot: ServerSoundSlot; label: string; hint: string; builtin: Sound; effect?: VoiceEffect }[] = [
  { slot: 'join', label: 'Alguém entrou', hint: 'Toca quando alguém entra na sala.', builtin: 'join' },
  { slot: 'leave', label: 'Alguém saiu', hint: 'Toca quando alguém sai da sala.', builtin: 'leave' },
  { slot: 'mute', label: 'Mutar', hint: 'Para quem desliga o microfone, numa sala deste servidor.', builtin: 'mute' },
  { slot: 'unmute', label: 'Desmutar', hint: 'Para quem liga o microfone de volta.', builtin: 'unmute' },
];
// os mesmos nomes do perfil (na Store, sem nome que é marca de outra empresa)
const EFFECT_NAMES = (['sandevistan', 'roadrunner', 'vergil'] as const).map((fx) => [fx, EFFECT_INFO[fx].name] as const);
const EFFECT_SLOTS = EFFECT_NAMES.flatMap(([fx, name]) => [
  { slot: `${fx}Join` as ServerSoundSlot, label: `${name} · entrada`, hint: '', builtin: 'join' as Sound, effect: fx },
  { slot: `${fx}Leave` as ServerSoundSlot, label: `${name} · saída`, hint: '', builtin: 'leave' as Sound, effect: fx },
]);

// ------------------------------------------------ escolher e recortar ---
/** Abre um arquivo de áudio e guarda de onde o trecho começa. */
function useClip() {
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ name: string; buf: AudioBuffer } | null>(null);
  const [start, setStart] = useState(0);
  const [opening, setOpening] = useState(false);
  const choose = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > FILE_MAX) return toast('Esse arquivo é grande demais. Escolha um de até 40 MB.', 'error');
    setOpening(true);
    const buf = await decodeFile(file);
    setOpening(false);
    if (!buf) return toast('Não consegui abrir esse arquivo. Tente um MP3, M4A, OGG ou WAV.', 'error');
    if (buf.duration < 0.05) return toast('Esse som é curto demais.', 'error');
    setPicked({ name: file.name.replace(/\.[a-z0-9]{2,5}$/i, ''), buf });
    setStart(0);
  };
  const length = picked ? Math.min(MAX, picked.buf.duration - start) : 0;
  return {
    picked,
    start,
    setStart,
    length,
    opening,
    cancel: () => (stopSoundFiles(), setPicked(null)),
    open: () => input.current?.click(),
    listen: () => picked && playBuffer(picked.buf, start, length),
    wav: () => clipWav(picked!.buf, start, length, true),
    input: <input ref={input} type="file" accept="audio/*" hidden onChange={(e) => (choose(e.target.files?.[0]), (e.target.value = ''))} />,
  };
}

const BARS = 96;
/** A forma do som, com o trecho que vai ser usado aceso. Arrastar escolhe o começo. */
function Wave({ buf, start, length, onStart }: { buf: AudioBuffer; start: number; length: number; onStart: (v: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; start: number } | null>(null);
  const peaks = useMemo(() => {
    const data = buf.getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / BARS));
    const out: number[] = [];
    for (let b = 0; b < BARS; b++) {
      let peak = 0;
      for (let i = b * step; i < Math.min(data.length, (b + 1) * step); i += 16) peak = Math.max(peak, Math.abs(data[i]!));
      out.push(peak);
    }
    const top = Math.max(0.05, ...out);
    return out.map((p) => p / top);
  }, [buf]);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = c.clientHeight;
    c.width = w * dpr;
    c.height = h * dpr;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    const css = getComputedStyle(c);
    const on = css.getPropertyValue('--brand').trim() || '#8be04e';
    const off = css.getPropertyValue('--ink-5').trim() || '#444';
    const bw = w / BARS;
    peaks.forEach((p, i) => {
      const t = (i / BARS) * buf.duration;
      g.fillStyle = t >= start && t < start + length ? on : off;
      const bh = Math.max(2, p * (h - 4));
      g.fillRect(i * bw + 0.5, (h - bh) / 2, Math.max(1, bw - 1.5), bh);
    });
  }, [buf, peaks, start, length]);
  const span = Math.max(0, buf.duration - MAX);
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || !span) return;
    const dt = ((e.clientX - d.x) / e.currentTarget.clientWidth) * buf.duration;
    onStart(Math.round(Math.min(span, Math.max(0, d.start + dt)) * 10) / 10);
  };
  return (
    <canvas
      ref={canvas}
      className={`snd-wave${span ? ' is-movable' : ''}`}
      role="img"
      aria-label={`Trecho de ${secs(start)} a ${secs(start + length)}`}
      onPointerDown={(e) => {
        if (!span) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, start };
      }}
      onPointerMove={move}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    />
  );
}

/** Recorte + ouvir + salvar, igual para os sons da sala e os efeitos. */
function Trim({ clip, busy, onSave, children }: { clip: ReturnType<typeof useClip>; busy: boolean; onSave: () => void; children?: React.ReactNode }) {
  const { picked, start, setStart, length } = clip;
  if (!picked) return null;
  const long = picked.buf.duration > MAX + 0.05;
  return (
    <div className="snd-trim">
      <Wave buf={picked.buf} start={start} length={length} onStart={setStart} />
      <p className="snd-trim-note">
        {long ? (
          <>
            Arraste a forma do som para escolher o trecho: {secs(start)} a {secs(start + length)} de {secs(picked.buf.duration)}.
          </>
        ) : (
          <>Som de {secs(picked.buf.duration)}.</>
        )}
      </p>
      {children}
      <div className="row-gap">
        <Button variant="ghost" size="sm" icon={<Play size={14} weight="fill" />} onClick={clip.listen}>
          Ouvir o trecho
        </Button>
        <Button variant="primary" size="sm" loading={busy} onClick={onSave}>
          Salvar
        </Button>
        <Button variant="quiet" size="sm" onClick={clip.cancel} disabled={busy}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------- sons da sala ---
function SlotRow({ serverId, slot, label, hint, builtin, effect }: { serverId: ID; slot: ServerSoundSlot; label: string; hint: string; builtin: Sound; effect?: VoiceEffect }) {
  const current = useStore((s) => s.servers[serverId]?.sounds?.[slot] ?? null);
  const clip = useClip();
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!clip.picked) return;
    setBusy(true);
    try {
      const q = new URLSearchParams({ name: clip.picked.name.slice(0, LIMITS.soundNameMax) });
      applied(await apiUpload<Server>(`/servers/${serverId}/sounds/${slot}?${q}`, clip.wav()));
      clip.cancel();
      toast(`${label}: som novo salvo para o servidor todo.`, 'ok');
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setBusy(false);
  };
  const reset = async () => {
    setBusy(true);
    try {
      applied(await api<Server>('DELETE', `/servers/${serverId}/sounds/${slot}`));
      toast(`${label}: voltou para o da Sintonia.`, 'ok');
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setBusy(false);
  };
  const listen = () => {
    if (clip.picked) return clip.listen();
    if (current) return void playSoundFile(soundUrl(current.url), 0.9, 8000);
    play(builtin, effect);
  };

  return (
    <div className={`snd-row${clip.picked ? ' is-open' : ''}`}>
      <div className="snd-row-head">
        <IconButton label={`Ouvir: ${label}`} onClick={listen} className="snd-play">
          <Play size={14} weight="fill" />
        </IconButton>
        <div className="snd-row-text">
          <strong>{label}</strong>
          <small>{clip.picked ? `Novo: ${clip.picked.name}` : current ? current.name : hint ? `Da Sintonia · ${hint}` : 'Da Sintonia'}</small>
        </div>
        {!clip.picked && (
          <div className="snd-row-actions">
            {current && (
              <Button variant="quiet" size="sm" loading={busy} onClick={reset}>
                Voltar ao padrão
              </Button>
            )}
            <Button variant="ghost" size="sm" loading={clip.opening} onClick={clip.open}>
              {current ? 'Trocar' : 'Escolher som'}
            </Button>
          </div>
        )}
      </div>
      <Trim clip={clip} busy={busy} onSave={save} />
      {clip.input}
    </div>
  );
}

// --------------------------------------------------- efeitos sonoros ---
function BoardLibrary({ serverId }: { serverId: ID }) {
  const sounds = useStore((s) => s.servers[serverId]?.soundboard ?? NO_SOUNDS);
  const clip = useClip();
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('🔊');
  const [busy, setBusy] = useState(false);
  const full = sounds.length >= LIMITS.soundboardMax;

  useEffect(() => {
    if (clip.picked) setName(clip.picked.name.slice(0, LIMITS.soundNameMax));
  }, [clip.picked]);

  const add = async () => {
    if (!clip.picked) return;
    if (!name.trim()) return toast('Dê um nome ao som.', 'error');
    setBusy(true);
    try {
      const q = new URLSearchParams({ name: name.trim(), emoji });
      applied(await apiUpload<Server>(`/servers/${serverId}/soundboard?${q}`, clip.wav()));
      clip.cancel();
      setEmoji('🔊');
      toast(`"${name.trim()}" entrou nos efeitos sonoros.`, 'ok');
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setBusy(false);
  };

  return (
    <section className="snd-part">
      <h3 className="snd-legend">
        <span>Efeitos sonoros</span>
        <i />
        <b>
          {sounds.length}/{LIMITS.soundboardMax}
        </b>
      </h3>
      <p className="field-hint">Quem está numa sala toca pelo botão de efeitos na barra de baixo, e todo mundo da sala ouve. Cada pessoa também pode escolher um deles como o som de quando ela entra.</p>
      {sounds.length > 0 && (
        <ul className="snd-lib">
          {sounds.map((s) => (
            <LibraryItem key={s.id} serverId={serverId} sound={s} />
          ))}
        </ul>
      )}
      {clip.picked ? (
        <div className="snd-row is-open">
          <Trim clip={clip} busy={busy} onSave={add}>
            <div className="snd-name">
              <label className="snd-emoji">
                <span className="sr-only">Emoji</span>
                <input className="input" value={emoji} maxLength={8} onChange={(e) => setEmoji(e.target.value)} aria-label="Emoji do som" />
              </label>
              <input
                className="input"
                value={name}
                maxLength={LIMITS.soundNameMax}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nome do som"
                aria-label="Nome do som"
              />
            </div>
            <div className="snd-quick" role="group" aria-label="Emojis rápidos">
              {QUICK_EMOJI.map((e) => (
                <button key={e} type="button" className={emoji === e ? 'is-on' : ''} onClick={() => setEmoji(e)} aria-label={`Usar ${e}`}>
                  {e}
                </button>
              ))}
            </div>
          </Trim>
        </div>
      ) : (
        <div>
          <Button variant="ghost" icon={<Plus size={16} weight="bold" />} loading={clip.opening} onClick={clip.open} disabled={full}>
            {full ? 'Biblioteca cheia' : 'Adicionar efeito'}
          </Button>
        </div>
      )}
      {clip.input}
    </section>
  );
}

function LibraryItem({ serverId, sound }: { serverId: ID; sound: BoardSound }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(sound.name);
  const [emoji, setEmoji] = useState(sound.emoji);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(false), 3000);
    return () => clearTimeout(t);
  }, [sure]);

  const listen = async () => {
    if (playing) return (stopSoundFiles(), setPlaying(false));
    setPlaying(true);
    await playSoundFile(soundUrl(sound.url), 0.9, 8000);
    setTimeout(() => setPlaying(false), sound.seconds * 1000);
  };
  const rename = async () => {
    setBusy(true);
    try {
      applied(await api<Server>('PATCH', `/servers/${serverId}/soundboard/${sound.id}`, { name: name.trim() || sound.name, emoji }));
      setEditing(false);
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setBusy(false);
  };
  const remove = async () => {
    if (!sure) return setSure(true);
    setBusy(true);
    try {
      applied(await api<Server>('DELETE', `/servers/${serverId}/soundboard/${sound.id}`));
    } catch (err: any) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <li className="snd-lib-item is-editing">
        <input className="input snd-lib-emoji" value={emoji} maxLength={8} onChange={(e) => setEmoji(e.target.value)} aria-label="Emoji do som" />
        <input
          className="input"
          value={name}
          maxLength={LIMITS.soundNameMax}
          autoFocus
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') rename();
            if (e.key === 'Escape') (e.stopPropagation(), setEditing(false));
          }}
          aria-label="Nome do som"
        />
        <IconButton label="Salvar" onClick={rename} disabled={busy}>
          <Check size={15} weight="bold" />
        </IconButton>
        <IconButton label="Cancelar" onClick={() => setEditing(false)}>
          <X size={15} weight="bold" />
        </IconButton>
      </li>
    );
  }
  return (
    <li className="snd-lib-item">
      <button type="button" className={`snd-lib-play${playing ? ' is-playing' : ''}`} onClick={listen} aria-label={`Ouvir ${sound.name}`}>
        <span aria-hidden="true">{sound.emoji || '🔊'}</span>
        {playing ? <Stop size={11} weight="fill" /> : <Play size={11} weight="fill" />}
      </button>
      <span className="snd-lib-text">
        <strong>{sound.name}</strong>
        <small>{secs(sound.seconds)}</small>
      </span>
      <IconButton label="Renomear" onClick={() => setEditing(true)}>
        <PencilSimple size={15} weight="bold" />
      </IconButton>
      <IconButton label={sure ? 'Clique de novo para tirar' : 'Tirar'} danger={sure} onClick={remove} disabled={busy}>
        <Trash size={15} weight={sure ? 'fill' : 'bold'} />
      </IconButton>
    </li>
  );
}
