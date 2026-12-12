// Aba "Cargos": a hierarquia (arrasta para subir e descer) e o editor do
// cargo escolhido. Tudo salva na hora; quem está acima de você fica trancado.
import { Check, Crown, DotsSixVertical, LockSimple, Plus, Trash, UsersThree, X } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { LIMITS, type ID, type ServerRole } from '../../../shared/protocol.ts';
import { ALL_PERMS, byHierarchy, cleanRoleName, DEFAULT_BASE_PERMS, PERM, PERM_GROUPS, ROLE_PRESETS, type PermKey } from '../../../shared/perms.ts';
import { createRole, deleteRole, reorderRoles, setBasePerms, setMemberHasRole, updateRole } from '../../lib/actions.ts';
import { useDevice } from '../../lib/device.ts';
import { fingerDrag } from '../../lib/fingerDrag.ts';
import { canEditRole, isAbove, memberRoles, myPerms, roleMemberIds, topFor } from '../../lib/perms.ts';
import { get, nameOf, toast, useStore } from '../../lib/store.ts';
import { Avatar, Button, Switch } from '../ui/index.tsx';

/** Cores dos cargos: fortes o bastante para ler o nome em cima do fundo escuro. */
const ROLE_COLORS = ['#E5484D', '#FF8A3D', '#FFB020', '#8BE04E', '#2FC48D', '#45D4C8', '#4C8DF6', '#8E7CFF', '#D66BFF', '#FF6FA8', '#B5BEB6'];

type Sel = 'owner' | 'base' | ID;

