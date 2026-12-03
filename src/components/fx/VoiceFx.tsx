// ============================================================================
// Efeitos de entrada e saída da sala de voz. Cada pessoa escolhe o seu no
// perfil; quem está na sala vê o efeito de quem chega ou sai.
//
//   portal      → o portal verde de sempre (com a cor escolhida)
//   sandevistan → o tempo desacelera: rastro de cópias coloridas e varredura
//   roadrunner  → um túnel é pintado na parede, algo passa reto levantando
//                 poeira — bip-bip! — e a pessoa está lá
//   vergil      → cortes no espaço; a pessoa sai (e volta) por um rasgo azul
//
// Três tamanhos: o cartão no palco (TileFx), a linha na barra lateral (RowFx)
// e a tela inteira da sala para quem entrou/saiu (StageFx). Tudo CSS + SVG;
// "reduzir movimento" encurta as animações para nada.
// ============================================================================

import { useState, type CSSProperties } from 'react';
import type { VoiceEffect } from '../../../shared/protocol.ts';
import { Portal, PortalFlash } from './Portal.tsx';

export type FxPhase = 'in' | 'out';

export const EFFECT_INFO: Record<VoiceEffect, { name: string; tagline: string }> = {
  portal: { name: 'Portal', tagline: 'Abre um portal na cor que você escolher e você sai dele.' },
  // Na Store, nome que é marca de outra empresa fica de fora.
  sandevistan: {
    name: window.eloDesktop?.store ? 'Tempo lento' : 'Sandevistan',
    tagline: 'O tempo desacelera e você chega num tranco, deixando rastro de cor.',
  },
  roadrunner: {
    name: 'Túnel pintado',
    tagline: window.eloDesktop?.store
      ? 'Pintam um túnel na parede, alguém passa reto por ele e é você.'
      : 'Pintam um túnel na parede, alguém passa reto — bip-bip! — e é você.',
  },
  vergil: { name: 'Corte dimensional', tagline: 'O espaço é fatiado em cortes azuis e você sai pelo rasgo.' },
};

/** Cortes do Vergil: [x1, y1, x2, y2] em % do cartão/tela. */
const CUTS = [
  [-5, 22, 105, 64],
  [8, 96, 92, 4],
  [-5, 70, 105, 38],
  [30, -5, 62, 105],
  [-5, 48, 105, 52],
  [72, -5, 18, 105],
];

function Cuts({ count = CUTS.length, className = '' }: { count?: number; className?: string }) {
  return (
    <svg className={`vfx-cuts ${className}`} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {CUTS.slice(0, count).map(([x1, y1, x2, y2], i) => (
        <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} pathLength={1} style={{ '--i': i } as CSSProperties} />
      ))}
    </svg>
  );
}

/** Paredão com túnel pintado (desenhado com gradientes, sem imagem). */
function Wall({ big }: { big?: boolean }) {
  return (
    <span className={`vfx-wall${big ? ' is-big' : ''}`}>
      <span className="vfx-tunnel" />
      <span className="vfx-brush" />
      <span className="vfx-streak" />
      <span className="vfx-dust">
        <i />
        <i />
        <i />
        <i />
        <i />
      </span>
      <b className="vfx-beep">bip-bip!</b>
    </span>
  );
}

/** Decoração dentro do cartão do palco (fica por baixo/por cima do avatar). */
export function TileFx({ effect, phase }: { effect: VoiceEffect; phase: FxPhase | null }) {
  if (!phase || effect === 'portal') return null;
  return (
    <span className={`vfx vfx-${effect} is-${phase}`} aria-hidden="true">
      {effect === 'sandevistan' && (
        <>
          <span className="vfx-scan" />
          <span className="vfx-ghost is-a" />
          <span className="vfx-ghost is-b" />
          <span className="vfx-ghost is-c" />
        </>
      )}
      {effect === 'roadrunner' && <Wall />}
      {effect === 'vergil' && (
        <>
          <span className="vfx-tint" />
          <Cuts count={4} />
          <span className="vfx-rift" />
        </>
      )}
    </span>
  );
}

/** Na linha da barra lateral (avatar de 22 px). */
export function RowFx({ effect, phase }: { effect: VoiceEffect; phase: FxPhase | null }) {
  if (!phase) return null;
  if (effect === 'portal') return <Portal size={34} mini className={phase === 'in' ? 'arrive-portal' : 'leave-portal'} />;
  return (
    <span className={`rfx rfx-${effect} is-${phase}`} aria-hidden="true">
      {effect === 'roadrunner' && (
        <>
          <i className="rfx-line" />
          <i className="rfx-line is-b" />
          <i className="rfx-puff" />
          <i className="rfx-puff is-b" />
        </>
      )}
      {effect === 'vergil' && <i className="rfx-slash" />}
      {effect === 'sandevistan' && <i className="rfx-trail" />}
    </span>
  );
}

/** Tela inteira da sala: quando EU entro (in) ou saio (out). Some sozinho. */
export function StageFx({ effect, phase, color }: { effect: VoiceEffect; phase: FxPhase; color?: string }) {
  const [done, setDone] = useState(false);
  if (done) return null;
  if (effect === 'portal') return <PortalFlash color={color} />;
  return (
    <div
      className={`sfx sfx-${effect} is-${phase}`}
      aria-hidden="true"
      onAnimationEnd={(e) => e.target === e.currentTarget && setDone(true)}
    >
      {effect === 'sandevistan' && (
        <>
          <span className="sfx-vignette" />
          <span className="sfx-ring" />
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i} className="sfx-streak" style={{ '--i': i } as CSSProperties} />
          ))}
        </>
      )}
      {effect === 'roadrunner' && <Wall big />}
      {effect === 'vergil' && (
        <>
          <span className="sfx-dim" />
          <Cuts />
          <span className="vfx-rift is-big" />
          <span className="sfx-flash" />
        </>
      )}
    </div>
  );
}
