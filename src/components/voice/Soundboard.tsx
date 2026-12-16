// Efeitos sonoros na sala: o painel que abre pelo botão da barra de baixo da
// sala ou pelo do painel "Voz conectada" (ao lado de Transmitir), de qualquer tela.
// Clicar num som toca para todo mundo da sala (o servidor repassa). Embaixo,
// o volume que EU ouço e o efeito que toca quando EU entro neste servidor.
import { Gear, SpeakerHigh, SpeakerSlash, X } from '@phosphor-icons/react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import type { BoardSound, ID } from '../../../shared/protocol.ts';
import { api } from '../../lib/api.ts';
import { canI } from '../../lib/perms.ts';
import { playBoardSound, useSoundFlash } from '../../lib/serverSounds.ts';
import { useSettings } from '../../lib/settings.ts';
import { openModal, toast, useStore } from '../../lib/store.ts';
import { useVoice } from '../../lib/voice/engine.ts';
import { Slider } from '../ui/index.tsx';

/** De onde o painel abriu: da barra da sala (dock) ou do painel de voz da lateral (side). */
type From = 'dock' | 'side';
export const useSoundboard = create<{ open: From | null }>(() => ({ open: null }));
export const toggleSoundboard = (from: From = 'dock') => useSoundboard.setState((s) => ({ open: s.open === from ? null : from }));
const closeSoundboard = () => useSoundboard.setState({ open: null });
const NO_SOUNDS: BoardSound[] = [];

/** O servidor da sala tem efeitos, ou eu posso pôr? (senão o botão nem aparece) */
export function useHasSoundboard() {
  const serverId = useVoice((s) => s.serverId);
  return useStore((s) => {
    if (!serverId || !s.servers[serverId]) return false;
    return Boolean(s.servers[serverId]!.soundboard?.length) || canI(s, serverId, 'manageSounds');
  });
}

export function SoundboardPanel({ at = 'dock' }: { at?: From }) {
  const open = useSoundboard((s) => s.open === at);
  const serverId = useVoice((s) => s.serverId);
  const box = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<CSSProperties | null>(null);

  // Esc fecha; clique fora também (menos no próprio botão, que alterna)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (e.target as HTMLElement)?.matches?.('input, select')) return;
      e.stopPropagation();
      closeSoundboard();
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (box.current?.contains(t) || t.closest('[data-soundboard-toggle]')) return;
      closeSoundboard();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open]);
  // saiu da sala: fecha
  useEffect(() => {
    if (!serverId) closeSoundboard();
  }, [serverId]);
  // da lateral: abre em cima do botão, por cima de tudo (a lateral é estreita)
  useLayoutEffect(() => {
    if (!open || at !== 'side') return;
    const place = () => {
      const btn = document.querySelector('[data-soundboard-toggle="side"]');
      if (!btn) return closeSoundboard();
      const lane = (btn.closest('.voice-panel') ?? btn).getBoundingClientRect();
      const width = Math.min(380, innerWidth - 16);
      setSpot({ left: Math.max(8, Math.min(lane.left, innerWidth - width - 8)), bottom: innerHeight - lane.top + 8, width });
    };
    place();
    addEventListener('resize', place);
    return () => removeEventListener('resize', place);
  }, [open, at]);

  if (!open || !serverId) return null;
  if (at === 'side') {
    if (!spot) return null;
    return createPortal(
      <div className="games-panel sb-panel is-side" style={spot} ref={box} role="dialog" aria-label="Efeitos sonoros">
        <Board serverId={serverId} />
      </div>,
      document.body,
    );
  }
  return (
    <div className="games-panel sb-panel" ref={box} role="dialog" aria-label="Efeitos sonoros">
      <Board serverId={serverId} />
    </div>
  );
}