export function RolesEditor({ serverId, initialRole }: { serverId: ID; initialRole?: ID }) {
  const server = useStore((s) => s.servers[serverId]);
  const roles = useMemo(() => byHierarchy(server?.roles ?? []), [server?.roles]);
  const myTop = useStore((s) => (s.me ? topFor(s, serverId, s.me.id) : 0));
  const [sel, setSel] = useState<Sel>(initialRole ?? roles[roles.length - 1]?.id ?? 'base');
  // ordem local enquanto arrasta (o servidor confirma ao soltar)
  const [dragOrder, setDragOrder] = useState<ID[] | null>(null);
  const dragging = useRef<ID | null>(null);
  const touch = useDevice((s) => s.touch);

  // cargo apagado por outra pessoa: volta para "todos"
  useEffect(() => {
    if (sel !== 'owner' && sel !== 'base' && !roles.some((r) => r.id === sel)) setSel('base');
  }, [roles, sel]);

  const order = dragOrder ?? roles.map((r) => r.id);
  const byId = new Map(roles.map((r) => [r.id, r]));
  const shown = order.map((id) => byId.get(id)).filter(Boolean) as ServerRole[];
  const lockedCount = shown.filter((r) => r.position >= myTop).length;
  const canManage = useStore((s) => (myPerms(s, serverId) & (PERM.manageRoles | PERM.admin)) !== 0);

  const commit = (ids: ID[]) => {
    const same = ids.every((id, i) => id === roles[i]?.id);
    if (!same) reorderRoles(serverId, ids).catch((e) => toast(e.message, 'error'));
  };

  const moveTo = (id: ID, index: number) => {
    const ids = order.filter((x) => x !== id);
    const at = Math.max(lockedCount, Math.min(index, ids.length));
    ids.splice(at, 0, id);
    return ids;
  };

  const onDragStart = (e: DragEvent, id: ID) => {
    dragging.current = id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
    setDragOrder(roles.map((r) => r.id));
  };
  const onDragOver = (e: DragEvent, index: number) => {
    const id = dragging.current;
    if (!id) return;
    e.preventDefault();
    const next = moveTo(id, index);
    if (next.some((x, i) => x !== order[i])) setDragOrder(next);
  };
  const onDragEnd = () => {
    if (dragOrder) commit(dragOrder);
    dragging.current = null;
    setDragOrder(null);
  };
  // teclado: Alt + ↑/↓ sobe e desce o cargo selecionado
  const onRowKey = (e: KeyboardEvent, role: ServerRole, index: number) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    if (role.position >= myTop || !canManage) return;
    e.preventDefault();
    commit(moveTo(role.id, index + (e.key === 'ArrowUp' ? -1 : 1)));
  };

  if (!server) return null;
  const selected = sel !== 'owner' && sel !== 'base' ? byId.get(sel) : undefined;

  return (
    <div className="roles">
      <aside className="roles-ladder" aria-label="Hierarquia dos cargos">
        <p className="roles-ladder-hint label">
          mais alto <span aria-hidden="true">↑</span>
        </p>
        <button className={`ladder-row is-owner${sel === 'owner' ? ' is-sel' : ''}`} onClick={() => setSel('owner')}>
          <Crown size={15} weight="fill" className="ladder-crown" />
          <span className="ladder-name">Dono</span>
          <Signal level={1} max={1} />
        </button>
        <ol className="ladder-list">
          {shown.map((r, i) => {
            const locked = r.position >= myTop || !canManage;
            return (
              <li
                key={r.id}
                data-sort={r.id}
                className={`ladder-item${dragging.current === r.id ? ' is-dragging' : ''}`}
                onDragOver={(e) => onDragOver(e, i)}
                onDrop={(e) => e.preventDefault()}
              >
                <button
                  className={`ladder-row${sel === r.id ? ' is-sel' : ''}${locked ? ' is-locked' : ''}`}
                  style={r.color ? ({ '--rc': r.color } as CSSProperties) : undefined}
                  draggable={!locked && !touch}
                  onDragStart={(e) => onDragStart(e, r.id)}
                  onDragEnd={onDragEnd}
                  onClick={() => setSel(r.id)}
                  onKeyDown={(e) => onRowKey(e, r, i)}
                  aria-label={`${r.name}, ${i + 1}º na hierarquia${locked ? ', trancado' : ''}`}
                  title={locked ? 'No seu nível ou acima: só dá para ver.' : 'Arraste (ou Alt + ↑/↓) para mudar o lugar.'}
                >
                  {locked ? <LockSimple size={13} weight="bold" className="ladder-grip" /> : (
                    <span
                      className="ladder-grip"
                      data-own-drag
                      onPointerDown={(e) => {
                        if (e.pointerType !== 'touch') return;
                        dragging.current = r.id;
                        let next = order;
                        setDragOrder(order);
                        fingerDrag(e, '.roles-ladder', {
                          over: (id) => {
                            if (id === r.id) return;
                            next = moveTo(r.id, next.indexOf(id));
                            setDragOrder(next);
                          },
                          end: (drop) => {
                            dragging.current = null;
                            setDragOrder(null);
                            if (drop && next.some((x, k) => x !== order[k])) commit(next);
                          },
                        });
                      }}
                    >
                      <DotsSixVertical size={15} weight="bold" />
                    </span>
                  )}
                  <span className="role-dot" />
                  <span className="ladder-name">{r.name}</span>
                  <RoleCount serverId={serverId} roleId={r.id} />
                  <Signal level={shown.length - i} max={shown.length + 1} />
                </button>
              </li>
            );
          })}
        </ol>
        <button className={`ladder-row is-base${sel === 'base' ? ' is-sel' : ''}`} onClick={() => setSel('base')}>
          <UsersThree size={15} weight="bold" className="ladder-grip" />
          <span className="ladder-name">todos</span>
          <Signal level={0} max={1} />
        </button>
        <p className="roles-ladder-hint label">
          base <span aria-hidden="true">↓</span>
        </p>
        {canManage && <NewRole serverId={serverId} count={roles.length} onCreated={setSel} />}
      </aside>

      <section className="roles-panel">
        {sel === 'owner' ? (
          <OwnerPanel serverId={serverId} />
        ) : sel === 'base' ? (
          <BasePanel serverId={serverId} />
        ) : selected ? (
          <RolePanel key={selected.id} serverId={serverId} role={selected} index={order.indexOf(selected.id)} total={order.length} />
        ) : null}
      </section>
    </div>
  );
}

/** Tracinhos de sinal: quanto mais alto o cargo, mais barras acesas. */
function Signal({ level, max }: { level: number; max: number }) {
  const lit = max <= 1 ? (level ? 4 : 0) : Math.max(1, Math.round((level / max) * 4));
  return (
    <span className="signal" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <i key={i} className={i < lit ? 'is-lit' : ''} />
      ))}
    </span>
  );
}

