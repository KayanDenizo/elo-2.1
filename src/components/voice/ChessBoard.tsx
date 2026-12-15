// O tabuleiro em si, sem saber de onde vem a partida: na sala, contra o robô,
// revendo um jogo ou na Academia. Mostra a posição, deixa mexer quem pode
// (clique, arrastar ou teclado), desliza a peça do lance que acabou de
// acontecer, desenha setas (as do motor e as que a pessoa faz com o botão
// direito) e segura as camadas por cima (promoção, o edit do mate).
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKey, type PointerEvent as ReactPointer, type ReactNode } from 'react';
import { colorOf, inCheck, kingSquare, legalMoves, squareName, toFen, type Color, type Move, type Position, type Promo } from '../../../shared/chess.ts';
import { Piece, pieceName } from './ChessPieces.tsx';

export type ArrowTone = 'brand' | 'good' | 'bad' | 'hint' | 'user' | 'alt';
export interface Arrow {
  from: number;
  to: number;
  tone?: ArrowTone;
}
export type Mark = 'star' | 'good' | 'bad' | 'hint' | 'ring';

export interface BoardViewProps {
  pos: Position;
  perspective: Color;
  /** quem pode mexer agora: uma cor, as duas (tabuleiro livre) ou ninguém */
  movable: Color | 'both' | null;
  onMove?: (m: Move) => void;
  /** os lances possíveis, se não forem os de sempre (ex.: só uma peça andando) */
  movesOf?: (p: Position) => Move[];
  last?: { from: number; to: number } | null;
  arrows?: Arrow[];
  marks?: Partial<Record<number, Mark>>;
  /** rei caído (e se é para ver ele caindo agora) */
  fallen?: { sq: number; live: boolean } | null;
  /** onda do mate saindo desta casa */
  ripple?: number | null;
  /** muda quando a pessoa erra: o tabuleiro balança */
  wrong?: number;
  className?: string;
  style?: CSSProperties;
  label?: string;
  children?: ReactNode;
}

interface Slide {
  key: string;
  /** casa onde a peça chegou → de quantas casas ela veio (na tela) */
  from: Map<number, { dx: number; dy: number }>;
  taken: { sq: number; piece: string } | null;
}

let slideSeq = 0;
const visual = (sq: number, perspective: Color) => {
  const r = sq >> 3;
  const f = sq & 7;
  return perspective === 'w' ? { x: f, y: r } : { x: 7 - f, y: 7 - r };
};

/** O lance que levou de `before` a `after` (se foi um só), para a peça deslizar. */
function slideOf(before: Position, after: Position, last: BoardViewProps['last'], perspective: Color, dropped: number | null): Slide | null {
  if (!last) return null;
  const moved = before.board[last.from];
  const now = after.board[last.to];
  if (!moved || !now || after.board[last.from] || colorOf(moved) !== colorOf(now)) return null;
  if (moved !== now && moved.toLowerCase() !== 'p') return null;
  const from = new Map<number, { dx: number; dy: number }>();
  const add = (a: number, b: number) => {
    const va = visual(a, perspective);
    const vb = visual(b, perspective);
    from.set(b, { dx: va.x - vb.x, dy: va.y - vb.y });
  };
  if (dropped !== last.to) add(last.from, last.to);
  // roque: a torre vem junto
  if (moved.toLowerCase() === 'k' && Math.abs((last.from & 7) - (last.to & 7)) === 2) {
    const row = last.from & ~7;
    const king = (last.to & 7) === 6;
    add(row + (king ? 7 : 0), row + (king ? 5 : 3));
  }
  const prey = before.board[last.to];
  return { key: `s${++slideSeq}`, from, taken: prey && colorOf(prey) !== colorOf(moved) ? { sq: last.to, piece: prey } : null };
}

