// ============================================================================
// Busca de mensagens: abre no lugar da coluna de membros (ou como gaveta, em
// tela estreita). Procura no servidor inteiro (só nos canais que a pessoa vê)
// ou na conversa do privado. Sem acento também acha; a palavra pode ser só o
// começo. Clicar num resultado pula até a mensagem.
// ============================================================================
import { MagnifyingGlass, X } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { decodeRoleMentions } from '../../../shared/perms.ts';
import type { ID, Message } from '../../../shared/protocol.ts';
import { goToMessage } from '../../lib/actions.ts';
import { api } from '../../lib/api.ts';
import { useDevice } from '../../lib/device.ts';
import { fmtFull, fmtStamp } from '../../lib/format.ts';
import { channelsOf, get, nameOf, useStore, type View } from '../../lib/store.ts';
import { Avatar } from '../ui/index.tsx';
import { closePins } from './Pins.tsx';

export type SearchScope = { kind: 'server'; id: ID } | { kind: 'dm'; id: ID };
type Has = '' | 'image' | 'link' | 'gif' | 'voice';
interface SearchState {
  scope: SearchScope | null;
  /** a última busca (servidor ou conversa): reabrir nela mantém o que estava digitado */
  last: string;
  q: string;
  from: ID;
  in: ID;
  has: Has;
}
export const useSearch = create<SearchState>(() => ({ scope: null, last: '', q: '', from: '', in: '', has: '' }));
const patch = (p: Partial<SearchState>) => useSearch.setState(p);
export const closeSearch = () => patch({ scope: null });

const keyOf = (scope: SearchScope | null) => (scope ? `${scope.kind}:${scope.id}` : '');
/** A busca da tela aberta (servidor ou privado). */
export function scopeOf(view: View): SearchScope | null {
  if (view.kind === 'server') return { kind: 'server', id: view.serverId };
  if (view.kind === 'dm') return { kind: 'dm', id: view.threadId };
  return null;
}
export function openSearch() {
  const scope = scopeOf(get().view);
  if (!scope) return;
  const key = keyOf(scope);
  closePins();
  patch(useSearch.getState().last === key ? { scope } : { scope, last: key, q: '', from: '', in: '', has: '' });
  requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.sr-input')?.select());
}
export function toggleSearch() {
  if (useSearch.getState().scope) closeSearch();
  else openSearch();
}
/** A busca está aberta para a tela de agora? (trocou de servidor, ela some) */
export function useSearchHere() {
  const open = useSearch((s) => keyOf(s.scope));
  const here = useStore((s) => keyOf(scopeOf(s.view)));
  return Boolean(open && open === here);
}

// ----------------------------------------------------------- destaque ----
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const wordsOf = (q: string) => fold(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 12);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** O texto com as palavras buscadas marcadas (a palavra inteira, mesmo que tenham digitado só o começo). */
function marked(text: string, words: string[]): ReactNode[] {
  if (!words.length) return [text];
  // texto sem acento, com o caminho de volta para o original
  let folded = '';
  const from: number[] = [];
  const to: number[] = [];
  for (let i = 0; i < text.length; ) {
    const ch = String.fromCodePoint(text.codePointAt(i)!);
    const f = fold(ch) || ch;
    for (let k = 0; k < f.length; k++) {
      from.push(i);
      to.push(i + ch.length);
    }
    folded += f;
    i += ch.length;
  }
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map(escape).join('|')})[\\p{L}\\p{N}]*`, 'gu');
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of folded.matchAll(re)) {
    const a = from[m.index!];
    const b = to[m.index! + m[0].length - 1];
    if (a > last) out.push(text.slice(last, a));
    out.push(<mark key={a}>{text.slice(a, b)}</mark>);
    last = b;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Mensagem comprida: começa um pouco antes da primeira palavra achada. */
function around(text: string, words: string[]) {
  if (!words.length || text.length < 140) return text;
  const at = fold(text).search(new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map(escape).join('|')})`, 'u'));
  if (at < 70) return text;
  const cut = text.lastIndexOf(' ', at - 30);
  return '…' + text.slice(cut > 0 ? cut + 1 : at - 30);
}