function RoleCount({ serverId, roleId }: { serverId: ID; roleId: ID }) {
  const n = useStore((s) => roleMemberIds(s, serverId, roleId).length);
  return <span className="ladder-count mono">{n}</span>;
}

// ------------------------------------------------------- novo cargo -----
function NewRole({ serverId, count, onCreated }: { serverId: ID; count: number; onCreated: (id: ID) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const mine = useStore((s) => myPerms(s, serverId));
  const full = count >= LIMITS.rolesPerServer;
  const make = async (preset: (typeof ROLE_PRESETS)[number]) => {
    const names = new Set((get().servers[serverId]?.roles ?? []).map((r) => r.name.toLowerCase()));
    let name = preset.name;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = `${preset.name} ${n}`;
    setBusy(true);
    try {
      // só o que eu mesmo posso dar
      const role = await createRole(serverId, { name, color: preset.color, perms: preset.perms & mine });
      onCreated(role.id);
      setOpen(false);
    } catch (e: any) {
      toast(e.message, 'error');
    }
    setBusy(false);
  };
  return (
    <div className="new-role">
      <Button
        variant="quiet"
        size="sm"
        icon={<Plus size={14} weight="bold" />}
        onClick={() => setOpen((o) => !o)}
        disabled={full}
        aria-expanded={open}
        title={full ? `No máximo ${LIMITS.rolesPerServer} cargos.` : undefined}
      >
        Novo cargo
      </Button>
      {open && (
        <div className="new-role-pick" role="menu">
          {ROLE_PRESETS.map((p) => (
            <button
              key={p.key}
              role="menuitem"
              className="preset"
              disabled={busy}
              style={p.color ? ({ '--rc': p.color } as CSSProperties) : undefined}
              onClick={() => make(p)}
            >
              <span className="role-dot" />
              <span>
                <b>{p.key === 'blank' ? 'Do zero' : p.name}</b>
                <small>{p.hint}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------ painéis ---
function OwnerPanel({ serverId }: { serverId: ID }) {
  const owner = useStore((s) => s.users[s.servers[serverId]?.ownerId ?? '']);
  return (
    <div className="role-sheet">
      <header className="role-sheet-head is-owner">
        <Crown size={22} weight="fill" />
        <div>
          <h3>Dono</h3>
          <p>Fica acima de todos os cargos e pode tudo. Ninguém mexe no dono.</p>
        </div>
      </header>
      {owner && (
        <div className="role-holders">
          <span className="holder">
            <Avatar user={owner} size={22} />
            {nameOf(get(), owner.id, serverId)}
          </span>
        </div>
      )}
    </div>
  );
}

function BasePanel({ serverId }: { serverId: ID }) {
  const base = useStore((s) => s.servers[serverId]?.basePerms ?? DEFAULT_BASE_PERMS);
  const total = useStore((s) => Object.keys(s.members[serverId] ?? {}).length);
  const mine = useStore((s) => myPerms(s, serverId));
  const canManage = (mine & (PERM.manageRoles | PERM.admin)) !== 0;
  const toggle = (key: PermKey, on: boolean) => {
    const next = on ? base | PERM[key] : base & ~PERM[key];
    setBasePerms(serverId, next).catch((e) => toast(e.message, 'error'));
  };
  return (
    <div className="role-sheet">
      <header className="role-sheet-head">
        <span className="base-badge">
          <UsersThree size={18} weight="bold" />
        </span>
        <div>
          <h3>todos</h3>
          <p>
            O que as {total} pessoas do servidor podem, mesmo sem cargo nenhum. Cargo só <em>soma</em> em cima disso.
          </p>
        </div>
      </header>
      <PermBoard perms={base} mine={mine} readOnly={!canManage} onToggle={toggle} hideAdmin />
    </div>
  );
}

function RolePanel({ serverId, role, index, total }: { serverId: ID; role: ServerRole; index: number; total: number }) {
  const editable = useStore((s) => canEditRole(s, serverId, role));
  const mine = useStore((s) => myPerms(s, serverId));
  const [name, setName] = useState(role.name);
  const [custom, setCustom] = useState(false);
  useEffect(() => setName(role.name), [role.name]);

  const patch = (p: Parameters<typeof updateRole>[2]) => updateRole(serverId, role.id, p).catch((e) => toast(e.message, 'error'));
  const saveName = () => {
    const clean = cleanRoleName(name);
    if (!clean) return setName(role.name);
    if (clean !== role.name) {
      updateRole(serverId, role.id, { name: clean }).catch((e) => {
        toast(e.message, 'error');
        setName(role.name);
      });
    }
    setName(clean);
  };

  return (
    <div className="role-sheet" style={role.color ? ({ '--rc': role.color } as CSSProperties) : undefined}>
      <RolePreview serverId={serverId} role={{ ...role, name: cleanRoleName(name) || role.name }} />
      {!editable && (
        <p className="role-locked">
          <LockSimple size={14} weight="bold" /> Esse cargo está no seu nível ou acima. Dá para ver, mas não mexer.
        </p>
      )}
      <fieldset className="role-fields" disabled={!editable}>
        <div className="role-name-row">
          <label className="label" htmlFor={`rn-${role.id}`}>
            nome
          </label>
          <input
            id={`rn-${role.id}`}
            className="input role-name-input"
            value={name}
            maxLength={LIMITS.roleNameMax}
            onChange={(e) => setName(e.target.value.replace(/[@<>]/g, ''))}
            onBlur={saveName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
              if (e.key === 'Escape') {
                e.stopPropagation();
                setName(role.name);
              }
            }}
          />
          <span className="role-rank mono" title="Lugar na hierarquia">
            {index + 1}º de {total}
          </span>
        </div>
        <div className="role-colors" role="radiogroup" aria-label="Cor do cargo">
          <button
            role="radio"
            aria-checked={!role.color}
            aria-label="Sem cor"
            className={`swatch is-none${!role.color ? ' is-on' : ''}`}
            onClick={() => patch({ color: '' })}
          />
          {ROLE_COLORS.map((c) => (
            <button
              key={c}
              role="radio"
              aria-checked={role.color.toUpperCase() === c}
              aria-label={c}
              className={`swatch${role.color.toUpperCase() === c ? ' is-on' : ''}`}
              style={{ '--c': c } as CSSProperties}
              onClick={() => patch({ color: c })}
            />
          ))}
          <label className={`swatch is-custom${custom || (role.color && !ROLE_COLORS.includes(role.color.toUpperCase())) ? ' is-on' : ''}`} title="Outra cor">
            <input
              type="color"
              value={role.color || '#8BE04E'}
              onChange={(e) => {
                setCustom(true);
                patch({ color: e.target.value.toUpperCase() });
              }}
              aria-label="Escolher outra cor"
            />
          </label>
        </div>
        <div className="role-flags">
          <Switch
            checked={role.hoist}
            onChange={(v) => patch({ hoist: v })}
            disabled={!editable}
            label="Aparece separado na lista de membros"
            description="Quem tem o cargo ganha um grupo próprio, na ordem da hierarquia."
          />
          <Switch
            checked={role.mentionable}
            onChange={(v) => patch({ mentionable: v })}
            disabled={!editable}
            label={`Qualquer um pode chamar @${role.name}`}
            description="Desligado, só quem pode chamar todo mundo consegue marcar o cargo."
          />
        </div>
      </fieldset>
      <PermBoard
        perms={role.perms}
        mine={mine}
        readOnly={!editable}
        onToggle={(key, on) => {
          const next = on ? role.perms | PERM[key] : role.perms & ~PERM[key];
          patch({ perms: next });
        }}
      />
      <Holders serverId={serverId} role={role} editable={editable} />
      {editable && <DeleteRole role={role} />}
    </div>
  );
}

/** Apagar em dois cliques (sem sair da tela de cargos). */
function DeleteRole({ role }: { role: ServerRole }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <div className={`role-danger${armed ? ' is-armed' : ''}`}>
      {armed && <span className="role-danger-why">Quem tem o cargo perde ele. Não tem volta.</span>}
      <Button
        variant={armed ? 'danger' : 'quiet'}
        size="sm"
        className={armed ? '' : 'is-danger'}
        loading={busy}
        icon={<Trash size={14} weight="bold" />}
        onClick={() => {
          if (!armed) return setArmed(true);
          setBusy(true);
          deleteRole(role.id).catch((e) => {
            toast(e.message, 'error');
            setBusy(false);
          });
        }}
      >
        {armed ? `Apagar ${role.name} de vez` : 'Apagar cargo'}
      </Button>
    </div>
  );
}

/** Como o cargo aparece: no chat, na menção e na lista de membros. */
function RolePreview({ serverId, role }: { serverId: ID; role: ServerRole }) {
  const me = useStore((s) => s.me);
  const holder = useStore((s) => s.users[roleMemberIds(s, serverId, role.id)[0] ?? ''] ?? s.me);
  const c = role.color ? ({ '--rc': role.color } as CSSProperties) : undefined;
  if (!me) return null;
  return (
    <div className="role-preview" style={c} aria-label="Prévia">
      <div className="role-preview-msg">
        <Avatar user={holder} size={30} ring="var(--ink-1)" />
        <div>
          <p className="msg-head">
            <span className="msg-author" style={{ color: holder?.accent }}>
              {nameOf(get(), holder?.id, serverId)}
            </span>
            {role.color && <span className="msg-role">{role.name}</span>}
            <span className="msg-time mono">agora</span>
          </p>
          <p className="msg-text">
            bora jogar hoje? <span className={`md-mention is-role${role.color ? '' : ' is-plain'}`}>@{role.name}</span>
          </p>
        </div>
      </div>
      <span className="role-preview-tag label">prévia</span>
    </div>
  );
}

/** As permissões em grupos, com um medidor de quanto o cargo pode. */
function PermBoard({
  perms,
  mine,
  readOnly,
  onToggle,
  hideAdmin,
}: {
  perms: number;
  mine: number;
  readOnly: boolean;
  onToggle: (key: PermKey, on: boolean) => void;
  hideAdmin?: boolean;
}) {
  const admin = (perms & PERM.admin) !== 0;
  const keys = PERM_GROUPS.flatMap((g) => g.perms.map((p) => p.key)).filter((k) => !(hideAdmin && k === 'admin'));
  const lit = admin ? keys.length : keys.filter((k) => perms & PERM[k]).length;
  return (
    <div className={`perm-board${admin ? ' is-admin' : ''}`}>
      <div className="perm-meter" aria-label={`${lit} de ${keys.length} permissões`}>
        <span className="label">pode</span>
        <span className="perm-leds" aria-hidden="true">
          {keys.map((k, i) => (
            <i key={k} className={i < lit ? 'is-lit' : ''} />
          ))}
        </span>
        <span className="mono">
          {lit}/{keys.length}
        </span>
      </div>
      {PERM_GROUPS.map((g) => {
        const list = g.perms.filter((p) => !(hideAdmin && p.key === 'admin'));
        return (
          <div key={g.title} className="perm-group">
            <h4 className="label">{g.title}</h4>
            {list.map((p) => {
              const on = (perms & PERM[p.key]) !== 0;
              const implied = admin && p.key !== 'admin';
              // não dá para dar (nem tirar) o que você mesmo não tem
              const mineOk = (mine & PERM[p.key]) !== 0 || (mine & ALL_PERMS) === ALL_PERMS;
              return (
                <Switch
                  key={p.key}
                  checked={on || implied}
                  onChange={(v) => onToggle(p.key, v)}
                  disabled={readOnly || implied || !mineOk}
                  label={p.label}
                  description={
                    implied ? (
                      <>
                        <Check size={11} weight="bold" /> incluído no Administrador
                      </>
                    ) : !mineOk && !readOnly ? (
                      <>
                        <LockSimple size={11} weight="bold" /> você não tem essa, então não pode dar
                      </>
                    ) : (
                      p.hint
                    )
                  }
                />
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/** Quem tem o cargo: tira no X, põe pelo campo de busca. */
function Holders({ serverId, role, editable }: { serverId: ID; role: ServerRole; editable: boolean }) {
  const ids = useStore(useShallow((s) => roleMemberIds(s, serverId, role.id)));
  const users = useStore((s) => s.users);
  const removable = useStore(useShallow((s) => ids.map((id) => id === s.me?.id || isAbove(s, serverId, id))));
  const candidates = useStore(
    useShallow((s) =>
      Object.keys(s.members[serverId] ?? {}).filter((id) => !ids.includes(id) && (id === s.me?.id || isAbove(s, serverId, id))),
    ),
  );
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const found = candidates
    .map((id) => users[id])
    .filter((u) => u && (!q || nameOf(get(), u.id, serverId).toLowerCase().includes(q.toLowerCase()) || u.displayName.toLowerCase().includes(q.toLowerCase()) || u.username.includes(q.toLowerCase())))
    .slice(0, 6);
  const give = (userId: ID, has: boolean) => setMemberHasRole(serverId, userId, role.id, has).catch((e) => toast(e.message, 'error'));

  return (
    <div className="role-holders-box">
      <h4 className="label">
        quem tem <span className="mono">{ids.length}</span>
      </h4>
      <div className="role-holders">
        {ids.map((id, i) => (
          <span key={id} className="holder">
            <Avatar user={users[id]} size={22} />
            {nameOf(get(), id, serverId, '…')}
            {editable && removable[i] && (
              <button className="holder-x" onClick={() => give(id, false)} aria-label={`Tirar o cargo de ${nameOf(get(), id, serverId)}`}>
                <X size={11} weight="bold" />
              </button>
            )}
          </span>
        ))}
        {editable && (
          <span className="holder-add">
            <input
              className="input"
              placeholder="+ dar para…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onFocus={() => setOpen(true)}
              onBlur={() => setTimeout(() => setOpen(false), 120)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && found[0]) {
                  give(found[0].id, true);
                  setQ('');
                }
              }}
              aria-label={`Dar o cargo ${role.name} para alguém`}
            />
            {open && found.length > 0 && (
              <span className="holder-pick" role="listbox">
                {found.map((u) => (
                  <button
                    key={u.id}
                    role="option"
                    aria-selected={false}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      give(u.id, true);
                      setQ('');
                    }}
                  >
                    <Avatar user={u} size={20} />
                    {nameOf(get(), u.id, serverId)}
                    <small className="mono">@{u.username}</small>
                  </button>
                ))}
              </span>
            )}
          </span>
        )}
        {!ids.length && !editable && <span className="field-hint">Ninguém tem esse cargo.</span>}
      </div>
    </div>
  );
}

/** Os cargos de alguém como fichinhas: tira no X, dá no "+". */
export function MemberRoleChips({ serverId, userId, empty }: { serverId: ID; userId: ID; empty?: ReactNode }) {
  const roles = useStore(useShallow((s) => memberRoles(s, serverId, userId)));
  // cargos que eu posso dar para essa pessoa (ela está abaixo de mim, ou sou eu)
  const givable = useStore(
    useShallow((s) =>
      userId === s.me?.id || isAbove(s, serverId, userId)
        ? byHierarchy(s.servers[serverId]?.roles ?? []).filter((r) => canEditRole(s, serverId, r))
        : [],
    ),
  );
  const [adding, setAdding] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!adding) return;
    const off = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setAdding(false);
    window.addEventListener('pointerdown', off, true);
    return () => window.removeEventListener('pointerdown', off, true);
  }, [adding]);
  const give = (roleId: ID, has: boolean) => setMemberHasRole(serverId, userId, roleId, has).catch((err) => toast(err.message, 'error'));
  const missing = givable.filter((r) => !roles.some((x) => x.id === r.id));
  if (!roles.length && !missing.length) return <>{empty ?? null}</>;
  return (
    <span className="role-chips">
      {roles.map((r) => (
        <span key={r.id} className="role-chip-c" style={r.color ? ({ '--rc': r.color } as CSSProperties) : undefined}>
          <span className="role-dot" />
          {r.name}
          {givable.some((g) => g.id === r.id) && (
            <button onClick={() => give(r.id, false)} aria-label={`Tirar o cargo ${r.name}`}>
              <X size={10} weight="bold" />
            </button>
          )}
        </span>
      ))}
      {missing.length > 0 && (
        <span className="role-add" ref={box}>
          <button className="role-chip-c is-add" onClick={() => setAdding((a) => !a)} aria-expanded={adding} aria-label="Dar um cargo">
            <Plus size={11} weight="bold" />
            {roles.length ? '' : 'cargo'}
          </button>
          {adding && (
            <span className="role-add-pick" role="menu">
              {missing.map((r) => (
                <button
                  key={r.id}
                  role="menuitem"
                  style={r.color ? ({ '--rc': r.color } as CSSProperties) : undefined}
                  onClick={() => {
                    give(r.id, true);
                    setAdding(false);
                  }}
                >
                  <span className="role-dot" />
                  {r.name}
                </button>
              ))}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
