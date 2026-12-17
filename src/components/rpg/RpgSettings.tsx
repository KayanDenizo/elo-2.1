// Configurações do servidor → Modo RPG. Liga e desliga o modo (a turma que
// estiver olhando vê a passagem), dá nome à campanha, escolhe onde caem as
// rolagens e monta o MODELO de ficha: barras, atributos, o teste, perícias e
// as ações que todo mundo tem, com quanto cada uma gasta.
import { DownloadSimple, Plus, Trash, UploadSimple, X } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import type { ID } from '../../../shared/protocol.ts';
import {
  BAR_COLORS,
  DEFAULT_TEMPLATE,
  RPG,
  type BarRest,
  type RpgAction,
  type RpgBar,
  type RpgSkill,
  type RpgStat,
  type RpgTemplate,
} from '../../../shared/rpg.ts';
import { rpgOf, setRpgMode } from '../../lib/rpg.ts';
import { channelsOf, setState, toast, useStore } from '../../lib/store.ts';
import { useShallow } from 'zustand/react/shallow';
import { Button, Field, IconButton, Switch } from '../ui/index.tsx';
import { Sigil } from './RpgAtmosphere.tsx';

const newKey = () => Math.random().toString(36).slice(2, 10);
const REST: { value: BarRest; label: string }[] = [
  { value: 'full', label: 'volta cheia' },
  { value: 'half', label: 'volta metade' },
  { value: 'none', label: 'não volta' },
];

function applied(server: { id: ID; rpg?: unknown }) {
  setState((s) => ({ servers: { ...s.servers, [server.id]: { ...s.servers[server.id]!, rpg: server.rpg as never } } }));
}

/** Baixa um JSON como arquivo. */
export function downloadJson(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Abre um arquivo .json do computador. */
export function pickJson(): Promise<unknown | null> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file || file.size > 512 * 1024) return resolve(null);
      try {
        resolve(JSON.parse(await file.text()));
      } catch {
        toast('Esse arquivo não é um JSON que dá para ler.', 'error');
        resolve(null);
      }
    };
    input.click();
  });
}