function Board({ serverId }: { serverId: ID }) {
  const sounds = useStore((s) => s.servers[serverId]?.soundboard ?? NO_SOUNDS);
  const may = useStore((s) => canI(s, serverId, 'soundboard'));
  const manage = useStore((s) => canI(s, serverId, 'manageSounds'));
  const hearing = useSettings((s) => s.soundboard);
  const volume = useSettings((s) => s.soundboardVolume);
  const set = useSettings((s) => s.set);
  const [fired, setFired] = useState<{ id: ID; key: number; secs: number } | null>(null);

  useEffect(() => {
    if (!fired) return;
    const t = setTimeout(() => setFired(null), fired.secs * 1000 + 100);
    return () => clearTimeout(t);
  }, [fired]);

  const fire = (s: BoardSound) => {
    playBoardSound(s);
    setFired({ id: s.id, key: Date.now(), secs: s.seconds });
  };
  const edit = () => {
    closeSoundboard();
    openModal({ kind: 'server-settings', serverId, tab: 'sounds' });
  };

  return (
    <>
      <header className="games-head">
        <strong>Efeitos sonoros</strong>
        <span className="sb-head-tools">
          {manage && (
            <button type="button" className="games-x" onClick={edit}>
              <Gear size={15} weight="bold" /> Editar
            </button>
          )}
          <button type="button" className="games-x" aria-label="Fechar" onClick={closeSoundboard}>
            <X size={15} weight="bold" />
          </button>
        </span>
      </header>
      {!sounds.length ? (
        <p className="games-note">
          {manage ? 'Nenhum efeito ainda. Em Editar você adiciona os sons que quiser.' : 'Nenhum efeito ainda. Quem cuida do servidor adiciona em Configurações do servidor → Sons.'}
        </p>
      ) : (
        <>
          {!may && <p className="games-note">Seu cargo não deixa tocar efeitos neste servidor. Dá para ouvir os dos outros.</p>}
          <ul className="sb-grid">
            {sounds.map((s) => {
              const on = fired?.id === s.id;
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    className={`sb-key${on ? ' is-on' : ''}`}
                    disabled={!may}
                    onClick={() => fire(s)}
                    title={`${s.name} · ${s.seconds.toFixed(1).replace('.', ',')} s`}
                    style={on ? ({ '--dur': `${s.seconds}s` } as CSSProperties) : undefined}
                  >
                    <span className="sb-emoji" aria-hidden="true">
                      {s.emoji || '🔊'}
                    </span>
                    <span className="sb-name">{s.name}</span>
                    {on && <i key={fired!.key} className="sb-run" aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <div className="sb-foot">
        <button
          type="button"
          className="sb-hear"
          onClick={() => set({ soundboard: !hearing })}
          aria-pressed={!hearing}
          aria-label={hearing ? 'Parar de ouvir os efeitos' : 'Voltar a ouvir os efeitos'}
          data-tip={hearing ? 'Parar de ouvir os efeitos' : 'Voltar a ouvir os efeitos'}
        >
          {hearing ? <SpeakerHigh size={16} weight="bold" /> : <SpeakerSlash size={16} weight="fill" />}
        </button>
        <div className={`sb-volume${hearing ? '' : ' is-off'}`}>
          <Slider label="Volume dos efeitos" value={volume} onChange={(v) => set({ soundboardVolume: v })} />
        </div>
      </div>
      {sounds.length > 0 && <EntryPick serverId={serverId} sounds={sounds} />}
    </>
  );
}

/** "Quando eu entro, toca…": um dos efeitos do servidor, ou o som da sala. */
function EntryPick({ serverId, sounds }: { serverId: ID; sounds: BoardSound[] }) {
  const current = useStore((s) => (s.me ? s.members[serverId]?.[s.me.id]?.entrySound ?? '' : ''));
  const [busy, setBusy] = useState(false);
  const choose = async (soundId: string) => {
    setBusy(true);
    try {
      await api('PUT', `/servers/${serverId}/entry-sound`, { soundId: soundId || null });
      const s = sounds.find((x) => x.id === soundId);
      toast(s ? `Quando você entrar, todo mundo ouve "${s.name}".` : 'Você entra com o som da sala.', 'ok');
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setBusy(false);
  };
  return (
    <label className="sb-entry">
      <span className="label">Quando eu entro, toca</span>
      <select className="input" value={sounds.some((s) => s.id === current) ? current : ''} disabled={busy} onChange={(e) => choose(e.target.value)}>
        <option value="">O som da sala</option>
        {sounds.map((s) => (
          <option key={s.id} value={s.id}>
            {s.emoji} {s.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** O balãozinho em cima de quem acabou de tocar um efeito. */
export function SoundFlash({ userId }: { userId: ID }) {
  const flash = useSoundFlash((s) => s[userId]);
  if (!flash) return null;
  return (
    <span className="sb-flash" key={flash.key} role="status">
      <span aria-hidden="true">{flash.emoji || '🔊'}</span>
      {flash.name}
    </span>
  );
}
