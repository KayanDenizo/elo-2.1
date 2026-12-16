// ============================================================================
// Sobreposição no jogo: quem está na call, num canto da tela, com o mesmo
// balãozinho de fala do app (as barrinhas seguem a voz de verdade).
// Tudo chega por IPC da página principal — esta janela não tem áudio nenhum.
// ============================================================================

import { MicrophoneSlash, SpeakerSlash } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useSpeaking } from '../lib/hooks.ts';
import { pushLevel } from '../lib/voice/levels.ts';
import { Avatar } from '../components/ui/index.tsx';

type Config = EloOverlayConfig & { preview?: boolean; editing?: boolean; custom?: boolean };

const DEFAULT_CONFIG: Config = { enabled: true, when: 'fullscreen', corner: 'tl', onlySpeaking: false, chat: true };
const EMPTY: EloOverlayState = { channel: null, server: null, participants: [] };

/** Gente de mentira para a prévia (quando você ainda não está numa sala). */
const DEMO: EloOverlayPerson[] = [
  { id: 'demo-1', name: 'Você', accent: '#8be04e', avatar: null, me: true, muted: false, deafened: false, streaming: true },
  { id: 'demo-2', name: 'Pedro Lima', accent: '#4c8df6', avatar: null, me: false, muted: false, deafened: false, streaming: false },
  { id: 'demo-3', name: 'Duda', accent: '#d6409f', avatar: null, me: false, muted: true, deafened: false, streaming: false },
];

const key = (id: string) => `ov:${id}`;

export function OverlayApp() {
  const [config, setConfig] = useState<Config>(DEFAULT_CONFIG);
  const [state, setState] = useState<EloOverlayState>(EMPTY);
  const [message, setMessage] = useState<EloOverlayMessage | null>(null);
  const messageTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const b = window.eloDesktop;
    if (!b?.onOverlayState) return;
    const offs = [
      b.onOverlayConfig(setConfig),
      b.onOverlayState(setState),
      b.onOverlayLevels((levels) => {
        for (const [id, v] of Object.entries(levels)) pushLevel(key(id), v);
      }),
      b.onOverlayMessage((m) => {
        setMessage(m);
        clearTimeout(messageTimer.current);
        messageTimer.current = setTimeout(() => setMessage(null), 7000);
      }),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  const editing = Boolean(config.editing);
  const drag = useDrag(editing);
  const demo = (Boolean(config.preview) || editing) && state.participants.length === 0;
  const people = demo ? DEMO : state.participants;
  useDemoVoices(demo);

  if (!people.length) return null;
  const right = config.corner.endsWith('r');
  const bottom = config.corner.startsWith('b');

  return (
    <div className={`ov${right ? ' is-right' : ''}${bottom ? ' is-bottom' : ''}${editing ? ' is-editing' : ''}`} {...drag}>
      {editing && (
        // Modo de mover: a caixa toda arrasta; os botões não.
        <div className="ov-edit">
          <span>
            Arraste ou use as <kbd>setas</kbd> · <kbd>Enter</kbd> fixa
          </span>
          <span className="ov-edit-actions">
            {config.custom && (
              <button type="button" onClick={() => window.eloDesktop?.overlayResetPos?.()}>
                Voltar ao canto
              </button>
            )}
            <button type="button" className="is-primary" onClick={() => window.eloDesktop?.overlayDone?.()}>
              Pronto
            </button>
          </span>
        </div>
      )}
      <header className="ov-head">
        <svg width="16" height="16" viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <rect x="3" y="9.5" width="26" height="13" rx="6.5" stroke="var(--paper-1)" strokeWidth="2.6" />
          <path d="M20 5.5v21" stroke="var(--brand)" strokeWidth="3" strokeLinecap="round" />
        </svg>
        <span className="ov-channel">{demo ? 'Prévia da sobreposição' : state.channel}</span>
      </header>
      <ul className="ov-list">
        {people.map((p) => (
          <Row key={p.id} person={p} onlySpeaking={config.onlySpeaking && !demo} />
        ))}
      </ul>
      {message && config.chat && (
        <div className="ov-msg" key={message.id} style={{ '--accent': message.accent } as CSSProperties}>
          <strong>{message.name}</strong>
          <span>{message.text}</span>
        </div>
      )}
    </div>
  );
}

function Row({ person: p, onlySpeaking }: { person: EloOverlayPerson; onlySpeaking: boolean }) {
  const speaking = useSpeaking(key(p.id)) && !p.muted && !p.deafened;
  const hidden = onlySpeaking && !speaking;
  return (
    <li className={`ov-row${speaking ? ' is-speaking' : ''}${hidden ? ' is-hidden' : ''}`} style={{ '--accent': p.accent } as CSSProperties}>
      <Avatar user={{ displayName: p.name, accent: p.accent, avatar: p.avatar }} size={34} speaking={speaking} levelKey={key(p.id)} ring="rgba(10, 12, 11, 0.9)" />
      <span className="ov-tag">
        <span className="ov-name">{p.name}</span>
        {p.streaming && <span className="live-tag">ao vivo</span>}
        {p.deafened ? (
          <SpeakerSlash size={14} weight="fill" className="ov-off" />
        ) : p.muted ? (
          <MicrophoneSlash size={14} weight="fill" className="ov-off" />
        ) : null}
      </span>
    </li>
  );
}

/**
 * Modo de mover: arrastar a caixa move a janela. A conta é feita aqui (posição
 * do mouse na tela desde o clique) e o processo principal move a janela — mais
 * confiável que a alça nativa numa janela que não pega foco.
 */
function useDrag(editing: boolean) {
  const from = useRef<{ x: number; y: number; id: number } | null>(null);
  useEffect(() => {
    if (!editing) from.current = null;
  }, [editing]);
  if (!editing) return {};
  const bridge = window.eloDesktop;
  return {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      from.current = { x: e.screenX, y: e.screenY, id: e.pointerId };
      bridge?.overlayDrag?.('start', 0, 0);
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const f = from.current;
      if (!f || f.id !== e.pointerId) return;
      bridge?.overlayDrag?.('move', e.screenX - f.x, e.screenY - f.y);
    },
    onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => {
      const f = from.current;
      if (!f || f.id !== e.pointerId) return;
      from.current = null;
      bridge?.overlayDrag?.('move', e.screenX - f.x, e.screenY - f.y);
      bridge?.overlayDrag?.('end', 0, 0);
    },
    onPointerCancel: () => {
      if (!from.current) return;
      from.current = null;
      bridge?.overlayDrag?.('end', 0, 0);
    },
  };
}

/** Na prévia, "você" e o Pedro falam em turnos, para dar para ver o balão. */
function useDemoVoices(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const t0 = performance.now();
    const iv = setInterval(() => {
      const t = (performance.now() - t0) / 1000;
      const turn = Math.floor(t / 2.2) % 3;
      const wobble = 0.55 + 0.35 * Math.abs(Math.sin(t * 9)) * Math.abs(Math.sin(t * 2.3));
      pushLevel(key('demo-1'), turn === 0 ? wobble : 0);
      pushLevel(key('demo-2'), turn === 1 ? wobble : 0);
      pushLevel(key('demo-3'), 0);
    }, 66);
    return () => {
      clearInterval(iv);
      for (const d of DEMO) pushLevel(key(d.id), 0);
    };
  }, [on]);
}
