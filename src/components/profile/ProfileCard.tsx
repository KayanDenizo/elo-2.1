// Cartão de perfil — o mesmo desenho no modal de perfil e na prévia ao vivo
// da tela "Minha conta". O que você vê enquanto edita é o que os outros veem.
import { Camera, ChatCircleDots } from '@phosphor-icons/react';
import type { CSSProperties, ReactNode } from 'react';
import type { PresenceStatus, PublicUser } from '../../../shared/protocol.ts';
import { Avatar } from '../ui/index.tsx';

type CardUser = Pick<PublicUser, 'displayName' | 'username' | 'accent' | 'avatar'> & {
  statusText?: string;
};

export function ProfileCard({
  user,
  status,
  actions,
  onAvatarClick,
  children,
  className = '',
}: {
  user: CardUser;
  status?: PresenceStatus;
  /** Botões no canto do cartão (copiar, editar…). */
  actions?: ReactNode;
  /** Na edição: clicar na foto troca a foto. */
  onAvatarClick?: () => void;
  children?: ReactNode;
  className?: string;
}) {
  const avatar = <Avatar user={user} size={88} status={status} ring="var(--pcard-bg)" />;
  return (
    <div className={`pcard ${className}`} style={{ '--accent': user.accent } as CSSProperties}>
      <div className="pcard-banner" aria-hidden="true" />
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
        <h2 className="pcard-name">{user.displayName || '…'}</h2>
        <p className="pcard-handle mono">@{user.username}</p>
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
