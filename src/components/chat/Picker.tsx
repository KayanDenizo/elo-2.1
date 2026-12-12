// ============================================================================
// A janelinha de GIFs e emojis, em cima do campo de mensagem. As duas abas são
// como as faixas de um rádio: a busca no topo sintoniza o que aparece embaixo.
// ============================================================================

import { ArrowLeft, Gif as GifIcon, MagnifyingGlass, Smiley, Star, TrendUp, X } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import type { Gif } from '../../../shared/protocol.ts';
import { emojiGroups, recentEmoji, rememberEmoji, savedTone, saveTone, searchEmoji, TONE_LABEL, withTone, type Emoji } from '../../lib/emoji.ts';
import { findGifs, gifSent, gifTopics, toggleFav, useGifFavs, type GifItem, type GifTopic } from '../../lib/gifs.ts';
import { isTouch } from '../../lib/device.ts';
import { useStore } from '../../lib/store.ts';
import { useDismiss } from '../ui/index.tsx';

export type PickerTab = 'gif' | 'emoji';

export function Picker({
  tab,
  onTab,
  canGif,
  leaving,
  toggles,
  onClose,
  onEmoji,
  onGif,
}: {
  tab: PickerTab;
  onTab: (t: PickerTab) => void;
  canGif: boolean;
  leaving: boolean;
  /** os botões que abrem: clicar neles não conta como "fora" */
  toggles: RefObject<HTMLElement | null>;
  onClose: () => void;
  onEmoji: (char: string, keep: boolean) => void;
  onGif: (gif: Gif) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  useDismiss(ref, !leaving, onClose, toggles);
  useEffect(() => {
    setQuery('');
    // com dedo, o teclado só sobe se a pessoa for buscar
    if (!isTouch()) input.current?.focus({ preventScroll: true });
  }, [tab]);

  return (
    <div ref={ref} className={`picker${leaving ? ' is-leaving' : ''}`} role="dialog" aria-label={tab === 'gif' ? 'Escolher GIF' : 'Escolher emoji'}>
      <header className="picker-head">
        {canGif && (
          <div className="picker-tabs" role="tablist">
            {(['gif', 'emoji'] as const).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'is-on' : ''} onClick={() => onTab(t)}>
                {t === 'gif' ? 'GIFs' : 'Emojis'}
              </button>
            ))}
          </div>
        )}
        <label className="picker-search">
          <MagnifyingGlass size={15} weight="bold" aria-hidden="true" />
          <input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            // o serviço de GIFs pede o nome dele neste campo
            placeholder={tab === 'gif' ? 'Buscar KLIPY' : 'Buscar emoji'}
            aria-label={tab === 'gif' ? 'Buscar GIF' : 'Buscar emoji'}
            maxLength={80}
            spellCheck={false}
            onKeyDown={(e) => {
              const enter = e.key === 'Enter' && tab === 'emoji' && Boolean(query.trim());
              if (e.key !== 'ArrowDown' && !enter) return;
              const first = ref.current?.querySelector<HTMLElement>('.picker-body [data-pick]');
              if (!first) return;
              e.preventDefault();
              if (enter) first.click();
              else first.focus();
            }}
          />
          {query && (
            <button
              type="button"
              className="picker-clear"
              aria-label="Limpar busca"
              onClick={() => {
                setQuery('');
                input.current?.focus();
              }}
            >
              <X size={13} weight="bold" />
            </button>
          )}
        </label>
      </header>
      {tab === 'gif' ? <GifPane query={query} onQuery={setQuery} onPick={onGif} /> : <EmojiPane query={query} onPick={onEmoji} />}
    </div>
  );
}

