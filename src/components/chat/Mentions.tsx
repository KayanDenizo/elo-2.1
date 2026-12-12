// Marcar gente no compositor: a caixinha do "@" e a faixa "vai chamar".
import { Broadcast, LockSimple, UsersThree } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ID, PublicUser, ServerRole } from '../../../shared/protocol.ts';
import { byHierarchy, encodeRoleMentions, hasPerm, parseMentions } from '../../../shared/perms.ts';
import { myPerms } from '../../lib/perms.ts';
import { nameOf, useStore } from '../../lib/store.ts';
import { Avatar } from '../ui/index.tsx';

type S = ReturnType<typeof useStore.getState>;

export interface MentionOption {
  kind: 'todos' | 'online' | 'role' | 'user';
  key: string;
  /** o que entra no texto depois do @ */
  insert: string;
  label: string;
  sub: string;
  color?: string;
  locked?: string;
  user?: PublicUser;
  /** quem seria chamado (para a pilha de rostos) */
  reach: ID[];
}

/** "@algo" sendo digitado logo antes do cursor. */
export function activeMention(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  if (at > 0 && !/[\s(]/.test(before[at - 1])) return null;
  const query = before.slice(at + 1);
  if (query.length > 32 || /[\n@`]/.test(query) || query.startsWith(' ')) return null;
  return { start: at, query };
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Palavra que começa com a busca (em qualquer palavra do nome). */
function matches(name: string, q: string) {
  if (!q) return true;
  const n = fold(name);
  return n.startsWith(q) || n.includes(' ' + q) || (q.length >= 3 && n.includes(q));
}

const online = (s: S, id: ID) => (s.presence[id] ?? 'offline') !== 'offline';

/** Tudo que dá para marcar com a busca atual, já em grupos. */
export function mentionOptions(s: S, serverId: ID, rawQuery: string): { title: string; items: MentionOption[] }[] {
  const q = fold(rawQuery);
  const me = s.me?.id;
  const members = Object.keys(s.members[serverId] ?? {});
  const canAll = hasPerm(myPerms(s, serverId), 'mentionAll');
  const lock = canAll ? undefined : 'Seu cargo não deixa chamar todo mundo.';
  const others = (ids: ID[]) => ids.filter((id) => id !== me);

  const avisos: MentionOption[] = [];
  // quem vem de outro app digita @everyone / @here
  if ('todos'.startsWith(q) || 'everyone'.startsWith(q) || (q && 'todo mundo'.startsWith(q))) {
    const reach = others(members);
    avisos.push({ kind: 'todos', key: 'todos', insert: 'todos', label: '@todos', sub: `todo mundo do servidor · ${reach.length}`, locked: lock, reach });
  }
  if ('online'.startsWith(q) || 'here'.startsWith(q) || (q && 'no ar'.startsWith(q))) {
    const reach = others(members.filter((id) => online(s, id)));
    avisos.push({ kind: 'online', key: 'online', insert: 'online', label: '@online', sub: `quem está no ar agora · ${reach.length}`, locked: lock, reach });
  }

  const roles: MentionOption[] = byHierarchy(s.servers[serverId]?.roles ?? [])
    .filter((r) => matches(r.name, q))
    .slice(0, 6)
    .map((r) => {
      const reach = others(members.filter((id) => s.members[serverId]?.[id]?.roles?.includes(r.id)));
      return {
        kind: 'role',
        key: r.id,
        insert: r.name,
        label: `@${r.name}`,
        sub: reach.length ? `${reach.length} ${reach.length === 1 ? 'pessoa' : 'pessoas'}` : 'ninguém tem ainda',
        color: r.color || undefined,
        locked: r.mentionable || canAll ? undefined : 'Esse cargo está fechado para marcação.',
        reach,
      };
    });

  const people: MentionOption[] = members
    .map((id) => s.users[id])
    .filter((u): u is PublicUser => Boolean(u) && u.id !== me && !s.blocked.includes(u.id))
    .filter((u) => !q || fold(u.username).startsWith(q) || matches(u.displayName, q) || matches(nameOf(s, u.id, serverId), q))
    .sort((a, b) => {
      // quem está no ar primeiro; depois quem começa exatamente com o que foi digitado
      const on = Number(online(s, b.id)) - Number(online(s, a.id));
      if (on) return on;
      const pre = Number(fold(b.username).startsWith(q)) - Number(fold(a.username).startsWith(q));
      return pre || nameOf(s, a.id, serverId).localeCompare(nameOf(s, b.id, serverId), 'pt-BR');
    })
    .slice(0, 8)
    .map((u) => ({ kind: 'user', key: u.id, insert: u.username, label: nameOf(s, u.id, serverId), sub: `@${u.username}`, user: u, reach: [u.id] }));

  return [
    { title: 'Avisos', items: avisos },
    { title: 'Cargos', items: roles },
    { title: 'Pessoas', items: people },
  ].filter((g) => g.items.length);
}

function Faces({ ids, max = 4 }: { ids: ID[]; max?: number }) {
  const users = useStore(useShallow((s) => ids.slice(0, max).map((id) => s.users[id])));
  if (!ids.length) return null;
  return (
    <span className="faces" aria-hidden="true">
      {users.map((u, i) => (
        <span key={ids[i]} className="face">
          <Avatar user={u} size={20} ring="var(--ink-2)" />
        </span>
      ))}
      {ids.length > max && <span className="face-more mono">+{ids.length - max}</span>}
    </span>
  );
}

export function MentionPicker({
  groups,
  active,
  onPick,
  onHover,
}: {
  groups: { title: string; items: MentionOption[] }[];
  active: number;
  onPick: (o: MentionOption) => void;
  onHover: (i: number) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  let i = -1;
  return (
    <div className="mention-pop" role="listbox" aria-label="Marcar alguém" onMouseDown={(e) => e.preventDefault()}>
      <div className="mention-list" ref={list}>
        {groups.map((g) => (
          <section key={g.title} className="mention-group">
            <h4 className="mention-title mono">{g.title}</h4>
            {g.items.map((o) => {
              i++;
              const idx = i;
              return (
                <button
                  key={o.key}
                  type="button"
                  role="option"
                  aria-selected={idx === active}
                  aria-disabled={Boolean(o.locked)}
                  className={`mention-opt is-${o.kind}${idx === active ? ' is-active' : ''}${o.locked ? ' is-locked' : ''}`}
                  style={o.color || o.user ? ({ '--rc': o.color ?? o.user?.accent } as CSSProperties) : undefined}
                  onMouseEnter={() => onHover(idx)}
                  onClick={() => onPick(o)}
                  title={o.locked}
                >
                  <span className="mention-ico">
                    {o.kind === 'user' ? (
                      <Avatar user={o.user} size={24} ring="var(--ink-3)" />
                    ) : o.kind === 'role' ? (
                      <span className="role-dot" />
                    ) : o.kind === 'todos' ? (
                      <UsersThree size={16} weight="bold" />
                    ) : (
                      <Broadcast size={16} weight="bold" />
                    )}
                  </span>
                  <span className="mention-main">
                    <b>{o.label}</b>
                    <small>{o.locked ?? o.sub}</small>
                  </span>
                  {o.locked ? <LockSimple size={14} weight="bold" className="mention-lock" /> : o.kind !== 'user' && <Faces ids={o.reach} />}
                </button>
              );
            })}
          </section>
        ))}
      </div>
      <footer className="mention-foot mono">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> escolher
        </span>
        <span>
          <kbd>Enter</kbd> marcar
        </span>
        <span>
          <kbd>Esc</kbd> fechar
        </span>
      </footer>
    </div>
  );
}

/** Quem a mensagem vai chamar de verdade (e o que não vai chamar, e por quê). */
export function useReach(serverId: ID | null | undefined, text: string) {
  const s = useStore(
    useShallow((st) => ({
      me: st.me,
      members: serverId ? st.members[serverId] : undefined,
      roles: serverId ? st.servers[serverId]?.roles : undefined,
      users: st.users,
      presence: st.presence,
      perms: myPerms(st, serverId),
    })),
  );
  return useMemo(() => {
    if (!serverId || !s.members || !text.includes('@')) return null;
    const roles: ServerRole[] = s.roles ?? [];
    const memberIds = Object.keys(s.members);
    const usernames = memberIds.map((id) => s.users[id]?.username).filter(Boolean) as string[];
    const parsed = parseMentions(encodeRoleMentions(text, roles, usernames));
    const canAll = hasPerm(s.perms, 'mentionAll');
    const who = new Set<ID>();
    const chips: { key: string; label: string; color?: string; count: number; locked?: boolean }[] = [];
    const add = (ids: ID[]) => ids.forEach((id) => id !== s.me?.id && who.add(id));

    if (parsed.everyone) {
      chips.push({ key: 'todos', label: '@todos', count: memberIds.length - 1, locked: !canAll });
      if (canAll) add(memberIds);
    }
    if (parsed.online) {
      const on = memberIds.filter((id) => (s.presence[id] ?? 'offline') !== 'offline');
      chips.push({ key: 'online', label: '@online', count: on.filter((id) => id !== s.me?.id).length, locked: !canAll });
      if (canAll) add(on);
    }
    for (const id of parsed.roles) {
      const r = roles.find((x) => x.id === id);
      if (!r) continue;
      const holders = memberIds.filter((m) => s.members![m]?.roles?.includes(id));
      const ok = r.mentionable || canAll;
      chips.push({ key: id, label: `@${r.name}`, color: r.color || undefined, count: holders.filter((m) => m !== s.me?.id).length, locked: !ok });
      if (ok) add(holders);
    }
    const byName = new Map(memberIds.map((id) => [s.users[id]?.username.toLowerCase(), id]));
    for (const name of parsed.usernames) {
      const id = byName.get(name);
      if (id) add([id]);
    }
    if (!who.size && !chips.some((c) => c.locked)) return null;
    return { ids: [...who], chips };
  }, [serverId, text, s]);
}

export function ReachStrip({ reach }: { reach: NonNullable<ReturnType<typeof useReach>> }) {
  const n = reach.ids.length;
  const locked = reach.chips.filter((c) => c.locked);
  return (
    <div className={`reach${n ? '' : ' is-dead'}`} aria-live="polite">
      <span className="reach-wave" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      {n > 0 ? (
        <span className="reach-text">
          vai chamar <b>{n === 1 ? '1 pessoa' : `${n} pessoas`}</b>
        </span>
      ) : (
        <span className="reach-text">não vai chamar ninguém</span>
      )}
      {n > 0 && <Faces ids={reach.ids} max={6} />}
      {reach.chips.map((c) => (
        <span
          key={c.key}
          className={`reach-chip mono${c.locked ? ' is-locked' : ''}`}
          style={c.color ? ({ '--rc': c.color } as CSSProperties) : undefined}
          title={c.locked ? (c.key === 'todos' || c.key === 'online' ? 'Seu cargo não deixa chamar todo mundo.' : 'Cargo fechado para marcação.') : undefined}
        >
          {c.locked && <LockSimple size={11} weight="bold" />}
          {c.label} <em>{c.count}</em>
        </span>
      ))}
      {locked.length > 0 && <span className="reach-why">{locked.length === 1 ? 'o cadeado não chama' : 'os cadeados não chamam'}</span>}
    </div>
  );
}
