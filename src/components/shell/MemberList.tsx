import { Crown, ShieldStar, SpeakerHigh } from '@phosphor-icons/react';
import { useShallow } from 'zustand/react/shallow';
import type { ID, Member, PresenceStatus } from '../../../shared/protocol.ts';
import { openMenu, openModal, useStore } from '../../lib/store.ts';
import { Avatar } from '../ui/index.tsx';

export function MemberList({ serverId }: { serverId: ID }) {
  const members = useStore(useShallow((s) => Object.values(s.members[serverId] ?? {})));
  const users = useStore((s) => s.users);
  const presence = useStore((s) => s.presence);

  const byName = (a: Member, b: Member) => (users[a.userId]?.displayName || '').localeCompare(users[b.userId]?.displayName || '', 'pt-BR');
  const on = members.filter((m) => (presence[m.userId] || 'offline') !== 'offline').sort(byName);
  const off = members.filter((m) => (presence[m.userId] || 'offline') === 'offline').sort(byName);

  return (
    <aside className="members" aria-label="Membros">
      <Group label="No ar" members={on} serverId={serverId} />
      {off.length > 0 && <Group label="Fora do ar" members={off} serverId={serverId} dim />}
    </aside>
  );
}

function Group({ label, members, serverId, dim }: { label: string; members: Member[]; serverId: ID; dim?: boolean }) {
  return (
    <section className={`member-group${dim ? ' is-dim' : ''}`}>
      <header className="label">
        {label} <span className="member-count">{members.length}</span>
      </header>
      <ul>
        {members.map((m) => (
          <MemberRow key={m.userId} member={m} serverId={serverId} />
        ))}
      </ul>
    </section>
  );
}

function MemberRow({ member, serverId }: { member: Member; serverId: ID }) {
  const user = useStore((s) => s.users[member.userId]);
  const status = useStore((s) => (s.presence[member.userId] || 'offline') as PresenceStatus);
  const inVoice = useStore((s) => Object.values(s.voice).some((v) => v.userId === member.userId && v.serverId === serverId));
  if (!user) return null;
  return (
    <li>
      <button
        className="member"
        onClick={() => openModal({ kind: 'profile', userId: member.userId })}
        onContextMenu={(e) => {
          e.preventDefault();
          openMenu({ x: e.clientX, y: e.clientY, kind: 'user', id: member.userId, serverId });
        }}
      >
        <Avatar user={user} size={32} status={status} />
        <span className="member-text">
          <span className="member-name" style={{ color: status === 'offline' ? undefined : user.accent }}>
            {user.displayName}
            {member.role === 'owner' && <Crown size={13} weight="fill" className="role-icon is-owner" aria-label="dono" />}
            {member.role === 'admin' && <ShieldStar size={13} weight="fill" className="role-icon" aria-label="admin" />}
          </span>
          {inVoice ? (
            <span className="member-sub is-voice">
              <SpeakerHigh size={12} weight="fill" /> em voz
            </span>
          ) : user.statusText ? (
            <span className="member-sub" title={user.statusText}>
              {user.statusText}
            </span>
          ) : null}
        </span>
      </button>
    </li>
  );
}