/** Setas andam pelos itens pelo lugar na tela (serve para a grade e para as colunas de GIF). */
function arrows(e: KeyboardEvent<HTMLElement>) {
  if (!e.key.startsWith('Arrow')) return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-pick]')];
  const at = document.activeElement as HTMLElement;
  if (!items.includes(at)) return;
  e.preventDefault();
  const a = at.getBoundingClientRect();
  const horizontal = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
  const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
  let best: HTMLElement | null = null;
  let bestD = Infinity;
  for (const el of items) {
    if (el === at) continue;
    const r = el.getBoundingClientRect();
    const dx = r.left + r.width / 2 - (a.left + a.width / 2);
    const dy = r.top + r.height / 2 - (a.top + a.height / 2);
    const along = (horizontal ? dx : dy) * dir;
    const across = Math.abs(horizontal ? dy : dx);
    if (along < 4 || (horizontal && across > a.height / 2)) continue;
    const d = along + across * 2;
    if (d < bestD) {
      best = el;
      bestD = d;
    }
  }
  if (best) {
    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'ArrowUp') {
    e.currentTarget.closest('.picker')?.querySelector<HTMLElement>('.picker-search input')?.focus();
  }
}

// ------------------------------------------------------------------ emoji --
function EmojiPane({ query, onPick }: { query: string; onPick: (char: string, keep: boolean) => void }) {
  const groups = useMemo(() => emojiGroups(), []);
  const [recent] = useState(recentEmoji);
  const [tone, setTone] = useState(savedTone);
  const [toning, setToning] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const found = useMemo(() => (query.trim() ? searchEmoji(query) : null), [query]);

  const choose = (char: string, e: MouseEvent) => {
    rememberEmoji(char);
    onPick(char, e.shiftKey);
  };
  const cell = (e: Emoji) => {
    const char = withTone(e, tone);
    const words = e.words.split(' ').slice(0, 3).join(' ');
    return (
      <button key={e.char} type="button" data-pick className="emoji-cell" title={words} aria-label={words} onClick={(ev) => choose(char, ev)}>
        {char}
      </button>
    );
  };

  return (
    <>
      <div className="picker-body is-emoji" ref={body} onKeyDown={arrows}>
        {found ? (
          found.length ? (
            <div className="emoji-grid">{found.map(cell)}</div>
          ) : (
            <p className="picker-empty">Nenhum emoji com "{query.trim()}".</p>
          )
        ) : (
          <>
            <section className="emoji-group">
              <h3 className="label">Seus últimos</h3>
              <div className="emoji-grid">
                {recent.map((char) => (
                  <button key={char} type="button" data-pick className="emoji-cell" aria-label={char} onClick={(ev) => choose(char, ev)}>
                    {char}
                  </button>
                ))}
              </div>
            </section>
            {groups.map((g) => (
              <section key={g.id} className="emoji-group is-long" data-group={g.id} style={{ '--n': g.items.length } as CSSProperties}>
                <h3 className="label">{g.label}</h3>
                <div className="emoji-grid">{g.items.map(cell)}</div>
              </section>
            ))}
          </>
        )}
      </div>
      <footer className="picker-foot">
        {toning ? (
          <div className="emoji-tones" role="radiogroup" aria-label="Tom de pele">
            {TONE_LABEL.map((label, i) => (
              <button
                key={label}
                type="button"
                role="radio"
                aria-checked={tone === i}
                aria-label={label}
                data-tip={label}
                className={tone === i ? 'is-on' : ''}
                onClick={() => {
                  setTone(i);
                  saveTone(i);
                  setToning(false);
                }}
              >
                {withTone({ char: '✋', tone: true }, i)}
              </button>
            ))}
          </div>
        ) : (
          <>
            <nav className="emoji-nav" aria-label="Ir para">
              {groups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  aria-label={g.label}
                  data-tip={g.label}
                  disabled={Boolean(found)}
                  onClick={() => body.current?.querySelector(`[data-group="${g.id}"]`)?.scrollIntoView({ block: 'start' })}
                >
                  {g.items[0].char}
                </button>
              ))}
            </nav>
            <button type="button" className="emoji-tone" aria-label={`Tom de pele: ${TONE_LABEL[tone]}`} data-tip="Tom de pele" onClick={() => setToning(true)}>
              {withTone({ char: '✋', tone: true }, tone)}
            </button>
          </>
        )}
      </footer>
    </>
  );
}

