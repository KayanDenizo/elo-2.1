// ============================================================================
// O portal verde (desenhado do zero em CSS + um filtro SVG que entorta as
// bordas) e a camada que mostra os efeitos de lib/fx.ts por cima do app.
// ============================================================================

import { useState, type CSSProperties } from 'react';
import { useFx } from '../../lib/fx.ts';

/**
 * Um portal girando. `size` em px (ou qualquer medida CSS); `color` troca a
 * cor (sem ela, herda --portal-c de quem está em volta, ou verde portal).
 * `mini` usa a distorção fina, para portais pequenos.
 */
export function Portal({ size = 160, className = '', color, mini }: { size?: number | string; className?: string; color?: string; mini?: boolean }) {
  const style = { '--size': typeof size === 'number' ? `${size}px` : size, ...(color ? { '--portal-c': color } : {}) } as CSSProperties;
  return (
    <span className={`portal${mini ? ' is-mini' : ''} ${className}`} style={style} aria-hidden="true">
      <i className="portal-swirl" />
      <i className="portal-swirl is-b" />
      <i className="portal-core" />
    </span>
  );
}

/**
 * Abre e fecha um portal uma vez (ex.: ao entrar na sala). Some sozinho
 * quando a animação acaba.
 */
export function PortalFlash({ size = 280, className = '', color }: { size?: number; className?: string; color?: string }) {
  const [done, setDone] = useState(false);
  if (done) return null;
  return (
    <span className={`portal-flash ${className}`} onAnimationEnd={(e) => e.target === e.currentTarget && setDone(true)}>
      <Portal size={size} color={color} />
    </span>
  );
}

const PICKLES = Array.from({ length: 26 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: ((i * 53) % 100) / 70,
  dur: 1.6 + ((i * 29) % 10) / 9,
  spin: (i % 2 ? 1 : -1) * (180 + ((i * 71) % 360)),
  size: 22 + ((i * 13) % 22),
}));

/** Sempre montada (no App): filtro do portal + o efeito da vez. */
export function FxLayer() {
  const current = useFx((s) => s.current);
  return (
    <>
      {/* o filtro que deixa a borda do portal "viva" (usado pelo CSS do .portal) */}
      <svg className="fx-defs" width="0" height="0" aria-hidden="true" focusable="false">
        <filter id="portal-warp" x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="turbulence" baseFrequency="0.013" numOctaves="2" seed="11" />
          <feDisplacementMap in="SourceGraphic" scale="44" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <filter id="portal-warp-sm" x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="turbulence" baseFrequency="0.09" numOctaves="2" seed="11" />
          <feDisplacementMap in="SourceGraphic" scale="5" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      {current && (
        <div className={`fx fx-${current.kind}`} key={current.id} aria-live="polite">
          {current.kind === 'portal' && (
            <>
              <span className="fx-glow" />
              <Portal size="min(62vmin, 560px)" className="screen-portal" />
            </>
          )}
          {current.kind === 'pickles' && (
            <div className="fx-rain">
              {PICKLES.map((p, i) => (
                <span
                  key={i}
                  style={{ left: `${p.left}%`, fontSize: p.size, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`, '--spin': `${p.spin}deg` } as CSSProperties}
                >
                  🥒
                </span>
              ))}
            </div>
          )}
          <p className="fx-caption">{current.caption}</p>
        </div>
      )}
    </>
  );
}
