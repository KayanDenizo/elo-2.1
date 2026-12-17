// A abertura da 4.0: quem entra na Sintonia pela primeira vez nesta versão vê
// as cortinas se abrirem num palco com o número da versão e o mostrador do
// rádio parando no 4.0. Depois, a caixa de novidades.
//
// Uma vez por aparelho. Clique, toque ou qualquer tecla pula.
import { useEffect, useState, type CSSProperties } from 'react';
import { create } from 'zustand';
import { play } from '../../lib/sounds.ts';
import { useStore } from '../../lib/store.ts';

const KEY = 'sintonia.curtain';
const SHOW = '4.0';

function pending() {
  try {
    return localStorage.getItem(KEY) !== SHOW;
  } catch {
    return false;
  }
}

/** Enquanto as cortinas estão na tela, a caixa de novidades espera. */
export const useCurtain = create<{ playing: boolean }>(() => ({ playing: pending() }));

/** Os tempos da abertura, em ms depois que a conexão fica pronta. */
const OPEN_AT = 450;
const LEAVE_AT = OPEN_AT + 4300;
const GONE = 650;

type Phase = 'closed' | 'open' | 'leaving';

export function CurtainLayer() {
  const playing = useCurtain((s) => s.playing);
  const ready = useStore((s) => s.connection === 'ready');
  const [phase, setPhase] = useState<Phase>('closed');
  const calm = document.documentElement.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;

  // a linha do tempo começa quando o app já está atrás do pano
  useEffect(() => {
    if (!playing || !ready || phase !== 'closed') return;
    const t = setTimeout(() => {
      setPhase('open');
      if (!calm) play('curtain');
    }, OPEN_AT);
    return () => clearTimeout(t);
  }, [playing, ready, phase]);

  useEffect(() => {
    if (phase !== 'open') return;
    const t = setTimeout(() => setPhase('leaving'), LEAVE_AT - OPEN_AT);
    return () => clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'leaving') return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(KEY, SHOW);
      } catch {}
      useCurtain.setState({ playing: false });
    }, GONE);
    return () => clearTimeout(t);
  }, [phase]);

  // pular: só depois de conectado (antes disso o pano esconde a tela de "sintonizando")
  useEffect(() => {
    if (!playing || !ready) return;
    const skip = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      setPhase('leaving');
    };
    window.addEventListener('keydown', skip, true);
    return () => window.removeEventListener('keydown', skip, true);
  }, [playing, ready]);

  if (!playing) return null;
  const style = { top: window.eloDesktop ? 'var(--titlebar)' : 0 } as CSSProperties;
  return (
    <div
      className={`curtain is-${phase}${calm ? ' is-calm' : ''}`}
      style={style}
      role="dialog"
      aria-label="Sintonia 4.0"
      onPointerDown={() => ready && setPhase('leaving')}
    >
      <div className="cur-stage" aria-hidden={phase === 'closed'}>
        <div className="cur-spot" />
        <div className="cur-floor" />
        <div className="cur-show">
          <p className="cur-kicker">a Sintonia apresenta</p>
          <h1 className="cur-num">
            <span>4</span>
            <i>.</i>
            <span>0</span>
          </h1>
          <Dial />
          <p className="cur-line">A maior atualização até agora</p>
          <p className="cur-list">modo RPG · reações · busca · recado de voz · enquetes · efeitos sonoros · celular</p>
        </div>
      </div>
      <div className="cur-panel is-left" aria-hidden="true">
        <div className="cur-cloth" />
      </div>
      <div className="cur-panel is-right" aria-hidden="true">
        <div className="cur-cloth" />
      </div>
      <div className="cur-valance" aria-hidden="true">
        <span>{ready ? 'sintonia' : 'sintonizando…'}</span>
      </div>
      {ready && phase !== 'leaving' && <p className="cur-skip">clique para pular</p>}
    </div>
  );
}

/** O mostrador: a agulha corre pela escala e para no 4.0, no meio. */
function Dial() {
  const ticks = Array.from({ length: 41 }, (_, i) => i);
  return (
    <div className="cur-dial">
      <div className="cur-scale">
        {ticks.map((i) => (
          <i key={i} className={i % 10 === 0 ? 'is-big' : i % 5 === 0 ? 'is-mid' : ''} style={{ left: `${(i / 40) * 100}%` }} />
        ))}
        {['3.0', '3.5', '4.0', '4.5', '5.0'].map((n, i) => (
          <b key={n} className={n === '4.0' ? 'is-here' : ''} style={{ left: `${i * 25}%` }}>
            {n}
          </b>
        ))}
      </div>
      <span className="cur-needle" />
    </div>
  );
}