// -------------------------------------------------------------------- gif --
function GifPane({ query, onQuery, onPick }: { query: string; onQuery: (q: string) => void; onPick: (g: Gif) => void }) {
  const [where, setWhere] = useState<'home' | 'trending' | 'favs'>('home');
  const favs = useGifFavs((s) => s.list);
  const q = query.trim();
  const back = (label: string) => (
    <div className="gif-back">
      <button type="button" className="icon-btn" aria-label="Voltar" onClick={() => setWhere('home')}>
        <ArrowLeft size={16} weight="bold" />
      </button>
      <strong>{label}</strong>
    </div>
  );
  if (!q && where === 'home') return <GifHome cover={favs[0]?.preview} onWhere={setWhere} onQuery={onQuery} />;
  if (!q && where === 'favs') {
    return (
      <>
        {back('Favoritos')}
        <div className="picker-body" onKeyDown={arrows}>
          {favs.length ? (
            <GifWall
              items={favs}
              onPick={(g) => {
                gifSent(g, '');
                onPick(g);
              }}
            />
          ) : (
            <p className="picker-empty">{isTouch() ? 'Toque na estrela de um GIF.' : 'Passe o mouse num GIF e clique na estrela.'} Ele fica guardado aqui.</p>
          )}
        </div>
      </>
    );
  }
  return (
    <>
      {!q && back('GIFs em alta')}
      <GifResults query={q} onPick={onPick} />
    </>
  );
}