export function BoardView({ pos, perspective, movable, onMove, movesOf, last, arrows, marks, fallen, ripple, wrong, className, style, label, children }: BoardViewProps) {
  // a mesma posição pode chegar como outro objeto a cada desenho: compara pelo FEN
  const fen = toFen(pos);
  const canMove = movable !== null && (movable === 'both' || movable === pos.turn);
  const moves = useMemo(() => (canMove ? (movesOf ?? legalMoves)(pos) : []), [canMove, fen, movesOf]);
  const [selected, setSelected] = useState<number | null>(null);
  const [promo, setPromo] = useState<{ from: number; to: number } | null>(null);
  const [cursor, setCursor] = useState(() => kingSquare(pos, perspective) >= 0 ? kingSquare(pos, perspective) : perspective === 'w' ? 60 : 4);
  const [drawn, setDrawn] = useState<Arrow[]>([]);
  const [rings, setRings] = useState<number[]>([]);
  useEffect(() => {
    setSelected(null);
    setPromo(null);
  }, [fen]);

  // a peça do último lance desliza de onde veio (se arrastou, já está lá)
  const dropped = useRef<number | null>(null);
  const seen = useRef<{ fen: string; pos: Position; slide: Slide | null; perspective: Color }>({ fen, pos, slide: null, perspective });
  if (seen.current.fen !== fen) {
    const slide = seen.current.perspective === perspective ? slideOf(seen.current.pos, pos, last, perspective, dropped.current) : null;
    seen.current = { fen, pos, slide, perspective };
    dropped.current = null;
  }
  const [bounce, setBounce] = useState<Slide | null>(null);
  const slide = bounce ?? seen.current.slide;

  const checkSq = inCheck(pos) ? kingSquare(pos, pos.turn) : -1;
  const targets = selected === null ? [] : moves.filter((m) => m.from === selected);
  const mine = (sq: number) => {
    const x = pos.board[sq];
    return Boolean(x) && canMove && colorOf(x!) === pos.turn;
  };

  const commit = (m: Move) => {
    setSelected(null);
    setPromo(null);
    onMove?.(m);
  };
  const tryMove = (from: number, to: number) => {
    const options = moves.filter((m) => m.from === from && m.to === to);
    if (!options.length) {
      setSelected(mine(to) && to !== from ? to : null);
      return false;
    }
    if (options.some((m) => m.promo)) setPromo({ from, to });
    else commit(options[0]);
    return true;
  };
  const click = (sq: number) => {
    setDrawn([]);
    setRings([]);
    if (!canMove) return;
    setCursor(sq);
    if (selected !== null && selected !== sq && targets.some((m) => m.to === sq)) {
      tryMove(selected, sq);
      return;
    }
    setSelected(mine(sq) && selected !== sq ? sq : null);
  };

  // arrastar a peça (botão esquerdo) e desenhar setas (botão direito)
  const boardRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ from: number; x: number; y: number; moved: boolean } | null>(null);
  const [ghost, setGhost] = useState<{ piece: string; x: number; y: number; size: number } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const suppressClick = useRef(false);
  const sqAt = (x: number, y: number) => {
    const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-sq]');
    return el && boardRef.current?.contains(el) ? Number(el.dataset.sq) : null;
  };
  const onPointerDown = (e: ReactPointer, sq: number) => {
    if (e.button === 2) {
      const onUp = (ev: PointerEvent) => {
        window.removeEventListener('pointerup', onUp);
        const to = sqAt(ev.clientX, ev.clientY);
        if (to === null) return;
        if (to === sq) setRings((r) => (r.includes(sq) ? r.filter((x) => x !== sq) : [...r, sq]));
        else setDrawn((a) => (a.some((x) => x.from === sq && x.to === to) ? a.filter((x) => !(x.from === sq && x.to === to)) : [...a, { from: sq, to, tone: 'user' }]));
      };
      window.addEventListener('pointerup', onUp);
      return;
    }
    if (!mine(sq) || e.button !== 0) return;
    drag.current = { from: sq, x: e.clientX, y: e.clientY, moved: false };
    const size = (boardRef.current?.getBoundingClientRect().width ?? 480) / 8;
    const onMove = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      if (!d.moved && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 5) return;
      d.moved = true;
      setSelected(d.from);
      setGhost({ piece: pos.board[d.from]!, x: ev.clientX, y: ev.clientY, size });
      setHover(sqAt(ev.clientX, ev.clientY));
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const d = drag.current;
      drag.current = null;
      setGhost(null);
      setHover(null);
      if (!d?.moved) return;
      suppressClick.current = true;
      const to = sqAt(ev.clientX, ev.clientY);
      if (to !== null && to !== d.from && moves.some((m) => m.from === d.from && m.to === to)) {
        dropped.current = to;
        tryMove(d.from, to);
        return;
      }
      // largou fora: a peça volta deslizando para a casa dela
      const rect = boardRef.current?.getBoundingClientRect();
      if (!rect) return;
      const v = visual(d.from, perspective);
      const dx = (ev.clientX - rect.left) / size - (v.x + 0.5);
      const dy = (ev.clientY - rect.top) / size - (v.y + 0.5);
      if (Math.hypot(dx, dy) < 0.4) return;
      setBounce({ key: `b${++slideSeq}`, from: new Map([[d.from, { dx, dy }]]), taken: null });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  useEffect(() => {
    if (!bounce) return;
    const t = setTimeout(() => setBounce(null), 260);
    return () => clearTimeout(t);
  }, [bounce]);

  // errou: balança
  const [shaking, setShaking] = useState(false);
  const firstWrong = useRef(wrong);
  useEffect(() => {
    if (wrong === firstWrong.current) return;
    setShaking(true);
    const t = setTimeout(() => setShaking(false), 420);
    return () => clearTimeout(t);
  }, [wrong]);

  // teclado: setas andam pelas casas (no sentido de quem olha), Enter joga
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: ReactKey, sq: number) => {
    const flip = perspective === 'b' ? -1 : 1;
    const step: Record<string, number> = { ArrowUp: -8 * flip, ArrowDown: 8 * flip, ArrowLeft: -1 * flip, ArrowRight: 1 * flip };
    if (e.key === 'Escape') {
      setSelected(null);
      return;
    }
    if (!(e.key in step)) return;
    e.preventDefault();
    const next = sq + step[e.key];
    const sameRow = e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? next >> 3 === sq >> 3 : true;
    if (next < 0 || next > 63 || !sameRow) return;
    setCursor(next);
    refs.current[next]?.focus();
  };

  const order = perspective === 'w' ? [...Array(64).keys()] : [...Array(64).keys()].reverse();
  const reach = (sq: number) => (ripple == null ? 0 : Math.max(Math.abs((sq >> 3) - (ripple >> 3)), Math.abs((sq & 7) - (ripple & 7))));
  const allArrows = [...(arrows ?? []), ...drawn];
  const allRings = rings;

  return (
    <div
      ref={boardRef}
      className={['chess-board', canMove && 'is-my-turn', ripple != null && 'is-mate', shaking && 'is-wrong', ghost && 'is-dragging', className].filter(Boolean).join(' ')}
      style={style}
      role="group"
      aria-label={label ?? `Tabuleiro${canMove ? ', sua vez. Setas andam pelas casas, Enter escolhe' : ''}`}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="chess-grid">
        {order.map((sq, i) => {
          const r = sq >> 3;
          const f = sq & 7;
          const piece = pos.board[sq];
          const target = targets.find((m) => m.to === sq);
          const name = squareName(sq);
          const mark = marks?.[sq];
          const from = slide?.from.get(sq);
          const label = `${name}, ${piece ? pieceName(piece) : 'vazia'}${mark === 'star' ? ', estrela' : ''}${target ? ', pode jogar aqui' : ''}${selected === sq ? ', selecionada' : ''}`;
          const pieceClass = ghost && selected === sq ? 'is-lifted' : fallen && sq === fallen.sq ? (fallen.live ? 'is-falling' : 'is-fallen') : from ? 'is-sliding' : '';
          return (
            <button
              key={sq}
              ref={(el) => {
                refs.current[sq] = el;
              }}
              type="button"
              data-sq={sq}
              tabIndex={sq === cursor ? 0 : -1}
              style={ripple != null ? ({ '--far': reach(sq) } as CSSProperties) : undefined}
              aria-label={label}
              className={[
                'sq',
                (r + f) % 2 === 0 ? 'is-light' : 'is-dark',
                selected === sq && 'is-selected',
                last && (sq === last.from || sq === last.to) && 'is-last',
                sq === checkSq && 'is-check',
                target && (piece || target.ep ? 'is-capture' : 'is-target'),
                hover === sq && target && 'is-hover',
                mark && mark !== 'star' && `is-mark-${mark}`,
              ]
                .filter(Boolean)
                .join(' ')}
              onPointerDown={(e) => onPointerDown(e, sq)}
              onClick={() => {
                if (suppressClick.current) {
                  suppressClick.current = false;
                  return;
                }
                click(sq);
              }}
              onKeyDown={(e) => onKey(e, sq)}
            >
              {i % 8 === 0 && <span className="sq-rank">{8 - r}</span>}
              {i >= 56 && <span className="sq-file">{'abcdefgh'[f]}</span>}
              {mark === 'star' && !piece && <Star />}
              {slide?.taken?.sq === sq && <Piece key={`t${slide.key}`} piece={slide.taken.piece} className="is-taken" />}
              {piece && (
                <Piece
                  key={from ? `${slide!.key}-${sq}` : 'p'}
                  piece={piece}
                  className={pieceClass}
                  style={from ? ({ '--dx': from.dx, '--dy': from.dy } as CSSProperties) : undefined}
                />
              )}
            </button>
          );
        })}
        {(allArrows.length > 0 || allRings.length > 0) && <Arrows arrows={allArrows} rings={allRings} perspective={perspective} />}
      </div>
      {promo && (
        <div className="chess-promo" role="dialog" aria-label="Promover o peão para">
          <p>Promover para</p>
          <div>
            {(['q', 'r', 'b', 'n'] as Promo[]).map((p) => (
              <button
                key={p}
                type="button"
                aria-label={pieceName(pos.turn === 'w' ? p.toUpperCase() : p)}
                onClick={() => {
                  const m = moves.find((x) => x.from === promo.from && x.to === promo.to && x.promo === p);
                  if (m) commit(m);
                }}
              >
                <Piece piece={pos.turn === 'w' ? p.toUpperCase() : p} />
              </button>
            ))}
          </div>
          <button type="button" className="link-btn" onClick={() => setPromo(null)}>
            Cancelar
          </button>
        </div>
      )}
      {children}
      {ghost && (
        <div className="chess-ghost" style={{ left: ghost.x, top: ghost.y, width: ghost.size, height: ghost.size } as CSSProperties} aria-hidden="true">
          <Piece piece={ghost.piece} />
        </div>
      )}
    </div>
  );
}

