// O perfil é a ficha da estação. Cada pessoa é uma rádio na Sintonia: no alto,
// o mostrador na cor dela (ou o banner, se ela pôs um), com a agulha parada na
// frequência que é só dela; embaixo, o nome grande e uma ficha técnica, linha
// por linha. É o mesmo desenho no app e na prévia das configurações: o que você
// vê enquanto edita é o que os outros veem.
import { Camera, ImageSquare } from '@phosphor-icons/react';
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { hasFirstWave, isFirstWave, type PresenceStatus, type PublicUser } from '../../../shared/protocol.ts';
import { fmtDate, PRESENCE_LABEL } from '../../lib/format.ts';
import { Avatar } from '../ui/index.tsx';
import { CroppedImg } from './Media.tsx';

type CardUser = Pick<PublicUser, 'displayName' | 'username' | 'accent' | 'avatar'> &
  Partial<Pick<PublicUser, 'avatarAnim' | 'banner'>> & {
  statusText?: string;
  createdAt?: number;
  firstWave?: boolean;
};

/** A faixa de FM do mostrador. */
const LOW = 87.5;
const HIGH = 108;

/** A frequência de cada pessoa: sai do @, então é sempre a mesma e ninguém escolhe. */
export function frequencyOf(username: string) {
  let h = 2166136261;
  for (const ch of username.toLowerCase()) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  // 87,9 a 107,9, de 0,2 em 0,2, como as rádios de FM daqui
  return 87.9 + (h % 101) * 0.2;
}

export function ProfileCard({
  user,
  nick,
  status,
  bio,
  actions,
  onAvatarClick,
  onBannerClick,
  onFirstWave,
  children,
}: {
  user: CardUser;
  /** apelido no servidor aberto: vira o nome grande, e o nome de verdade fica embaixo */
  nick?: string;
  status: PresenceStatus;
  bio?: ReactNode;
  /** Botões no pé do cartão. */
  actions?: ReactNode;
  /** Na edição: clicar na foto troca a foto. */
  onAvatarClick?: () => void;
  /** Na edição: clicar no banner troca o banner. */
  onBannerClick?: () => void;
  /** Só para quem cuida do serviço: tira ou devolve o selo "Primeira turma". */
  onFirstWave?: (on: boolean) => void;
  /** Linhas da ficha (CardLine). */
  children?: ReactNode;
}) {
  const banner = user.banner ? <CroppedImg media={user.banner} /> : null;
  const freq = frequencyOf(user.username || user.displayName || '?');
  const band = (
    <>
      {banner ?? <Dial freq={freq} />}
      <span className="pcard-freq mono" title="Cada pessoa tem a sua estação na Sintonia.">
        FM {freq.toFixed(1).replace('.', ',')}
      </span>
    </>
  );
  const face = <Avatar user={user} size={84} ring="var(--ink-1)" animate />;
  const wave = hasFirstWave(user);
  return (
    <article className={`pcard${banner ? ' has-banner' : ''}${status === 'offline' ? ' is-offline' : ''}`} style={{ '--accent': user.accent } as CSSProperties}>
      {onBannerClick ? (
        <button type="button" className="pcard-band is-editable" onClick={onBannerClick}>
          {band}
          <span className={`pcard-edit${banner ? '' : ' is-hint'}`}>
            <ImageSquare size={16} weight="bold" />
            {banner ? 'Trocar banner' : 'Pôr um banner'}
          </span>
        </button>
      ) : (
        <div className="pcard-band" aria-hidden="true">
          {band}
        </div>
      )}

      <header className="pcard-head">
        {onAvatarClick ? (
          <button type="button" className="pcard-face is-editable" onClick={onAvatarClick} aria-label="Trocar foto">
            {face}
            <span className="pcard-edit">
              <Camera size={22} weight="bold" />
            </span>
          </button>
        ) : (
          <div className="pcard-face">{face}</div>
        )}
        {wave && (
          <span className="pcard-tag" title="Primeira turma: criou a conta em 2026, quando a Sintonia estava começando.">
            1ª turma
          </span>
        )}
      </header>

      <div className="pcard-id">
        <FitName>{nick || user.displayName || '…'}</FitName>
        <p className="pcard-who">
          {nick && <span>{user.displayName}</span>}
          <CopyHandle username={user.username} />
          {onFirstWave && isFirstWave(user.createdAt) && (
            // só quem cuida do serviço vê: tira ou devolve o selo "1ª turma"
            <button type="button" className="pcard-wave" onClick={() => onFirstWave(!wave)} title="Só você vê este botão.">
              {wave ? 'tirar 1ª turma' : 'devolver 1ª turma'}
            </button>
          )}
        </p>
        <p className="pcard-presence">
          <i className={`pcard-led is-${status}`} aria-hidden="true" />
          {PRESENCE_LABEL[status]}
        </p>
      </div>

      {user.statusText ? <p className="pcard-note">{user.statusText}</p> : null}
      {bio && <div className="pcard-bio">{bio}</div>}
      {(children || user.createdAt) && (
        <dl className="pcard-lines">
          {children}
          {user.createdAt ? <CardLine label="No ar desde">{fmtDate(user.createdAt)}</CardLine> : null}
        </dl>
      )}
      {actions && <footer className="pcard-actions">{actions}</footer>}
    </article>
  );
}

/** O mostrador sem banner: a régua de FM e a agulha na frequência da pessoa. */
function Dial({ freq }: { freq: number }) {
  const x = (f: number) => (f - LOW) * 10;
  return (
    <span className="pcard-dial" style={{ '--at': (freq - LOW) / (HIGH - LOW) } as CSSProperties}>
      <span className="pcard-dial-nums mono">
        {[88, 92, 96, 100, 104, 108].map((n) => (
          <i key={n} style={{ left: `${(x(n) / x(HIGH)) * 100}%` }}>
            {n}
          </i>
        ))}
      </span>
      <svg className="pcard-dial-ticks" viewBox={`0 0 ${x(HIGH)} 14`} preserveAspectRatio="none" aria-hidden="true">
        {TICKS.map((f) => (
          <line key={f} x1={x(f)} x2={x(f)} y1={f % 2 === 0 ? 0 : f % 1 === 0 ? 5 : 8} y2={14} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      <span className="pcard-dial-needle" />
    </span>
  );
}
/** um risco a cada 0,5 MHz; maior a cada 1 e maior ainda a cada 2 */
const TICKS = Array.from({ length: (HIGH - 88) * 2 + 1 }, (_, i) => 88 + i / 2);

/** Uma linha da ficha: o que é, à esquerda; a resposta, à direita. */
export function CardLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pcard-line">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Tocar no @ copia. */
function CopyHandle({ username }: { username: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="pcard-handle mono"
      data-tip={copied ? 'Copiado' : 'Copiar'}
      aria-label={copied ? 'Copiado' : `Copiar @${username}`}
      onClick={() => {
        navigator.clipboard.writeText(`@${username}`).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      }}
    >
      @{username}
    </button>
  );
}

const SIZES = [34, 31, 28, 25, 22, 20];

/** O nome ocupa a largura que tem: curto fica grande, comprido diminui ou quebra em duas linhas. */
function FitName({ children }: { children: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width = -1;
    const fit = () => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      el.style.overflowWrap = 'normal';
      for (const size of SIZES) {
        el.style.fontSize = `${size}px`;
        if (el.scrollWidth <= width && el.scrollHeight <= size * 2.3) break;
      }
      el.style.overflowWrap = '';
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [children]);
  return (
    <h2 className="pcard-name" ref={ref}>
      {children}
    </h2>
  );
}