let topicsCache: GifTopic[] | null = null;
function GifHome({ cover, onWhere, onQuery }: { cover?: string; onWhere: (w: 'trending' | 'favs') => void; onQuery: (q: string) => void }) {
  const [topics, setTopics] = useState<GifTopic[]>(topicsCache ?? []);
  useEffect(() => {
    if (topicsCache) return;
    let alive = true;
    // sem os assuntos a busca continua funcionando
    gifTopics()
      .then((t) => {
        topicsCache = t;
        if (alive) setTopics(t);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const art = (src: string) => <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} />;
  return (
    <div className="picker-body" onKeyDown={arrows}>
      <div className="gif-topics">
        <button type="button" data-pick className="gif-topic is-fav" onClick={() => onWhere('favs')}>
          {cover && art(cover)}
          <span>
            <Star size={15} weight="fill" /> Favoritos
          </span>
        </button>
        <button type="button" data-pick className="gif-topic is-hot" onClick={() => onWhere('trending')}>
          <span>
            <TrendUp size={15} weight="bold" /> Em alta
          </span>
        </button>
        {topics.map((t) => (
          <button key={t.query} type="button" data-pick className="gif-topic" onClick={() => onQuery(t.query)}>
            {t.preview && art(t.preview)}
            <span>{t.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function GifResults({ query, onPick }: { query: string; onPick: (g: Gif) => void }) {
  const [items, setItems] = useState<GifItem[]>([]);
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [error, setError] = useState('');
  const more = useRef(false);
  const page = useRef(1);
  const busy = useRef(false);
  /** cada busca nova invalida a resposta da anterior */
  const run = useRef(0);

  const load = async (next: number, mine: number) => {
    busy.current = true;
    try {
      const r = await findGifs(query, next);
      if (run.current !== mine) return;
      page.current = next;
      more.current = r.more;
      setItems((old) => (next === 1 ? r.items : [...old, ...r.items.filter((x) => !old.some((o) => o.url === x.url))]));
      setState('ok');
    } catch (err: any) {
      if (run.current !== mine) return;
      more.current = false;
      if (next > 1) return; // o que já apareceu continua na tela
      setError(err.message);
      setState('error');
    } finally {
      if (run.current === mine) busy.current = false;
    }
  };

  // espera a pessoa parar de digitar
  useEffect(() => {
    const mine = ++run.current;
    setState('loading');
    const t = setTimeout(() => void load(1, mine), query ? 320 : 0);
    return () => {
      clearTimeout(t);
      run.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  return (
    <div
      className={`picker-body${state === 'loading' && items.length ? ' is-loading' : ''}`}
      onKeyDown={arrows}
      aria-busy={state === 'loading'}
      onScroll={(e) => {
        const el = e.currentTarget;
        if (more.current && !busy.current && el.scrollHeight - el.scrollTop - el.clientHeight < 500) void load(page.current + 1, run.current);
      }}
    >
      {state === 'error' ? (
        <p className="picker-empty">
          {error}{' '}
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setState('loading');
              void load(1, run.current);
            }}
          >
            Tentar de novo
          </button>
        </p>
      ) : state === 'ok' && !items.length ? (
        <p className="picker-empty">Nenhum GIF para "{query}". Tente outra palavra.</p>
      ) : items.length ? (
        <GifWall
          items={items}
          onPick={(g) => {
            gifSent(g, query);
            onPick(g);
          }}
        />
      ) : (
        <div className="gif-wall" aria-hidden="true">
          {[
            [110, 150, 130],
            [150, 96, 160],
          ].map((col, i) => (
            <div key={i}>
              {col.map((h) => (
                <i key={h} className="gif-ghost" style={{ height: h }} />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Duas colunas: cada GIF entra na mais curta, na ordem em que vieram. */
function GifWall({ items, onPick }: { items: GifItem[]; onPick: (g: GifItem) => void }) {
  const favs = useGifFavs((s) => s.list);
  const cols: GifItem[][] = [[], []];
  const tall = [0, 0];
  for (const it of items) {
    const c = tall[0] <= tall[1] ? 0 : 1;
    cols[c].push(it);
    tall[c] += it.height / it.width;
  }
  return (
    <div className="gif-wall">
      {cols.map((col, i) => (
        <div key={i}>
          {col.map((g) => (
            <div key={g.url} className="gif-cell" style={{ aspectRatio: `${g.width} / ${g.height}` }}>
              <button type="button" data-pick onClick={() => onPick(g)} aria-label={g.title ? `Mandar GIF: ${g.title}` : 'Mandar GIF'}>
                <img src={g.preview} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} />
              </button>
              <FavButton on={favs.some((x) => x.url === g.url)} onClick={() => toggleFav(g)} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function FavButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`gif-fav${on ? ' is-on' : ''}`} onClick={onClick} aria-pressed={on} aria-label={on ? 'Tirar dos favoritos' : 'Guardar nos favoritos'}>
      <Star size={14} weight={on ? 'fill' : 'bold'} />
    </button>
  );
}

// --------------------------------------------------------- botões do campo --
export function PickerButtons({
  open,
  canGif,
  onToggle,
  boxRef,
}: {
  open: PickerTab | null;
  canGif: boolean;
  onToggle: (t: PickerTab) => void;
  boxRef: RefObject<HTMLSpanElement | null>;
}) {
  return (
    <span className="picker-btns" ref={boxRef}>
      {canGif && (
        <button type="button" className={`icon-btn${open === 'gif' ? ' is-active' : ''}`} aria-label="Mandar GIF" data-tip="GIFs" aria-expanded={open === 'gif'} onClick={() => onToggle('gif')}>
          <GifIcon size={22} weight="bold" />
        </button>
      )}
      <button type="button" className={`icon-btn${open === 'emoji' ? ' is-active' : ''}`} aria-label="Pôr emoji" data-tip="Emojis" aria-expanded={open === 'emoji'} onClick={() => onToggle('emoji')}>
        <Smiley size={21} weight={open === 'emoji' ? 'fill' : 'bold'} />
      </button>
    </span>
  );
}

// ------------------------------------------------------------- na mensagem --
export function MessageGif({ gif }: { gif: Gif }) {
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const fav = useGifFavs((s) => s.list.some((x) => x.url === gif.url));
  const hasSearch = useStore((s) => Boolean(s.gifs));
  const scale = Math.min(1.6, 360 / gif.width, 280 / gif.height);
  return (
    <div className={`msg-gif is-${state}`} style={{ width: Math.max(90, Math.round(gif.width * scale)), aspectRatio: `${gif.width} / ${gif.height}` }}>
      {state === 'error' ? (
        <span className="msg-image-fail">GIF indisponível</span>
      ) : (
        <img
          src={gif.url}
          alt={gif.title || 'GIF'}
          title={gif.title || undefined}
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onLoad={() => setState('ok')}
          onError={() => setState('error')}
        />
      )}
      {hasSearch && state === 'ok' && <FavButton on={fav} onClick={() => toggleFav(gif)} />}
    </div>
  );
}