// -------------------------------------------------------------- painel ----
type Page = { messages: Message[]; total: number; hasMore: boolean };

/** "1 imagem", "3 imagens", "recado de voz (0:12)" */
export function attachmentsLabel(m: Message) {
  const voice = m.attachments.find((a) => a.mime.startsWith('audio/'));
  if (voice) {
    const s = Math.round(voice.seconds ?? 0);
    return `🎤 recado de voz (${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')})`;
  }
  return m.attachments.length === 1 ? '1 imagem' : `${m.attachments.length} imagens`;
}

export function SearchPanel() {
  const st = useSearch();
  const scope = st.scope!;
  const narrow = useDevice((s) => s.narrow);
  const input = useRef<HTMLInputElement>(null);
  const [res, setRes] = useState<Page | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asked = st.q.trim() || st.from || st.has;
  const words = useMemo(() => wordsOf(st.q), [st.q]);

  const path = scope.kind === 'server' ? `/servers/${scope.id}/search` : `/dms/${scope.id}/search`;
  const params = (before?: ID) => {
    const p = new URLSearchParams();
    if (st.q.trim()) p.set('q', st.q.trim());
    if (st.from) p.set('from', st.from);
    if (st.in && scope.kind === 'server') p.set('in', st.in);
    if (st.has) p.set('has', st.has);
    if (before) p.set('before', before);
    return p.toString();
  };

  // busca enquanto digita (com uma pausa curta)
  const ticket = useRef(0);
  useEffect(() => {
    if (!asked) {
      setRes(null);
      setError(null);
      return;
    }
    const mine = ++ticket.current;
    setBusy(true);
    const t = setTimeout(async () => {
      try {
        const page = await api<Page>('GET', `${path}?${params()}`);
        if (mine === ticket.current) (setRes(page), setError(null));
      } catch (err: any) {
        if (mine === ticket.current) setError(err.message);
      }
      if (mine === ticket.current) setBusy(false);
    }, 260);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, st.q, st.from, st.in, st.has]);

  const more = async () => {
    if (!res?.hasMore || busy) return;
    setBusy(true);
    try {
      const page = await api<Page>('GET', `${path}?${params(res.messages.at(-1)!.id)}`);
      setRes({ ...page, messages: [...res.messages, ...page.messages] });
    } catch (err: any) {
      setError(err.message);
    }
    setBusy(false);
  };

  useEffect(() => {
    if (!narrow) input.current?.focus({ preventScroll: true });
  }, [narrow]);

  const where = useStore((s) => (scope.kind === 'server' ? s.servers[scope.id]?.name : s.users[s.dms[scope.id]?.userId ?? '']?.displayName) ?? '');

  return (
    <aside className="search-panel" aria-label="Busca">
      <header className="sr-head">
        <label className="sr-field">
          <MagnifyingGlass size={16} weight="bold" aria-hidden="true" />
          <input
            ref={input}
            className="sr-input"
            value={st.q}
            onChange={(e) => patch({ q: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                if (st.q) patch({ q: '' });
                else closeSearch();
              }
            }}
            placeholder={scope.kind === 'server' ? `Buscar em ${where}` : `Buscar na conversa com ${where}`}
            aria-label="Buscar mensagens"
            maxLength={200}
            spellCheck={false}
          />
        </label>
        <button type="button" className="sr-x" aria-label="Fechar a busca" data-tip="Fechar" data-tip-side="bottom" onClick={closeSearch}>
          <X size={16} weight="bold" />
        </button>
      </header>
      <Filters scope={scope} />
      <div className="sr-count" aria-live="polite">
        {asked && (
          <>
            <span className="label">{busy && !res ? 'procurando' : 'resultados'}</span>
            <i />
            <span className="mono">{res ? res.total : '…'}</span>
          </>
        )}
      </div>
      <div className="sr-body">
        {!asked ? (
          <div className="sr-empty">
            <p>Procure por palavras. Sem acento também acha: “voce” encontra “você”, e “jog” encontra “jogar”.</p>
            <p>Dá para filtrar por quem mandou, {scope.kind === 'server' ? 'pelo canal ' : ''}e pelo que tem na mensagem.</p>
          </div>
        ) : error ? (
          <p className="sr-empty">{error}</p>
        ) : res && !res.messages.length ? (
          <p className="sr-empty">Nada no ar com isso. Tente outra palavra ou tire um filtro.</p>
        ) : (
          <ol className="sr-list">
            {res?.messages.map((m) => <Result key={m.id} m={m} words={words} serverId={scope.kind === 'server' ? scope.id : undefined} narrow={narrow} />)}
          </ol>
        )}
        {res?.hasMore && (
          <button type="button" className="sr-more" disabled={busy} onClick={more}>
            {busy ? 'Carregando…' : 'Mais antigas'}
          </button>
        )}
      </div>
    </aside>
  );
}

