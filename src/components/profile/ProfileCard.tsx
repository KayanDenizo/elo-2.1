// O perfil é um cartão postal. Radioamador troca cartão com quem conversou; o
// de cada pessoa aqui é impresso na cor dela, com a foto de selo e o dia em que
// ela chegou no carimbo. É o mesmo desenho no app e na prévia das configurações:
// o que você vê enquanto edita é o que os outros veem.
import { Camera, ImageSquare } from '@phosphor-icons/react';
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { hasFirstWave, isFirstWave, type PresenceStatus, type PublicUser } from '../../../shared/protocol.ts';
import { PRESENCE_LABEL } from '../../lib/format.ts';
import { CroppedImg } from './Media.tsx';
import { Postmark, Stamp } from './Stamp.tsx';

type CardUser = Pick<PublicUser, 'displayName' | 'username' | 'accent' | 'avatar'> &
  Partial<Pick<PublicUser, 'avatarAnim' | 'banner'>> & {
  statusText?: string;
  createdAt?: number;
  firstWave?: boolean;
};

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
  /** Linhas do cartão (CardLine). */
  children?: ReactNode;
}) {
  const banner = user.banner ? <CroppedImg media={user.banner} /> : null;
  const stamp = <Stamp user={user} special={hasFirstWave(user)} />;
  return (
    <article
      className={`pcard${banner ? ' has-banner' : ''}${status === 'offline' ? ' is-offline' : ''}`}
      style={{ '--accent': user.accent } as CSSProperties}
    >
      {onBannerClick ? (
        <button type="button" className={`pcard-banner is-editable${banner ? '' : ' is-empty'}`} onClick={onBannerClick}>
          {banner}
          <span className="pcard-edit">
            <ImageSquare size={17} weight="bold" />
            {banner ? 'Trocar banner' : 'Pôr um banner'}
          </span>
        </button>
      ) : (
        banner && (
          <div className="pcard-banner" aria-hidden="true">
            {banner}
          </div>
        )
      )}

      <header className="pcard-head">
        <div className="pcard-id">
          <FitName>{nick || user.displayName || '…'}</FitName>
          <p className="pcard-who">
            {nick && <span>{user.displayName}</span>}
            <CopyHandle username={user.username} />
            {onFirstWave && isFirstWave(user.createdAt) && (
              // só quem cuida do serviço vê: tira ou devolve o selo "1ª turma"
              <button
                type="button"
                className="pcard-wave"
                onClick={() => onFirstWave(!hasFirstWave(user))}
                title="Só você vê este botão."
              >
                {hasFirstWave(user) ? 'tirar 1ª turma' : 'devolver 1ª turma'}
              </button>
            )}
          </p>
          <p className="pcard-presence">
            <i className={`pmark is-${status}`} aria-hidden="true" />
            {PRESENCE_LABEL[status]}
          </p>
        </div>
        <div className="pcard-post">
          {onAvatarClick ? (
            <button type="button" className="pcard-stamp is-editable" onClick={onAvatarClick} aria-label="Trocar foto">
              {stamp}
              <span className="pcard-edit">
                <Camera size={22} weight="bold" />
              </span>
            </button>
          ) : (
            <div className="pcard-stamp">{stamp}</div>
          )}
          {user.createdAt ? <Postmark at={user.createdAt} /> : null}
        </div>
      </header>

      {user.statusText ? <p className="pcard-note">{user.statusText}</p> : null}
      {bio && <div className="pcard-bio">{bio}</div>}
      {children && <dl className="pcard-lines">{children}</dl>}
      {actions && <footer className="pcard-actions">{actions}</footer>}
    </article>
  );
}

/** Uma linha pautada do cartão: o que é, à esquerda; a resposta, à direita. */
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
      className="pcard-handle"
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

const SIZES = [58, 52, 46, 41, 36, 32, 28, 25, 22];

/** O nome ocupa a largura que tem: curto fica enorme, comprido quebra em duas linhas. */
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
        if (el.scrollWidth <= width && el.scrollHeight <= size * 2.1) break;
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
