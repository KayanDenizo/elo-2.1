// "Quem enxerga" de um canal: todo mundo, ou só quem tem certos cargos.
import { Check, LockSimple, UsersThree } from '@phosphor-icons/react';
import type { CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ID } from '../../../shared/protocol.ts';
import { canSeeChannel, hasPerm } from '../../../shared/perms.ts';
import { plural } from '../../lib/format.ts';
import { canI, roleIdsOf, rolesOf, serverCtx } from '../../lib/perms.ts';
import { openModal, useStore } from '../../lib/store.ts';

export function ChannelAccess({ serverId, value, onChange }: { serverId: ID; value: ID[] | null; onChange: (roles: ID[] | null) => void }) {
  const roles = useStore(useShallow((s) => rolesOf(s, serverId)));
  const members = useStore((s) => s.members[serverId]);
  const ctx = useStore(useShallow((s) => serverCtx(s, serverId)));
  const myRoles = useStore(useShallow((s) => (s.me ? roleIdsOf(s, serverId, s.me.id) : [])));
  const admin = useStore((s) => canI(s, serverId, 'admin'));
  const canManageRoles = useStore((s) => canI(s, serverId, 'manageRoles'));
  const closed = value !== null;
  const pickable = roles.filter((r) => !hasPerm(r.perms, 'admin'));
  const always = roles.filter((r) => hasPerm(r.perms, 'admin'));
  const seen = closed && ctx ? Object.values(members ?? {}).filter((m) => canSeeChannel(ctx, { roles: value }, m.userId, m.roles ?? [])).length : 0;
  // fechando pela primeira vez: já marca um cargo meu, para eu não me trancar do lado de fora
  const close = () => onChange(value ?? (admin ? [] : pickable.filter((r) => myRoles.includes(r.id)).map((r) => r.id).slice(0, 1)));
  const toggle = (id: ID) => onChange(value!.includes(id) ? value!.filter((x) => x !== id) : [...value!, id]);

  return (
    <fieldset className="access">
      <legend className="label">Quem enxerga</legend>
      <div className="access-kinds" role="radiogroup" aria-label="Quem enxerga o canal">
        <button type="button" role="radio" aria-checked={!closed} className={`access-kind${closed ? '' : ' is-on'}`} onClick={() => onChange(null)}>
          <UsersThree size={18} weight={closed ? 'bold' : 'fill'} /> Todo mundo
        </button>
        <button type="button" role="radio" aria-checked={closed} className={`access-kind${closed ? ' is-on' : ''}`} onClick={close}>
          <LockSimple size={18} weight={closed ? 'fill' : 'bold'} /> Só alguns cargos
        </button>
      </div>
      {closed && (
        <div className="access-roles">
          {pickable.length > 0 && (
            <ul>
              {pickable.map((r) => {
                const on = value.includes(r.id);
                const n = Object.values(members ?? {}).filter((m) => m.roles?.includes(r.id)).length;
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      className={`access-role${on ? ' is-on' : ''}`}
                      style={r.color ? ({ '--rc': r.color } as CSSProperties) : undefined}
                      onClick={() => toggle(r.id)}
                    >
                      <span className="access-check">{on && <Check size={12} weight="bold" />}</span>
                      <span className="role-dot" aria-hidden="true" />
                      <span className="grow">{r.name}</span>
                      <small>{n ? plural(n, 'pessoa', 'pessoas') : 'ninguém ainda'}</small>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {!pickable.length && (
            <p className="field-hint">
              Este servidor ainda não tem cargos para escolher.{' '}
              {canManageRoles && (
                <button type="button" className="link-btn" onClick={() => openModal({ kind: 'server-settings', serverId, tab: 'roles' })}>
                  Criar um cargo
                </button>
              )}
            </p>
          )}
          <p className="access-sum">
            {seen === 1 ? 'Só 1 pessoa vai enxergar.' : `${seen} pessoas vão enxergar.`} Para o resto, o canal não existe: não aparece nem o nome. O dono
            {always.length ? ` e quem tem ${always.map((r) => r.name).join(' ou ')} sempre enxergam.` : ' sempre enxerga.'}
          </p>
        </div>
      )}
    </fieldset>
  );
}