export function RpgSettings({ serverId }: { serverId: ID }) {
  const cfg = useStore((s) => rpgOf(s, serverId));
  const text = useStore(useShallow((s) => channelsOf(s, serverId).filter((c) => c.type === 'text')));
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState(cfg?.title ?? '');
  useEffect(() => setTitle(cfg?.title ?? ''), [cfg?.title]);

  const send = async (body: Parameters<typeof setRpgMode>[1], ok?: string) => {
    setBusy(true);
    try {
      applied(await setRpgMode(serverId, body));
      if (ok) toast(ok, 'ok');
      return true;
    } catch (err: any) {
      toast(err.message || 'Não deu para salvar.', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="form-stack rpg-settings">
      <div className="rpgs-hero">
        <Sigil size={54} className="rpgs-sigil" />
        <div className="grow">
          <Switch
            checked={Boolean(cfg?.on)}
            disabled={busy}
            onChange={(on) => void send({ on })}
            label="Modo RPG"
            description="O servidor ganha cara de mesa de RPG, fichas que gastam e recuperam sozinhas, a mesa com mapa e peças, e dado direto no chat: escreva d20, 2d6+3 ou 1d20+FOR. Desligar guarda tudo para a próxima sessão."
          />
        </div>
      </div>
      <p className="field-hint">
        O mestre é o dono, quem é administrador e quem tem um cargo com a permissão <b>Mestre do RPG</b> (em Cargos). Ele mexe em qualquer ficha, vê o que está escondido e controla a mesa.
      </p>

      <div className="rpgs-row">
        <Field label="Nome da campanha" htmlFor="rpg-title" hint="Aparece na abertura e no alto da lista de canais.">
          <input
            id="rpg-title"
            className="input"
            value={title}
            maxLength={RPG.titleMax}
            placeholder="Ex.: A Casa da Colina"
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title.trim() !== (cfg?.title ?? '') && void send({ title: title.trim() }, 'Nome da campanha salvo.')}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        </Field>
        <Field label="Canal das rolagens" htmlFor="rpg-rolls" hint="Onde caem as rolagens feitas na mesa e nas fichas.">
          <select id="rpg-rolls" className="select" value={cfg?.rolls ?? ''} onChange={(e) => void send({ rolls: e.target.value || null }, 'Canal das rolagens salvo.')}>
            <option value="">O canal aberto (ou o primeiro)</option>
            {text.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <TemplateEditor template={cfg?.template ?? DEFAULT_TEMPLATE} onSave={(template) => send({ template }, 'Modelo de ficha salvo.')} busy={busy} />
    </div>
  );
}

// ------------------------------------------------------------- o modelo --
function TemplateEditor({ template, onSave, busy }: { template: RpgTemplate; onSave: (t: RpgTemplate) => Promise<boolean>; busy: boolean }) {
  const [draft, setDraft] = useState<RpgTemplate>(() => structuredClone(template));
  const saved = useRef(JSON.stringify(template));
  // o modelo mudou lá fora (outro mestre salvou) e aqui não tem nada pendente
  useEffect(() => {
    const now = JSON.stringify(template);
    if (now !== saved.current && JSON.stringify(draft) === saved.current) setDraft(structuredClone(template));
    saved.current = now;
  }, [template]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(template);
  const set = <K extends keyof RpgTemplate>(k: K, v: RpgTemplate[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const edit = <T extends { id: string }>(k: 'bars' | 'stats' | 'skills' | 'actions', id: string, patch: Partial<T>) =>
    setDraft((d) => ({ ...d, [k]: (d[k] as unknown as T[]).map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const info = draft.info ?? [];
  const drop = (k: 'bars' | 'stats' | 'skills' | 'actions', id: string) => setDraft((d) => ({ ...d, [k]: (d[k] as { id: string }[]).filter((x) => x.id !== id) }));

  const importIt = async () => {
    const data = (await pickJson()) as { template?: RpgTemplate } | RpgTemplate | null;
    const t = data && ('template' in data ? data.template : data);
    if (!t || !Array.isArray((t as RpgTemplate).bars) || !Array.isArray((t as RpgTemplate).stats)) return data && toast('Esse arquivo não tem um modelo de ficha.', 'error');
    setDraft({ ...DEFAULT_TEMPLATE, ...(t as RpgTemplate) });
    toast('Modelo carregado. Confira e salve.', 'info');
  };

  return (
    <div className="rpgs-template">
      <h3 className="snd-legend">
        <span>Modelo de ficha</span>
        <i />
        <b>{draft.name || 'sem nome'}</b>
      </h3>
      <p className="field-hint">
        Toda ficha do servidor segue este modelo. Nas fórmulas, use a sigla do atributo entre chaves, como <code>1d20+{'{FOR}'}+2</code>. Também vale <code>2d20kh1</code> (rola dois, fica o maior) e <code>kl</code> (fica o menor).
      </p>

      <div className="rpgs-row">
        <Field label="Nome do sistema" htmlFor="rpg-sys">
          <input id="rpg-sys" className="input" value={draft.name} maxLength={RPG.nameMax} onChange={(e) => set('name', e.target.value)} placeholder="Energia" />
        </Field>
        <Field label="Como se rola um teste" htmlFor="rpg-test" hint={<>{'{ATR}'} = o atributo, {'{BON}'} = o bônus da perícia. Ex.: {'{ATR}'}d20kh1+{'{BON}'}</>}>
          <input id="rpg-test" className="input mono" value={draft.test} maxLength={RPG.formulaMax} onChange={(e) => set('test', e.target.value)} />
        </Field>
      </div>

      <Part title="Topo da ficha" count={`${info.length}/${RPG.info}`} hint="Campos de texto que ficam embaixo do nome: Jogador, Idade, Classe, Origem, Elemento…">
        <div className="rpgs-grid">
          {info.map((f) => (
            <div key={f.id} className="rpgs-item is-skill">
              <input
                className="input rpgs-grow"
                value={f.name}
                maxLength={RPG.nameMax}
                onChange={(e) => set('info', info.map((x) => (x.id === f.id ? { ...x, name: e.target.value } : x)))}
                aria-label="Nome do campo"
              />
              <IconButton label="Tirar campo" onClick={() => set('info', info.filter((x) => x.id !== f.id))}>
                <X size={14} weight="bold" />
              </IconButton>
            </div>
          ))}
        </div>
        {info.length < RPG.info && <AddRow onClick={() => set('info', [...info, { id: newKey(), name: 'Novo campo' }])}>Campo</AddRow>}
      </Part>

      <Part title="Barras" count={`${draft.bars.length}/${RPG.bars}`} hint="Vida, Energia, Sanidade… O descanso do mestre recupera cada uma do jeito escolhido.">
        {draft.bars.map((b) => (
          <div key={b.id} className="rpgs-item">
            <input type="color" className="rpgs-color" value={b.color} onChange={(e) => edit<RpgBar>('bars', b.id, { color: e.target.value })} aria-label="Cor da barra" />
            <input className="input rpgs-grow" value={b.name} maxLength={RPG.nameMax} onChange={(e) => edit<RpgBar>('bars', b.id, { name: e.target.value })} aria-label="Nome da barra" />
            <label className="rpgs-num">
              <span>máx.</span>
              <input className="input mono" type="number" min={0} max={RPG.barMax} value={b.max} onChange={(e) => edit<RpgBar>('bars', b.id, { max: Math.max(0, Math.min(RPG.barMax, Number(e.target.value) || 0)) })} />
            </label>
            <select className="select rpgs-rest" value={b.rest} onChange={(e) => edit<RpgBar>('bars', b.id, { rest: e.target.value as BarRest })} aria-label="No descanso">
              {REST.map((r) => (
                <option key={r.value} value={r.value}>
                  descanso: {r.label}
                </option>
              ))}
            </select>
            <IconButton label="Tirar barra" onClick={() => drop('bars', b.id)}>
              <X size={15} weight="bold" />
            </IconButton>
          </div>
        ))}
        {draft.bars.length < RPG.bars && (
          <AddRow onClick={() => set('bars', [...draft.bars, { id: newKey(), name: 'Nova barra', color: BAR_COLORS[draft.bars.length % BAR_COLORS.length]!, max: 10, rest: 'full' }])}>Barra</AddRow>
        )}
      </Part>

      <Part title="Atributos" count={`${draft.stats.length}/${RPG.stats}`} hint="A sigla (até 4 letras) é o que vai nas fórmulas. O valor é o de uma ficha nova.">
        {draft.stats.map((s) => (
          <div key={s.id} className="rpgs-item">
            <input className="input rpgs-grow" value={s.name} maxLength={RPG.nameMax} onChange={(e) => edit<RpgStat>('stats', s.id, { name: e.target.value })} aria-label="Nome do atributo" />
            <input className="input mono rpgs-short" value={s.short} maxLength={RPG.shortMax} onChange={(e) => edit<RpgStat>('stats', s.id, { short: e.target.value.toUpperCase().replace(/[^\p{L}\d]/gu, '') })} aria-label="Sigla" />
            <label className="rpgs-num">
              <span>início</span>
              <input className="input mono" type="number" min={RPG.statMin} max={RPG.statMax} value={s.value} onChange={(e) => edit<RpgStat>('stats', s.id, { value: Math.round(Number(e.target.value) || 0) })} />
            </label>
            <IconButton label="Tirar atributo" onClick={() => drop('stats', s.id)}>
              <X size={15} weight="bold" />
            </IconButton>
          </div>
        ))}
        {draft.stats.length < RPG.stats && (
          <AddRow onClick={() => set('stats', [...draft.stats, { id: newKey(), name: 'Novo', short: `A${draft.stats.length + 1}`.slice(0, 4), value: 0 }])}>Atributo</AddRow>
        )}
      </Part>

      <Part title="Perícias" count={`${draft.skills.length}/${RPG.skills}`} hint="Cada ficha dá um bônus para cada perícia. O teste soma o atributo escolhido.">
        <div className="rpgs-grid">
          {draft.skills.map((s) => (
            <div key={s.id} className="rpgs-item is-skill">
              <input className="input rpgs-grow" value={s.name} maxLength={RPG.nameMax} onChange={(e) => edit<RpgSkill>('skills', s.id, { name: e.target.value })} aria-label="Nome da perícia" />
              <select className="select rpgs-stat" value={s.stat ?? ''} onChange={(e) => edit<RpgSkill>('skills', s.id, { stat: e.target.value || null })} aria-label="Atributo da perícia">
                <option value="">sem atributo</option>
                {draft.stats.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.short}
                  </option>
                ))}
              </select>
              <IconButton label="Tirar perícia" onClick={() => drop('skills', s.id)}>
                <X size={14} weight="bold" />
              </IconButton>
            </div>
          ))}
        </div>
        {draft.skills.length < RPG.skills && (
          <AddRow onClick={() => set('skills', [...draft.skills, { id: newKey(), name: 'Nova perícia', stat: draft.stats[0]?.id ?? null }])}>Perícia</AddRow>
        )}
      </Part>

      <Part title="Ações de todo mundo" count={`${draft.actions.length}/${RPG.actions}`} hint="Usar uma ação rola a fórmula e já tira o custo da barra. Sem fórmula, ela só gasta. Cada ficha ainda pode ter as próprias.">
        <ActionsEditor actions={draft.actions} bars={draft.bars} onChange={(actions) => set('actions', actions)} />
      </Part>

      <div className="rpgs-save">
        <Button variant="quiet" icon={<UploadSimple size={16} weight="bold" />} onClick={importIt}>
          Importar
        </Button>
        <Button variant="quiet" icon={<DownloadSimple size={16} weight="bold" />} onClick={() => downloadJson(`modelo-${(draft.name || 'rpg').toLowerCase()}.json`, { sintonia: 'rpg-modelo', version: 1, template: draft })}>
          Exportar
        </Button>
        <Button variant="quiet" onClick={() => setDraft(structuredClone(DEFAULT_TEMPLATE))}>
          Modelo padrão
        </Button>
        <span className="grow" />
        {dirty && (
          <Button variant="quiet" onClick={() => setDraft(structuredClone(template))}>
            Desfazer
          </Button>
        )}
        <Button variant="primary" loading={busy} disabled={!dirty} onClick={() => void onSave(draft)}>
          Salvar modelo
        </Button>
      </div>
    </div>
  );
}

/** As ações (do modelo ou de uma ficha): nome, fórmula, custos e nota. */
export function ActionsEditor({ actions, bars, onChange }: { actions: RpgAction[]; bars: RpgBar[]; onChange: (a: RpgAction[]) => void }) {
  const edit = (id: string, patch: Partial<RpgAction>) => onChange(actions.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  return (
    <>
      {actions.map((a) => (
        <div key={a.id} className="rpgs-action">
          <div className="rpgs-item">
            <input className="input rpgs-grow" value={a.name} maxLength={RPG.nameMax} onChange={(e) => edit(a.id, { name: e.target.value })} aria-label="Nome da ação" placeholder="Nome" />
            <input className="input mono" value={a.roll} maxLength={RPG.formulaMax} onChange={(e) => edit(a.id, { roll: e.target.value })} aria-label="Fórmula" placeholder="1d20+{FOR}" />
            <IconButton label="Tirar ação" onClick={() => onChange(actions.filter((x) => x.id !== a.id))}>
              <Trash size={15} weight="bold" />
            </IconButton>
          </div>
          <div className="rpgs-costs">
            <span className="label">gasta</span>
            {a.costs.map((c, i) => (
              <span key={i} className="rpgs-cost">
                <input
                  className="input mono"
                  type="number"
                  min={0}
                  max={RPG.barMax}
                  value={c.amount}
                  onChange={(e) => edit(a.id, { costs: a.costs.map((x, j) => (j === i ? { ...x, amount: Math.max(0, Math.round(Number(e.target.value) || 0)) } : x)) })}
                  aria-label="Quanto gasta"
                />
                <select className="select" value={c.bar} onChange={(e) => edit(a.id, { costs: a.costs.map((x, j) => (j === i ? { ...x, bar: e.target.value } : x)) })} aria-label="De qual barra">
                  {bars.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <button className="rpgs-x" aria-label="Tirar custo" onClick={() => edit(a.id, { costs: a.costs.filter((_, j) => j !== i) })}>
                  <X size={12} weight="bold" />
                </button>
              </span>
            ))}
            {a.costs.length < RPG.costs && bars.length > 0 && (
              <button className="link-btn" onClick={() => edit(a.id, { costs: [...a.costs, { bar: bars.find((b) => /energ/i.test(b.name))?.id ?? bars[0]!.id, amount: 1 }] })}>
                + custo
              </button>
            )}
            {!a.costs.length && <span className="rpgs-free">nada</span>}
            <textarea className="input rpgs-note" rows={2} value={a.note} maxLength={RPG.actionNoteMax} onChange={(e) => edit(a.id, { note: e.target.value })} placeholder="O que faz (opcional)" aria-label="O que a ação faz" />
          </div>
        </div>
      ))}
      {actions.length < RPG.actions && <AddRow onClick={() => onChange([...actions, { id: newKey(), name: 'Nova ação', roll: '1d20', costs: [], note: '' }])}>Ação</AddRow>}
    </>
  );
}

function Part({ title, count, hint, children }: { title: string; count: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="rpgs-part">
      <h4 className="rpgs-legend">
        <span>{title}</span>
        <i />
        <b className="mono">{count}</b>
      </h4>
      <p className="field-hint">{hint}</p>
      <div className="rpgs-list">{children}</div>
    </section>
  );
}

function AddRow({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button className="rpgs-add" onClick={onClick}>
      <Plus size={14} weight="bold" />
      {children}
    </button>
  );
}