function Star() {
  return (
    <svg className="sq-star" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.6l2.8 6 6.5.7-4.9 4.4 1.4 6.4L12 16.8 6.2 20.1l1.4-6.4L2.7 9.3l6.5-.7z" />
    </svg>
  );
}

/** Setas e círculos por cima das casas (coordenadas de tela: 8×8). */
function Arrows({ arrows, rings, perspective }: { arrows: Arrow[]; rings: number[]; perspective: Color }) {
  const c = (sq: number) => {
    const v = visual(sq, perspective);
    return { x: v.x + 0.5, y: v.y + 0.5 };
  };
  return (
    <svg className="chess-arrows" viewBox="0 0 8 8" aria-hidden="true">
      <defs>
        {(['brand', 'good', 'bad', 'hint', 'user', 'alt'] as ArrowTone[]).map((t) => (
          <marker key={t} id={`head-${t}`} className={`is-${t}`} viewBox="0 0 10 10" refX="3.2" refY="5" markerWidth="3.4" markerHeight="3.4" orient="auto">
            <path d="M0 0L10 5L0 10z" />
          </marker>
        ))}
      </defs>
      {rings.map((sq) => {
        const p = c(sq);
        return <circle key={`r${sq}`} className="is-user" cx={p.x} cy={p.y} r="0.44" />;
      })}
      {arrows.map((a, i) => {
        const p = c(a.from);
        const q = c(a.to);
        const len = Math.hypot(q.x - p.x, q.y - p.y);
        // a ponta para antes do centro da casa, para não cobrir a peça toda
        const k = (len - 0.32) / len;
        const tone = a.tone ?? 'brand';
        return <line key={`${a.from}-${a.to}-${i}`} className={`is-${tone}`} x1={p.x} y1={p.y} x2={p.x + (q.x - p.x) * k} y2={p.y + (q.y - p.y) * k} markerEnd={`url(#head-${tone})`} />;
      })}
    </svg>
  );
}
