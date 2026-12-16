import { Crown, SpeakerHigh } from '@phosphor-icons/react';
import type { CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ID, Member, PresenceStatus, ServerRole } from '../../../shared/protocol.ts';
import { byHierarchy } from '../../../shared/perms.ts';
import { colorRole, membersWhoSee } from '../../lib/perms.ts';
import { nameOf, openMenu, openModal, useStore } from '../../lib/store.ts';
import { Avatar } from '../ui/index.tsx';

/**
 * Quem está no ar aparece agrupado pelo cargo mais alto que "aparece
 * separado" (do topo da hierarquia para baixo); quem está fora fica no fim.
 */
export function MemberList({ serverId }: { serverId: ID }) {
  // num canal fechado, só quem enxerga ele
  const members = useStore(
    useShallow((s) => {
      const here = s.view.kind === 'server' ? s.view.channelId : null;
      const all = Object.values(s.members[serverId] ?? {});
      if (!here || !s.channels[here]?.roles) return all;
      const seen = new Set(membersWhoSee(s, here));
      return all.filter((m) => seen.has(m.userId));
    }),
  );
  const roles = useStore((s) => s.servers[serverId]?.roles);
  const users = useStore((s) => s.users);
  const presence = useStore((s) => s.presence);

  const byName = (a: Member, b: Member) => (a.nick || users[a.userId]?.displayName || '').localeCompare(b.nick || users[b.userId]?.displayName || '', 'pt-BR');
  const isOn = (m: Member) => (presence[m.userId] || 'offline') !== 'offline';
  const off = members.filter((m) => !isOn(m)).sort(byName);

  const hoisted = byHierarchy((roles ?? []).filter((r) => r.hoist));
  const groups: { role: ServerRole | null; members: Member[] }[] = hoisted.map((role) => ({ role, members: [] }));
  const rest: Member[] = [];
  for (const m of members.filter(isOn)) {
    const g = groups.find((x) => m.roles?.includes(x.role!.id));
    (g ? g.members : rest).push(m);
  }

  return (
    <aside className="members" data-pane="members" aria-label="Membros">
      {groups
        .filter((g) => g.members.length)
        .map((g) => (
          <Group key={g.role!.id} label={g.role!.name} color={g.role!.color} members={g.members.sort(byName)} serverId={serverId} />
        ))}
      {(rest.length > 0 || !groups.some((g) => g.members.length)) && (
        <Group label="No ar" members={rest.sort(byName)} serverId={serverId} />
      )}
      {off.length > 0 && <Group label="Fora do ar" members={off} serverId={serverId} dim />}
    </aside>
  );
}

function Group({ label, color, members, serverId, dim }: { label: string; color?: string; members: Member[]; serverId: ID; dim?: boolean }) {
  return (
    <section className={`member-group${dim ? ' is-dim' : ''}`} style={color ? ({ '--rc': color } as CSSProperties) : undefined}>
      <header className={`legend${color ? ' has-role' : ''}`}>
        {color && <span className="role-dot" aria-hidden="true" />}
        {label}
        <span className="legend-count">{members.length}</span>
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
  const name = useStore((s) => nameOf(s, member.userId, serverId));
  const status = useStore((s) => (s.presence[member.userId] || 'offline') as PresenceStatus);
  const inVoice = useStore((s) => Object.values(s.voice).some((v) => v.userId === member.userId && v.serverId === serverId));
  const tag = useStore((s) => colorRole(s, serverId, member.userId));
  const owner = useStore((s) => s.servers[serverId]?.ownerId === member.userId);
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
            {name}
            {owner && <Crown size={13} weight="fill" className="role-icon is-owner" aria-label="dono" />}
            {tag && <span className="role-pip" style={{ '--rc': tag.color } as CSSProperties} title={tag.name} aria-label={`cargo ${tag.name}`} />}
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
