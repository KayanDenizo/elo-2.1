// Cartão de perfil — o mesmo desenho no modal de perfil e na prévia ao vivo
// da tela "Minha conta". O que você vê enquanto edita é o que os outros veem.
import { Camera, ChatCircleDots, ImageSquare, Radio } from '@phosphor-icons/react';
import type { CSSProperties, ReactNode } from 'react';
import { isFirstWave, type PresenceStatus, type PublicUser } from '../../../shared/protocol.ts';
import { Avatar } from '../ui/index.tsx';
import { CroppedImg } from './Media.tsx';

type CardUser = Pick<PublicUser, 'displayName' | 'username' | 'accent' | 'avatar'> &
  Partial<Pick<PublicUser, 'avatarAnim' | 'banner'>> & {
  statusText?: string;
  createdAt?: number;
};

export function ProfileCard({
  user,
  nick,
  status,
  actions,
  onAvatarClick,
  onBannerClick,
  children,
  className = '',
}: {
  user: CardUser;
  /** apelido no servidor aberto: vira o nome grande, e o nome de verdade fica embaixo */
  nick?: string;
  status?: PresenceStatus;
  /** Botões no canto do cartão (copiar, editar…). */
  actions?: ReactNode;
  /** Na edição: clicar na foto troca a foto. */
  onAvatarClick?: () => void;
  /** Na edição: clicar no banner troca o banner. */
  onBannerClick?: () => void;
  children?: ReactNode;
  className?: string;
}) {
  const avatar = <Avatar user={user} size={88} status={status} ring="var(--pcard-bg)" animate />;
  const banner = user.banner ? <CroppedImg media={user.banner} /> : null;
  return (
    <div className={`pcard ${className}`} style={{ '--accent': user.accent } as CSSProperties}>
      {onBannerClick ? (
        <button type="button" className={`pcard-banner is-editable${banner ? ' has-image' : ''}`} onClick={onBannerClick} aria-label="Trocar banner">
          {banner}
          <span className="pcard-banner-hover">
            <ImageSquare size={18} weight="bold" />
            {banner ? 'Trocar banner' : 'Pôr um banner'}
          </span>
        </button>
      ) : (
        <div className={`pcard-banner${banner ? ' has-image' : ''}`} aria-hidden="true">
          {banner}
        </div>
      )}
      <div className="pcard-top">
        {onAvatarClick ? (
          <button type="button" className="pcard-avatar is-editable" onClick={onAvatarClick} aria-label="Trocar foto">
            {avatar}
            <span className="pcard-avatar-hover">
              <Camera size={22} weight="bold" />
            </span>
          </button>
        ) : (
          <div className="pcard-avatar">{avatar}</div>
        )}
        {actions && <div className="pcard-actions">{actions}</div>}
      </div>
      <div className="pcard-id">
        <h2 className="pcard-name">{nick || user.displayName || '…'}</h2>
        {nick && <p className="pcard-realname">{user.displayName}</p>}
        <p className="pcard-handle mono">@{user.username}</p>
        {isFirstWave(user.createdAt) && (
          <p className="pcard-badges">
            <span className="pcard-badge" title="Criou a conta em 2026, quando a Sintonia estava começando.">
              <Radio size={13} weight="fill" />
              Primeira turma
            </span>
          </p>
        )}
      </div>
      {user.statusText ? (
        <p className="pcard-note" key={user.statusText}>
          <ChatCircleDots size={15} weight="fill" />
          <span>{user.statusText}</span>
        </p>
      ) : null}
      {children && <div className="pcard-sections">{children}</div>}
    </div>
  );
}

export function ProfileSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="pcard-section">
      <h3 className="label">{label}</h3>
      {children}
    </section>
  );
}
