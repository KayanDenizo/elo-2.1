// O painel do modo RPG, ao lado do chat e da mesa (no lugar dos membros):
// o grupo inteiro com as barras ao vivo, e a ficha aberta de um personagem.
//
// A ficha tem dois jeitos: JOGANDO (clicar num atributo, perícia ou ação
// rola; as barras têm − e +) e EDITANDO (os números viram campos). O dono
// mexe na dele enquanto não estiver travada; o mestre mexe em todas.
import {
  ArrowLeft,
  CaretRight,
  DiceFive,
  DownloadSimple,
  Eye,
  EyeSlash,
  LockSimple,
  LockSimpleOpen,
  Moon,
  PencilSimple,
  Plus,
  Trash,
  UploadSimple,
  UserCircle,
  X,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { ID } from '../../../shared/protocol.ts';
import {
  actionsOf,
  barOf,
  BAR_COLORS,
  fold,
  inkOn,
  RPG,
  skillOf,
  statOf,
  type RpgAction,
  type RpgRoll,
  type RpgSheet,
  type RpgTemplate,
} from '../../../shared/rpg.ts';
import { pickImage } from '../../lib/image.ts';
import { uploadImage } from '../../lib/actions.ts';
import {
  changeBar,
  closeRpgSide,
  createSheet,
  deleteSheet,
  isGm,
  loadRpg,
  openRpgSide,
  restGroup,
  rpgOf,
  rpgRoll,
  saveSheet,
  sheetList,
  useRpg,
  type RollWhat,
} from '../../lib/rpg.ts';
import { get, nameOf, openModal, toast, useStore } from '../../lib/store.ts';
import { closePins } from '../chat/Pins.tsx';
import { closeSearch } from '../chat/Search.tsx';
import { IconButton } from '../ui/index.tsx';
import { RpgDie } from './RpgRollCard.tsx';
import { ActionsEditor, downloadJson, pickJson } from './RpgSettings.tsx';
import { Sigil } from './RpgAtmosphere.tsx';

/** Abre o grupo (ou fecha, se já está aberto aqui). */
export function toggleRpgSide(serverId: ID) {
  const side = useRpg.getState().side;
  if (side?.serverId === serverId) return closeRpgSide();
  closeSearch();
  closePins();
  openRpgSide(serverId);
}

/** O painel está aberto para o servidor que está na tela? */
export function useRpgSideHere() {
  const side = useRpg((st) => st.side?.serverId ?? null);
  const here = useStore((s) => (s.view.kind === 'server' && rpgOf(s, s.view.serverId)?.on ? s.view.serverId : null));
  return Boolean(side && side === here);
}

export function RpgSideButton({ serverId }: { serverId: ID }) {
  const on = useRpg((st) => st.side?.serverId === serverId);
  return (
    <IconButton label={on ? 'Fechar as fichas' : 'Fichas do grupo'} active={on} tipSide="bottom" onClick={() => toggleRpgSide(serverId)}>
      <UserCircle size={20} weight={on ? 'fill' : 'bold'} />
    </IconButton>
  );
}

export function RpgSidePanel() {
  const side = useRpg((st) => st.side);
  useEffect(() => {
    if (side) void loadRpg(side.serverId);
  }, [side?.serverId]);
  if (!side) return null;
  return (
    <aside className="search-panel rpg-side" aria-label={side.sheetId ? 'Ficha' : 'Fichas do grupo'}>
      {side.sheetId ? <SheetView key={side.sheetId} serverId={side.serverId} sheetId={side.sheetId} /> : <PartyView serverId={side.serverId} />}
    </aside>
  );
}

// ================================================================ o grupo ==
function PartyView({ serverId }: { serverId: ID }) {
  const data = useRpg((st) => st.data[serverId]);
  const cfg = useStore((s) => rpgOf(s, serverId));
  const gm = useStore((s) => isGm(s, serverId));
  const me = useStore((s) => s.me?.id);
  const list = useMemo(() => (data ? sheetList(data) : []), [data]);
  const players = list.filter((s) => !s.hidden && s.ownerId);
  const npcs = list.filter((s) => s.hidden || !s.ownerId);
  const mine = list.filter((s) => s.ownerId === me).length;
  const canCreate = gm || mine < RPG.sheetsPerPlayer;
  if (!cfg) return null;

  const create = async () => {
    const sheet = await createSheet(serverId, { name: gm && mine ? 'Personagem do mestre' : 'Novo personagem', color: BAR_COLORS[list.length % BAR_COLORS.length], ...(gm && mine ? { ownerId: null } : {}) });
    if (sheet) {
      openRpgSide(serverId, sheet.id);
      useRpg.setState({ editing: sheet.id });
    }
  };
  const importIt = async () => {
    const raw = await pickJson();
    if (!raw) return;
    const body = sheetFromFile(raw, cfg.template);
    if (!body) return toast('Esse arquivo não tem uma ficha da Sintonia.', 'error');
    const sheet = await createSheet(serverId, body);
    if (sheet) {
      const left = leftOut(raw, cfg.template);
      toast(
        left.length
          ? `Ficha de ${sheet.name} importada, mas ${left.length} ${left.length === 1 ? 'campo não existe' : 'campos não existem'} no modelo deste servidor (${left.slice(0, 3).join(', ')}${left.length > 3 ? '…' : ''}). O mestre pode usar o "Modelo padrão" nas configurações do RPG.`
          : `Ficha de ${sheet.name} importada.`,
        left.length ? 'info' : 'ok',
      );
      openRpgSide(serverId, sheet.id);
    }
  };

  return (
    <>
      <header className="sr-head rpg-head">
        <Sigil size={22} className="rpg-head-sigil" />
        <span className="rpg-head-title">
          <b>{cfg.title || 'Fichas'}</b>
          <small className="mono">{cfg.template.name || 'modo RPG'}</small>
        </span>
        <button type="button" className="sr-x" onClick={closeRpgSide} aria-label="Fechar as fichas">
          <X size={16} weight="bold" />
        </button>
      </header>
      <div className="rpg-tools">
        {canCreate && (
          <button className="rpg-tool" onClick={create}>
            <Plus size={14} weight="bold" />
            {gm && mine ? 'Nova ficha' : mine ? 'Outra ficha' : 'Criar minha ficha'}
          </button>
        )}
        {gm && (
          <button className="rpg-tool" onClick={() => void restGroup(serverId)} data-tip="Cada barra volta como o modelo manda">
            <Moon size={14} weight="bold" />
            Descanso
          </button>
        )}
        {canCreate && (
          <button className="rpg-tool is-icon" onClick={importIt} aria-label="Importar ficha" data-tip="Importar ficha (.json)">
            <UploadSimple size={14} weight="bold" />
          </button>
        )}
      </div>
      <div className="sr-body rpg-body">
        {!data?.loaded ? (
          <div className="sr-empty">
            <p>Abrindo as fichas…</p>
          </div>
        ) : !list.length ? (
          <div className="sr-empty rpg-empty">
            <p>
              <b>Ninguém tem ficha ainda.</b>
            </p>
            <p>Crie a sua: ela segue o modelo que o mestre montou, e as ações já gastam e rolam sozinhas.</p>
          </div>
        ) : (
          <>
            <Legend label="O grupo" count={players.length} />
            <ol className="rpg-cards">
              {players.map((s) => (
                <SheetCard key={s.id} sheet={s} template={cfg.template} serverId={serverId} />
              ))}
            </ol>
            {npcs.length > 0 && (
              <>
                <Legend label={gm ? 'Do mestre' : 'Outros'} count={npcs.length} />
                <ol className="rpg-cards">
                  {npcs.map((s) => (
                    <SheetCard key={s.id} sheet={s} template={cfg.template} serverId={serverId} />
                  ))}
                </ol>
              </>
            )}
          </>
        )}
      </div>
      <QuickRoll serverId={serverId} />
    </>
  );
}

function Legend({ label, count }: { label: string; count: number }) {
  return (
    <div className="sr-count rpg-legend">
      <span className="label">{label}</span>
      <i />
      <span className="mono">{count}</span>
    </div>
  );
}

export function Portrait({ sheet, size = 40 }: { sheet: Pick<RpgSheet, 'name' | 'color' | 'portrait'>; size?: number }) {
  const style = { '--who': sheet.color, '--who-ink': inkOn(sheet.color), width: size, height: size } as CSSProperties;
  return (
    <span className="rpg-portrait" style={style} aria-hidden="true">
      {sheet.portrait ? <img src={sheet.portrait.url} alt="" draggable={false} /> : <b style={{ fontSize: size * 0.42 }}>{initials(sheet.name)}</b>}
    </span>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

function SheetCard({ sheet, template, serverId }: { sheet: RpgSheet; template: RpgTemplate; serverId: ID }) {
  const owner = useStore((s) => (sheet.ownerId ? nameOf(s, sheet.ownerId, serverId) : null));
  return (
    <li>
      <button className={`rpg-card${sheet.hidden ? ' is-hidden' : ''}`} style={{ '--who': sheet.color } as CSSProperties} onClick={() => openRpgSide(serverId, sheet.id)}>
        <Portrait sheet={sheet} />
        <span className="rpg-card-main">
          <span className="rpg-card-name">
            <b>{sheet.name}</b>
            {sheet.hidden && <EyeSlash size={12} weight="bold" aria-label="escondida" />}
            {sheet.locked && <LockSimple size={11} weight="fill" aria-label="travada" />}
          </span>
          <small>{owner ?? 'do mestre'}</small>
          <span className="rpg-minibars">
            {template.bars.map((b) => {
              const v = barOf(sheet, b);
              return (
                <span key={b.id} className="rpg-minibar" style={{ '--bar': b.color, '--fill': `${v.max ? Math.max(0, Math.min(1, v.cur / v.max)) * 100 : 0}%` } as CSSProperties} data-tip={`${b.name} ${v.cur}/${v.max}`}>
                  <i />
                </span>
              );
            })}
          </span>
          {sheet.conditions.length > 0 && (
            <span className="rpg-conds is-mini">
              {sheet.conditions.slice(0, 3).map((c) => (
                <span key={c}>{c}</span>
              ))}
              {sheet.conditions.length > 3 && <span>+{sheet.conditions.length - 3}</span>}
            </span>
          )}
        </span>
        <CaretRight size={14} weight="bold" className="rpg-card-go" />
      </button>
    </li>
  );
}

/** Rolar qualquer coisa ("2d6+3", "d20+FOR") sem sair do painel. */
function QuickRoll({ serverId }: { serverId: ID }) {
  const [text, setText] = useState('');
  const me = useStore((s) => s.me?.id);
  const data = useRpg((st) => st.data[serverId]);
  const mine = useMemo(() => (data ? Object.values(data.sheets).filter((s) => s.ownerId === me).sort((a, b) => b.updatedAt - a.updatedAt)[0] : null), [data, me]);
  const submit = async () => {
    const t = text.trim();
    if (!t) return;
    const m = /^(\S+)\s*(.*)$/.exec(t)!;
    const r = await rpgRoll(serverId, { kind: 'formula', formula: m[1]!, label: m[2] }, mine?.id ?? null);
    if (r) setText('');
  };
  return (
    <form
      className="rpg-quick"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <DiceFive size={16} weight="bold" className="rpg-quick-icon" />
      <input className="mono" value={text} maxLength={RPG.formulaMax + RPG.labelMax} placeholder="1d20+FOR ataque" onChange={(e) => setText(e.target.value)} aria-label="Rolar dados" />
      <button type="submit" disabled={!text.trim()}>
        Rolar
      </button>
    </form>
  );
}

// =============================================================== a ficha ===
function SheetView({ serverId, sheetId }: { serverId: ID; sheetId: ID }) {
  const sheet = useRpg((st) => st.data[serverId]?.sheets[sheetId]);
  const cfg = useStore((s) => rpgOf(s, serverId));
  const gm = useStore((s) => isGm(s, serverId));
  const me = useStore((s) => s.me?.id);
  const editing = useRpg((st) => st.editing === sheetId);
  const owner = useStore((s) => (sheet?.ownerId ? nameOf(s, sheet.ownerId, serverId) : null));
  const [last, setLast] = useState<RpgRoll | null>(null);
  const [secret, setSecret] = useState(false);
  if (!sheet || !cfg) {
    return (
      <div className="sr-empty">
        <p>Essa ficha não está mais aqui.</p>
        <button className="link-btn" onClick={() => openRpgSide(serverId)}>
          Voltar ao grupo
        </button>
      </div>
    );
  }
  const t = cfg.template;
  const mine = sheet.ownerId === me;
  const canEdit = gm || (mine && !sheet.locked);
  const canUse = gm || mine;
  const setEditing = (on: boolean) => useRpg.setState({ editing: on ? sheetId : null });

  const roll = async (what: RollWhat) => {
    if (!canUse) return;
    const r = await rpgRoll(serverId, what, sheet.id, { secret: gm && secret });
    if (r) setLast(r.roll);
  };
  const save = (body: Record<string, unknown>) => saveSheet(sheet.id, body);

  const changePortrait = async () => {
    const file = await pickImage();
    if (!file) return;
    try {
      const up = await uploadImage(file);
      await save({ portrait: up.id });
    } catch (err: any) {
      toast(err.message || 'Não deu para trocar a foto.', 'error');
    }
  };

  return (
    <>
      <header className="sr-head rpg-head is-sheet">
        <button type="button" className="sr-x" onClick={() => openRpgSide(serverId)} aria-label="Voltar ao grupo">
          <ArrowLeft size={16} weight="bold" />
        </button>
        <span className="grow" />
        {canEdit && (
          <IconButton label={editing ? 'Pronto' : 'Editar ficha'} active={editing} tipSide="bottom" onClick={() => setEditing(!editing)}>
            <PencilSimple size={17} weight="bold" />
          </IconButton>
        )}
        {gm && (
          <>
            <IconButton label={sheet.hidden ? 'Mostrar para o grupo' : 'Esconder do grupo'} active={sheet.hidden} tipSide="bottom" onClick={() => void save({ hidden: !sheet.hidden })}>
              {sheet.hidden ? <EyeSlash size={17} weight="bold" /> : <Eye size={17} weight="bold" />}
            </IconButton>
            <IconButton label={sheet.locked ? 'Destravar (o dono volta a mexer)' : 'Travar (só o mestre mexe nos números)'} active={sheet.locked} tipSide="bottom" onClick={() => void save({ locked: !sheet.locked })}>
              {sheet.locked ? <LockSimple size={17} weight="fill" /> : <LockSimpleOpen size={17} weight="bold" />}
            </IconButton>
          </>
        )}
        <IconButton label="Exportar ficha" tipSide="bottom" onClick={() => downloadJson(`ficha-${fold(sheet.name) || 'personagem'}.json`, sheetToFile(sheet, t))}>
          <DownloadSimple size={17} weight="bold" />
        </IconButton>
        {(gm || mine) && (
          <IconButton
            label="Apagar ficha"
            danger
            tipSide="bottom"
            onClick={() =>
              openModal({
                kind: 'confirm',
                title: `Apagar a ficha de ${sheet.name}?`,
                body: 'A ficha some para todo mundo, e a peça dela sai da mesa. Exporte antes se quiser guardar.',
                confirm: 'Apagar ficha',
                danger: true,
                onConfirm: () => deleteSheet(sheet),
              })
            }
          >
            <Trash size={17} weight="bold" />
          </IconButton>
        )}
      </header>

      <div className="sr-body rpg-body rpg-sheet" style={{ '--who': sheet.color } as CSSProperties}>
        <section className="rpg-id">
          <button className="rpg-id-pic" onClick={canEdit ? changePortrait : undefined} disabled={!canEdit} aria-label={canEdit ? 'Trocar a foto' : undefined}>
            <Portrait sheet={sheet} size={68} />
            {canEdit && <span className="rpg-id-pic-edit">foto</span>}
          </button>
          <div className="rpg-id-text">
            {editing ? (
              <input
                className="rpg-name-input"
                defaultValue={sheet.name}
                maxLength={RPG.nameMax}
                aria-label="Nome do personagem"
                onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== sheet.name && void save({ name: e.target.value.trim() })}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
            ) : (
              <h2 className="rpg-name">{sheet.name}</h2>
            )}
            <p className="rpg-owner">
              {owner ? `de ${owner}` : 'personagem do mestre'}
              {sheet.hidden && <span className="rpg-flag">escondida</span>}
              {sheet.locked && <span className="rpg-flag">travada</span>}
            </p>
            {editing && gm && <OwnerPick sheet={sheet} serverId={serverId} />}
            {editing && (
              <span className="rpg-colors" role="radiogroup" aria-label="Cor do personagem">
                {BAR_COLORS.map((c) => (
                  <button key={c} role="radio" aria-checked={sheet.color === c} className={sheet.color === c ? 'is-on' : ''} style={{ background: c }} onClick={() => void save({ color: c })} aria-label={c} />
                ))}
              </span>
            )}
          </div>
        </section>

        <InfoFields sheet={sheet} template={t} editing={editing} onSave={(id, value) => void save({ info: { [id]: value } })} />

        {gm && (
          <label className="rpg-secret">
            <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} />
            <span>Rolar escondido (só você vê o resultado)</span>
          </label>
        )}
        {last && <LastRoll roll={last} onClose={() => setLast(null)} />}

        <section className="rpg-bars">
          {t.bars.map((b) => (
            <BarRow key={b.id} sheet={sheet} barId={b.id} name={b.name} color={b.color} canEdit={canEdit} editing={editing} />
          ))}
        </section>

        {t.stats.length > 0 && (
          <section className="rpg-block">
            <Legend label="Atributos" count={t.stats.length} />
            <div className="rpg-stats">
              {t.stats.map((s) => {
                const v = statOf(sheet, s);
                return editing ? (
                  <label key={s.id} className="rpg-stat is-edit">
                    <span className="mono">{s.short}</span>
                    <NumInput value={v} min={RPG.statMin} max={RPG.statMax} onCommit={(n) => void save({ stats: { [s.id]: n } })} label={s.name} />
                    <small>{s.name}</small>
                  </label>
                ) : (
                  <button key={s.id} className="rpg-stat" disabled={!canUse} onClick={() => void roll({ kind: 'stat', id: s.id })} data-tip={canUse ? `Testar ${s.name}` : s.name}>
                    <span className="mono">{s.short}</span>
                    <b>{v}</b>
                    <small>{s.name}</small>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {t.skills.length > 0 && (
          <section className="rpg-block">
            <Legend label="Perícias" count={t.skills.length} />
            {skillGroups(t).map((g) => (
              <div key={g.key} className="rpg-skill-group">
                {g.title && <h4 className="rpg-skill-head">{g.title}</h4>}
                <ul className="rpg-skills">
                  {g.skills.map((s) => {
                    const bonus = skillOf(sheet, s);
                    const stat = t.stats.find((x) => x.id === s.stat);
                    return (
                      <li key={s.id}>
                        {editing ? (
                          <label className="rpg-skill is-edit">
                            <span>{s.name}</span>
                            <NumInput value={bonus} min={RPG.statMin} max={RPG.statMax} onCommit={(n) => void save({ skills: { [s.id]: n } })} label={`Bônus de ${s.name}`} />
                          </label>
                        ) : (
                          <button className={`rpg-skill${bonus ? ' has-bonus' : ''}`} disabled={!canUse} onClick={() => void roll({ kind: 'skill', id: s.id })}>
                            <span>{s.name}</span>
                            {stat && !g.title && <small className="mono">{stat.short}</small>}
                            <b className="mono">{bonus >= 0 ? `+${bonus}` : `−${Math.abs(bonus)}`}</b>
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>
        )}

        <section className="rpg-block">
          <Legend label="Ações" count={t.actions.length + sheet.actions.length} />
          <ul className="rpg-actions">
            {actionsOf(t, sheet).map((a) => (
              <ActionButton key={a.id} action={a} sheet={sheet} template={t} disabled={!canUse} own={sheet.actions.includes(a)} onUse={() => void roll({ kind: 'action', id: a.id })} />
            ))}
          </ul>
          {editing && <OwnActions sheet={sheet} template={t} />}
        </section>

        <section className="rpg-block">
          <Legend label="Condições" count={sheet.conditions.length} />
          <Conditions sheet={sheet} canEdit={canEdit} />
        </section>

        <section className="rpg-block">
          <Legend label="Anotações" count={sheet.notes.length} />
          {canEdit ? (
            <textarea
              className="rpg-notes"
              defaultValue={sheet.notes}
              key={sheet.notes}
              maxLength={RPG.noteMax}
              rows={5}
              placeholder="Inventário, história, segredos…"
              onBlur={(e) => e.target.value !== sheet.notes && void save({ notes: e.target.value })}
            />
          ) : (
            <p className="rpg-notes is-read">{sheet.notes || 'Nada anotado.'}</p>
          )}
        </section>
      </div>
    </>
  );
}

/** As perícias em blocos, um por atributo (como na ficha de papel). Com um atributo só, fica uma lista. */
function skillGroups(t: RpgTemplate) {
  const groups = t.stats
    .map((st) => ({ key: st.id, title: st.name, skills: t.skills.filter((s) => s.stat === st.id) }))
    .filter((g) => g.skills.length);
  const loose = t.skills.filter((s) => !s.stat || !t.stats.some((st) => st.id === s.stat));
  if (loose.length) groups.push({ key: '_', title: 'Outras', skills: loose });
  if (groups.length < 2) return [{ key: 'all', title: '', skills: t.skills }];
  return groups;
}

/** Os campos de texto do topo: Jogador, Idade, Classe, Origem… */
function InfoFields({ sheet, template, editing, onSave }: { sheet: RpgSheet; template: RpgTemplate; editing: boolean; onSave: (id: string, value: string) => void }) {
  const fields = template.info ?? [];
  const filled = fields.filter((f) => sheet.info?.[f.id]);
  if (!fields.length || (!editing && !filled.length)) return null;
  return (
    <dl className={`rpg-info${editing ? ' is-edit' : ''}`}>
      {(editing ? fields : filled).map((f) => {
        const value = sheet.info?.[f.id] ?? '';
        return (
          <div key={f.id}>
            <dt>{f.name}</dt>
            <dd>
              {editing ? (
                <input
                  className="rpg-info-input"
                  defaultValue={value}
                  key={value}
                  maxLength={RPG.infoMax}
                  aria-label={f.name}
                  onBlur={(e) => e.target.value.trim() !== value && onSave(f.id, e.target.value.trim())}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                />
              ) : (
                value
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function LastRoll({ roll, onClose }: { roll: RpgRoll; onClose: () => void }) {
  return (
    <div className={`rpg-last${roll.crit ? ` is-crit-${roll.crit}` : ''}`} role="status">
      <span className="rpg-last-label">{roll.label || roll.ask}</span>
      {roll.ask && (
        <span className="rpg-last-dice">
          {roll.groups.slice(0, 2).flatMap((g, gi) => g.rolls.slice(0, 6).map((v, i) => <RpgDie key={`${gi}${i}`} value={v} sides={g.sides} kept={g.kept[i]} />))}
        </span>
      )}
      <b>{roll.ask ? roll.total : '✓'}</b>
      <button className="rpg-last-x" onClick={onClose} aria-label="Fechar">
        <X size={12} weight="bold" />
      </button>
    </div>
  );
}

function OwnerPick({ sheet, serverId }: { sheet: RpgSheet; serverId: ID }) {
  const members = useStore((s) => s.members[serverId]);
  const names = useMemo(() => {
    const s = get();
    return Object.keys(members ?? {})
      .map((id) => ({ id, name: nameOf(s, id, serverId) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [members, serverId]);
  return (
    <select className="select rpg-owner-pick" value={sheet.ownerId ?? ''} onChange={(e) => void saveSheet(sheet.id, { ownerId: e.target.value || null })} aria-label="Dono da ficha">
      <option value="">Personagem do mestre</option>
      {names.map((m) => (
        <option key={m.id} value={m.id}>
          Ficha de {m.name}
        </option>
      ))}
    </select>
  );
}

/** Número que só salva ao sair do campo (ou Enter). */
function NumInput({ value, min, max, onCommit, label }: { value: number; min: number; max: number; onCommit: (n: number) => void; label: string }) {
  return (
    <input
      className="rpg-num mono"
      type="number"
      defaultValue={value}
      key={value}
      min={min}
      max={max}
      aria-label={label}
      onBlur={(e) => {
        const n = Math.max(min, Math.min(max, Math.round(Number(e.target.value) || 0)));
        if (n !== value) onCommit(n);
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

/**
 * Uma barra: o número, a régua em casas e os controles. No campo dá para
 * escrever "-5" (dano), "+3" (cura), "12" (põe 12) ou "/20" (muda o máximo).
 */
function BarRow({ sheet, barId, name, color, canEdit, editing }: { sheet: RpgSheet; barId: string; name: string; color: string; canEdit: boolean; editing: boolean }) {
  const cfg = useStore((s) => rpgOf(s, sheet.serverId));
  const bar = cfg?.template.bars.find((b) => b.id === barId);
  const [typed, setTyped] = useState('');
  if (!bar) return null;
  const v = barOf(sheet, bar);
  const pct = v.max ? Math.max(0, Math.min(1, v.cur / v.max)) : 0;
  const cells = Math.min(v.max, 30);
  const apply = () => {
    const t = typed.trim().replace('−', '-');
    setTyped('');
    if (!t) return;
    const max = /^\/\s*(\d+)$/.exec(t);
    if (max) return void changeBar(sheet, barId, { max: Number(max[1]) });
    const delta = /^([+-])\s*(\d+)$/.exec(t);
    if (delta) return void changeBar(sheet, barId, { delta: (delta[1] === '-' ? -1 : 1) * Number(delta[2]) });
    if (/^\d+$/.test(t)) return void changeBar(sheet, barId, { cur: Number(t) });
    toast('Escreva -5 (tira), +3 (soma), 12 (põe) ou /20 (muda o máximo).', 'info');
  };
  return (
    <div className={`rpg-bar${pct === 0 ? ' is-empty' : ''}${pct <= 0.25 && pct > 0 ? ' is-low' : ''}`} style={{ '--bar': color, '--bar-ink': inkOn(color) } as CSSProperties}>
      <div className="rpg-bar-top">
        <span className="rpg-bar-name">{name}</span>
        <span className="rpg-bar-num mono">
          <b>{v.cur}</b>/{v.max}
        </span>
      </div>
      <div className="rpg-bar-track" role="meter" aria-valuemin={0} aria-valuemax={v.max} aria-valuenow={v.cur} aria-label={name}>
        <i style={{ width: `${pct * 100}%` }} />
        {cells > 1 && cells <= 30 && <span className="rpg-bar-cells" style={{ '--n': cells } as CSSProperties} />}
      </div>
      {canEdit && (
        <div className="rpg-bar-ctl">
          <button onClick={() => void changeBar(sheet, barId, { delta: -1 })} aria-label={`Tirar 1 de ${name}`}>
            −
          </button>
          <button onClick={() => void changeBar(sheet, barId, { delta: 1 })} aria-label={`Somar 1 em ${name}`}>
            +
          </button>
          <input
            className="mono"
            value={typed}
            placeholder={editing ? '/máx' : '−5 · +3 · 12'}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && apply()}
            onBlur={apply}
            aria-label={`Mudar ${name}: -5 tira, +3 soma, 12 põe, /20 muda o máximo`}
          />
        </div>
      )}
    </div>
  );
}

function ActionButton({ action, sheet, template, disabled, own, onUse }: { action: RpgAction; sheet: RpgSheet; template: RpgTemplate; disabled: boolean; own: boolean; onUse: () => void }) {
  const short = action.costs.some((c) => {
    const b = template.bars.find((x) => x.id === c.bar);
    return b && barOf(sheet, b).cur < c.amount;
  });
  return (
    <li>
      <button className={`rpg-action${short ? ' is-short' : ''}${own ? ' is-own' : ''}${action.note ? ' has-note' : ''}`} disabled={disabled} onClick={onUse}>
        <span className="rpg-action-name">{action.name}</span>
        {action.roll && <small className="mono">{action.roll.replace(/[{}]/g, '')}</small>}
        {action.note && <span className="rpg-action-note">{action.note}</span>}
        <span className="rpg-action-costs">
          {action.costs.map((c, i) => {
            const b = template.bars.find((x) => x.id === c.bar);
            return b && c.amount ? (
              <span key={i} style={{ '--bar': b.color } as CSSProperties}>
                <i />
                {c.amount} {b.name}
              </span>
            ) : null;
          })}
        </span>
      </button>
    </li>
  );
}

function OwnActions({ sheet, template }: { sheet: RpgSheet; template: RpgTemplate }) {
  const [draft, setDraft] = useState(sheet.actions);
  const dirty = JSON.stringify(draft) !== JSON.stringify(sheet.actions);
  return (
    <div className="rpg-own">
      <p className="field-hint">Ações só deste personagem (poderes, magias, golpes especiais). As do modelo continuam valendo.</p>
      <ActionsEditor actions={draft} bars={template.bars} onChange={setDraft} />
      {dirty && (
        <div className="rpg-own-save">
          <button className="link-btn" onClick={() => setDraft(sheet.actions)}>
            Desfazer
          </button>
          <button className="rpg-tool is-primary" onClick={() => void saveSheet(sheet.id, { actions: draft })}>
            Salvar ações
          </button>
        </div>
      )}
    </div>
  );
}

function Conditions({ sheet, canEdit }: { sheet: RpgSheet; canEdit: boolean }) {
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const add = () => {
    const t = text.trim().slice(0, RPG.conditionMax);
    setText('');
    if (!t || sheet.conditions.some((c) => fold(c) === fold(t))) return;
    void saveSheet(sheet.id, { conditions: [...sheet.conditions, t].slice(0, RPG.conditions) });
  };
  return (
    <div className="rpg-conds">
      {sheet.conditions.map((c) => (
        <span key={c} className="rpg-cond">
          {c}
          {canEdit && (
            <button onClick={() => void saveSheet(sheet.id, { conditions: sheet.conditions.filter((x) => x !== c) })} aria-label={`Tirar ${c}`}>
              <X size={10} weight="bold" />
            </button>
          )}
        </span>
      ))}
      {canEdit && sheet.conditions.length < RPG.conditions && (
        <input
          ref={input}
          className="rpg-cond-add"
          value={text}
          maxLength={RPG.conditionMax}
          placeholder={sheet.conditions.length ? '+ condição' : 'Sangrando, Atordoado… (Enter)'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          onBlur={add}
          aria-label="Nova condição"
        />
      )}
      {!canEdit && !sheet.conditions.length && <span className="rpg-none">Nenhuma.</span>}
    </div>
  );
}

// ------------------------------------------------- exportar e importar ----
/** A ficha num arquivo que sobrevive a outro modelo: os números vão com o NOME do campo. */
function sheetToFile(sheet: RpgSheet, t: RpgTemplate) {
  return {
    sintonia: 'rpg-ficha',
    version: 1,
    name: sheet.name,
    color: sheet.color,
    bars: t.bars.map((b) => ({ name: b.name, ...barOf(sheet, b) })),
    stats: t.stats.map((s) => ({ name: s.name, short: s.short, value: statOf(sheet, s) })),
    skills: t.skills.map((s) => ({ name: s.name, value: skillOf(sheet, s) })),
    actions: sheet.actions,
    conditions: sheet.conditions,
    notes: sheet.notes,
    info: (t.info ?? []).map((f) => ({ name: f.name, value: sheet.info?.[f.id] ?? '' })),
  };
}

/** Os campos do arquivo que este modelo não tem (os números deles ficam de fora). */
function leftOut(raw: unknown, t: RpgTemplate): string[] {
  const f = raw as Partial<ReturnType<typeof sheetToFile>>;
  const names = (list: unknown) => (Array.isArray(list) ? (list as { name?: unknown }[]) : []).map((x) => String(x?.name ?? '')).filter(Boolean);
  const has = (pool: { name: string }[], name: string) => pool.some((x) => fold(x.name) === fold(name));
  return [
    ...names(f.bars).filter((n) => !has(t.bars, n)),
    ...(Array.isArray(f.stats) ? (f.stats as { name?: unknown; short?: unknown }[]) : [])
      .filter((x) => x && !t.stats.some((s) => fold(s.name) === fold(String(x.name ?? '')) || fold(s.short) === fold(String(x.short ?? ''))))
      .map((x) => String(x.name ?? '')),
    ...names(f.skills).filter((n) => !has(t.skills, n)),
  ];
}

/** O arquivo de volta, casando cada número com o campo de mesmo nome deste modelo. */
function sheetFromFile(raw: unknown, t: RpgTemplate) {
  const f = raw as ReturnType<typeof sheetToFile>;
  if (!f || typeof f !== 'object' || typeof f.name !== 'string') return null;
  const num = (v: unknown, min: number, max: number) => Math.max(min, Math.min(max, Math.round(Number(v) || 0)));
  const byName = <T extends { name?: string; short?: string }>(list: unknown, name: string, short?: string) =>
    (Array.isArray(list) ? (list as T[]) : []).find((x) => fold(x.name ?? '') === fold(name) || (short && fold(x.short ?? '') === fold(short)));
  const bars: RpgSheet['bars'] = {};
  for (const b of t.bars) {
    const x = byName<{ name: string; cur: number; max: number }>(f.bars, b.name);
    if (x) bars[b.id] = { max: num(x.max, 0, RPG.barMax), cur: num(x.cur, 0, num(x.max, 0, RPG.barMax)) };
  }
  const stats: RpgSheet['stats'] = {};
  for (const s of t.stats) {
    const x = byName<{ name: string; short: string; value: number }>(f.stats, s.name, s.short);
    if (x) stats[s.id] = num(x.value, RPG.statMin, RPG.statMax);
  }
  const skills: RpgSheet['skills'] = {};
  for (const s of t.skills) {
    const x = byName<{ name: string; value: number }>(f.skills, s.name);
    if (x) skills[s.id] = num(x.value, RPG.statMin, RPG.statMax);
  }
  const actions = (Array.isArray(f.actions) ? f.actions : [])
    .filter((a) => a && typeof a.name === 'string')
    .slice(0, RPG.actions)
    .map((a) => ({
      id: Math.random().toString(36).slice(2, 10),
      name: String(a.name).slice(0, RPG.nameMax),
      roll: String(a.roll ?? '').slice(0, RPG.formulaMax),
      costs: (Array.isArray(a.costs) ? a.costs : []).filter((c) => t.bars.some((b) => b.id === c.bar)).slice(0, RPG.costs),
      note: String(a.note ?? '').slice(0, RPG.actionNoteMax),
    }));
  return {
    name: f.name.trim().slice(0, RPG.nameMax) || 'Personagem',
    color: /^#[0-9a-f]{6}$/i.test(f.color) ? f.color : BAR_COLORS[0],
    bars,
    stats,
    skills,
    actions,
    conditions: (Array.isArray(f.conditions) ? f.conditions : []).map((c) => String(c).slice(0, RPG.conditionMax)).filter(Boolean).slice(0, RPG.conditions),
    notes: typeof f.notes === 'string' ? f.notes.slice(0, RPG.noteMax) : '',
    info: Object.fromEntries(
      (t.info ?? []).flatMap((field) => {
        const x = byName<{ name: string; value: string }>(f.info, field.name);
        return x && typeof x.value === 'string' && x.value.trim() ? [[field.id, x.value.trim().slice(0, RPG.infoMax)]] : [];
      }),
    ),
  };
}