function Filters({ scope }: { scope: SearchScope }) {
  const st = useSearch();
  const people = useStore((s) => {
    const ids = scope.kind === 'server' ? Object.keys(s.members[scope.id] ?? {}) : [s.me?.id ?? '', s.dms[scope.id]?.userId ?? ''].filter(Boolean);
    return ids
      .map((id) => ({ id, name: nameOf(s, id, scope.kind === 'server' ? scope.id : undefined) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      .map((p) => `${p.id}\u0000${p.name}`)
      .join('\u0001');
  });
  const rooms = useStore((s) =>
    scope.kind === 'server'
      ? channelsOf(s, scope.id)
          .filter((c) => c.type !== 'tasks')
          .map((c) => `${c.id}\u0000${c.type === 'voice' ? '🔊 ' : '# '}${c.name}`)
          .join('\u0001')
      : '',
  );
  const split = (list: string) => (list ? list.split('\u0001').map((x) => x.split('\u0000') as [string, string]) : []);
  return (
    <div className="sr-filters">
      <label className={`sr-chip${st.from ? ' is-on' : ''}`}>
        <span>De</span>
        <select value={st.from} onChange={(e) => patch({ from: e.target.value })} aria-label="Quem mandou">
          <option value="">qualquer pessoa</option>
          {split(people).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {scope.kind === 'server' && (
        <label className={`sr-chip${st.in ? ' is-on' : ''}`}>
          <span>Em</span>
          <select value={st.in} onChange={(e) => patch({ in: e.target.value })} aria-label="Em que canal">
            <option value="">todos os canais</option>
            {split(rooms).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className={`sr-chip${st.has ? ' is-on' : ''}`}>
        <span>Com</span>
        <select value={st.has} onChange={(e) => patch({ has: e.target.value as Has })} aria-label="O que a mensagem tem">
          <option value="">qualquer coisa</option>
          <option value="image">imagem</option>
          <option value="link">link</option>
          <option value="gif">GIF</option>
          <option value="voice">recado de voz</option>
        </select>
      </label>
    </div>
  );
}

function Result({ m, words, serverId, narrow }: { m: Message; words: string[]; serverId?: ID; narrow: boolean }) {
  const author = useStore((s) => s.users[m.authorId]);
  const name = useStore((s) => nameOf(s, m.authorId, serverId));
  const room = useStore((s) => (serverId ? s.channels[m.channelId] : null));
  const roles = useStore((s) => (serverId ? s.servers[serverId]?.roles : undefined));
  const text = m.gif ? 'GIF' : decodeRoleMentions(m.content, roles ?? []);
  const go = () => {
    void goToMessage(m.channelId, m.id);
    if (narrow) closeSearch();
  };
  return (
    <li>
      <button type="button" className="sr-item" onClick={go}>
        <span className="sr-meta">
          {room && <span className="sr-where">{(room.type === 'voice' ? '🔊 ' : '# ') + room.name}</span>}
          <time className="mono" title={fmtFull(m.createdAt)}>
            {fmtStamp(m.createdAt)}
          </time>
        </span>
        <span className="sr-who">
          <Avatar user={author} size={22} />
          <b style={{ color: author?.accent }}>{name}</b>
        </span>
        {text && <span className="sr-text">{marked(around(text, words), words)}</span>}
        {m.attachments.length > 0 && <span className="sr-extra mono">{attachmentsLabel(m)}</span>}
      </button>
    </li>
  );
}
