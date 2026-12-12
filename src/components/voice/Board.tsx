// O quadro de ideias no palco da sala: uma folha milimetrada onde a sala
// desenha junto. São dois canvas: os traços prontos embaixo e, por cima, o que
// está sendo feito agora (o meu e o dos outros).
import { ArrowUUpLeft, DownloadSimple, Eraser, Highlighter, PencilSimple, TextT, Trash, X } from '@phosphor-icons/react';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointer } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { BOARD, distanceTo, INKS, MARKER, PEN, TEXT, type Stroke } from '../../../shared/board.ts';
import type { ID } from '../../../shared/protocol.ts';
import { addStroke, clearBoard, closeBoard, eraseStrokes, iCanDraw, isBoss, sendLive, setBoardRule, undoStroke, useBoard, type BoardTool } from '../../lib/board.ts';
import { get, openModal, roomName, toast, useStore, voiceIn } from '../../lib/store.ts';
import { Avatar, Button, IconButton, Segmented } from '../ui/index.tsx';

/** O quadro desta sala está aberto e eu não escondi? */
export const useBoardStage = (channelId: ID) => useBoard((s) => s.board?.channelId === channelId && !s.hidden);

const TOOLS: { id: BoardTool; label: string; icon: typeof PencilSimple }[] = [
  { id: 'pen', label: 'Caneta', icon: PencilSimple },
  { id: 'marker', label: 'Marca-texto', icon: Highlighter },
  { id: 'text', label: 'Texto', icon: TextT },
  { id: 'eraser', label: 'Borracha', icon: Eraser },
];
const SIZES = ['Fino', 'Médio', 'Grosso'];
const PAPER = '#f3efe3';
const FONT = (size: number) => `650 ${TEXT[size]}px 'Archivo Variable', Archivo, 'Segoe UI', sans-serif`;

// ------------------------------------------------------------- desenhar ----
function paint(c: CanvasRenderingContext2D, s: Stroke) {
  const ink = INKS[s.ink]!.color;
  c.save();
  if (s.tool === 'text') {
    c.font = FONT(s.size);
    c.textBaseline = 'top';
    c.fillStyle = ink;
    c.fillText(s.text ?? '', s.pts[0]!, s.pts[1]!);
    return c.restore();
  }
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = ink;
  c.lineWidth = s.tool === 'marker' ? MARKER[s.size]! : PEN[s.size]!;
  if (s.tool === 'marker') {
    c.globalAlpha = 0.34;
    c.globalCompositeOperation = 'multiply'; // deixa ler o que está embaixo
  }
  const p = s.pts;
  c.beginPath();
  c.moveTo(p[0]!, p[1]!);
  if (p.length === 2) c.lineTo(p[0]! + 0.1, p[1]!);
  // curva pelos meios dos pontos: o traço sai liso mesmo com poucos pontos
  for (let i = 2; i < p.length - 2; i += 2) c.quadraticCurveTo(p[i]!, p[i + 1]!, (p[i]! + p[i + 2]!) / 2, (p[i + 1]! + p[i + 3]!) / 2);
  if (p.length > 2) c.lineTo(p[p.length - 2]!, p[p.length - 1]!);
  c.stroke();
  c.restore();
}

let ruler: CanvasRenderingContext2D | null = null;
/** A borracha encostou neste traço? */
function touches(s: Stroke, x: number, y: number) {
  if (s.tool !== 'text') return distanceTo(s.pts, x, y) < 12 + (s.tool === 'marker' ? MARKER : PEN)[s.size]! / 2;
  ruler ??= document.createElement('canvas').getContext('2d')!;
  ruler.font = FONT(s.size);
  const [tx, ty] = s.pts as [number, number];
  return x > tx - 8 && x < tx + ruler.measureText(s.text ?? '').width + 8 && y > ty - 8 && y < ty + TEXT[s.size]! + 8;
}

/** Ajusta o canvas à tela e devolve o contexto já em "pontos da folha". */
function ready(el: HTMLCanvasElement) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(el.clientWidth * dpr);
  const h = Math.round(el.clientHeight * dpr);
  if (!w || !h) return null;
  if (el.width !== w || el.height !== h) (el.width = w), (el.height = h);
  const c = el.getContext('2d')!;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, w, h);
  c.setTransform(w / BOARD.w, 0, 0, h / BOARD.h, 0, 0);
  return c;
}

function saveImage(strokes: Stroke[], name: string) {
  const el = document.createElement('canvas');
  el.width = BOARD.w;
  el.height = BOARD.h;
  const c = el.getContext('2d')!;
  c.fillStyle = PAPER;
  c.fillRect(0, 0, BOARD.w, BOARD.h);
  for (const s of strokes) paint(c, s);
  el.toBlob((blob) => {
    if (!blob) return toast('Não deu para gerar a imagem.', 'error');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `quadro-${name}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  });
}

// ----------------------------------------------------------------- a mesa --
export function BoardTable({ channelId }: { channelId: ID }) {
  const board = useBoard((s) => s.board);
  // o cargo pode mudar com o quadro aberto
  const boss = useStore(() => Boolean(board && isBoss(board)));
  if (!board || board.channelId !== channelId) return null;
  const draws = iCanDraw(board);
  return (
    <section className="board" aria-label="Quadro de ideias">
      <div className="board-in">
        <Sheet draws={draws} boss={boss} />
        <aside className="board-side">
          {draws ? <Kit boss={boss} /> : <p className="board-note">Por enquanto, só quem {roomName(get(), board.host, 'a pessoa que abriu')} escolheu desenha aqui.</p>}
          <Guests channelId={channelId} boss={boss} />
          <Actions boss={boss} draws={draws} />
        </aside>
      </div>
    </section>
  );
}

function Sheet({ draws, boss }: { draws: boolean; boss: boolean }) {
  const done = useRef<HTMLCanvasElement>(null);
  const wet = useRef<HTMLCanvasElement>(null);
  const tool = useBoard((s) => s.tool);
  const ink = useBoard((s) => s.ink);
  const size = useBoard((s) => s.size);
  const live = useBoard((s) => s.live);
  const channelId = useBoard((s) => s.board!.channelId);
  const mine = useRef<Omit<Stroke, 'by'> | null>(null);
  const [writing, setWriting] = useState<{ x: number; y: number } | null>(null);

  const drawDone = useCallback(() => {
    const c = ready(done.current!);
    if (c) for (const s of useBoard.getState().board?.strokes ?? []) paint(c, s);
  }, []);
  const drawWet = useCallback(() => {
    const c = ready(wet.current!);
    if (!c) return;
    const u = useBoard.getState();
    for (const s of [...u.pending, ...Object.values(u.live)]) paint(c, s);
    if (mine.current) paint(c, { ...mine.current, by: null });
  }, []);

  useEffect(() => {
    let raf = 0;
    let dirty = { done: true, wet: true };
    const run = () => {
      raf = 0;
      if (dirty.done) drawDone();
      if (dirty.wet) drawWet();
      dirty = { done: false, wet: false };
    };
    const queue = () => (raf ||= requestAnimationFrame(run));
    const off = useBoard.subscribe((s, before) => {
      if (s.board?.strokes !== before.board?.strokes) dirty.done = true;
      if (s.live !== before.live || s.pending !== before.pending) dirty.wet = true;
      if (dirty.done || dirty.wet) queue();
    });
    const ro = new ResizeObserver(() => {
      dirty = { done: true, wet: true };
      queue();
    });
    ro.observe(done.current!);
    // a fonte do texto pode chegar depois do primeiro desenho
    document.fonts.ready.then(() => ((dirty.done = true), queue()));
    queue();
    return () => {
      off();
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [drawDone, drawWet]);

  // perdi a vez no meio do traço, ou troquei de ferramenta escrevendo
  useEffect(() => {
    if (!draws) mine.current = null;
    if (!draws || tool !== 'text') setWriting(null);
  }, [draws, tool]);

  useEffect(() => {
    if (!draws) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.code !== 'KeyZ') return;
      if ((e.target as HTMLElement).closest?.('input, textarea, [contenteditable=true], [role=dialog]')) return;
      e.preventDefault();
      undoStroke();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [draws]);

  const at = (e: { clientX: number; clientY: number }) => {
    const r = wet.current!.getBoundingClientRect();
    return {
      x: Math.round(Math.max(0, Math.min(BOARD.w, ((e.clientX - r.left) / r.width) * BOARD.w))),
      y: Math.round(Math.max(0, Math.min(BOARD.h, ((e.clientY - r.top) / r.height) * BOARD.h))),
    };
  };

  const sent = useRef(0);
  const warned = useRef(false);
  const rub = (x: number, y: number) => {
    const me = get().me?.id;
    const hit = (useBoard.getState().board?.strokes ?? []).filter((s) => touches(s, x, y));
    const own = hit.filter((s) => boss || s.by === me);
    if (hit.length && !own.length && !warned.current) {
      warned.current = true;
      toast('Esse é de outra pessoa. Você apaga os seus; quem abriu o quadro apaga qualquer um.');
    }
    eraseStrokes(own.map((s) => s.id));
  };
  const finish = () => {
    const s = mine.current;
    mine.current = null;
    if (s) addStroke(s);
  };
  const begin = (pts: number[]) => {
    mine.current = { id: crypto.randomUUID(), tool: tool as 'pen' | 'marker', ink, size, pts };
  };

  const onDown = (e: ReactPointer<HTMLCanvasElement>) => {
    if (!draws || e.button !== 0) return;
    const { x, y } = at(e);
    if (tool === 'text') {
      e.preventDefault(); // senão o campo novo perde o foco na hora
      return setWriting({ x, y: Math.max(0, y - TEXT[size]! / 2) });
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    if (tool === 'eraser') return rub(x, y);
    begin([x, y]);
    drawWet();
  };
  const onMove = (e: ReactPointer<HTMLCanvasElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const path = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const ev of path.length ? path : [e.nativeEvent]) {
      const { x, y } = at(ev);
      if (tool === 'eraser') {
        rub(x, y);
        continue;
      }
      const s = mine.current;
      if (!s) return;
      const [lx, ly] = s.pts.slice(-2) as [number, number];
      if (Math.hypot(x - lx, y - ly) < 3) continue;
      s.pts.push(x, y);
      // traço comprido vira dois, emendados
      if (s.pts.length >= BOARD.strokeMax) {
        finish();
        begin([x, y]);
      }
    }
    if (!mine.current) return;
    drawWet();
    const now = performance.now();
    if (now - sent.current > 80) {
      sent.current = now;
      sendLive(mine.current);
    }
  };

  return (
    <div className={`board-sheet is-${draws ? tool : 'watch'}`}>
      <canvas ref={done} />
      <canvas ref={wet} aria-label="Folha de desenho" role="img" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={finish} onPointerCancel={finish} />
      {Object.entries(live).map(([id, s]) => (
        <span key={id} className="board-hand" style={{ left: `${(s.pts.at(-2)! / BOARD.w) * 100}%`, top: `${(s.pts.at(-1)! / BOARD.h) * 100}%`, background: INKS[s.ink]!.color }}>
          {roomName(get(), id)}
        </span>
      ))}
      {writing && (
        <input
          key={`${writing.x}:${writing.y}`}
          autoFocus
          className="board-write"
          maxLength={BOARD.textMax}
          aria-label="Texto do quadro"
          placeholder="Escreva e dê Enter"
          style={{ left: `${(writing.x / BOARD.w) * 100}%`, top: `${(writing.y / BOARD.h) * 100}%`, color: INKS[ink]!.color, '--text': TEXT[size]! / BOARD.w } as CSSProperties}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') {
              e.currentTarget.value = '';
              setWriting(null);
            } else if (e.key === 'Enter') e.currentTarget.blur();
          }}
          onBlur={(e) => {
            const text = e.currentTarget.value.trim();
            if (text) addStroke({ id: crypto.randomUUID(), tool: 'text', ink, size, pts: [writing.x, writing.y], text });
            setWriting((w) => (w === writing ? null : w));
          }}
        />
      )}
      <EmptyHint channelId={channelId} draws={draws} writing={Boolean(writing)} />
    </div>
  );
}

function EmptyHint({ draws, writing }: { channelId: ID; draws: boolean; writing: boolean }) {
  const empty = useBoard((s) => !s.board?.strokes.length && !s.pending.length && !Object.keys(s.live).length);
  if (!empty || writing) return null;
  return <p className="board-empty">{draws ? 'Folha em branco. Desenhe, escreva, rabisque o plano.' : 'Folha em branco, por enquanto.'}</p>;
}

// --------------------------------------------------------------- ao lado ---
function Kit({ boss }: { boss: boolean }) {
  const { tool, ink, size } = useBoard(useShallow((s) => ({ tool: s.tool, ink: s.ink, size: s.size })));
  const pick = (patch: Partial<{ tool: BoardTool; ink: number; size: number }>) => useBoard.setState(patch);
  return (
    <div className="board-kit">
      <div className="board-tools" role="radiogroup" aria-label="Ferramenta">
        {TOOLS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" role="radio" aria-checked={tool === id} aria-label={label} data-tip={label} onClick={() => pick({ tool: id })}>
            <Icon size={20} weight={tool === id ? 'fill' : 'bold'} />
          </button>
        ))}
      </div>
      {tool === 'eraser' ? (
        <p className="board-note">{boss ? 'Passe por cima para apagar. Você apaga o de qualquer pessoa.' : 'Passe por cima dos seus traços para apagar.'}</p>
      ) : (
        <>
          <div className="board-inks" role="radiogroup" aria-label="Tinta">
            {INKS.map((k, i) => (
              <button key={k.name} type="button" role="radio" aria-checked={ink === i} aria-label={k.name} data-tip={k.name} style={{ color: k.color }} onClick={() => pick({ ink: i })}>
                {/* um rabisco de teste de cada caneta */}
                <svg viewBox="0 0 30 22" width={30} height={22} aria-hidden="true">
                  <path d="M4 15C7 5 10 5 11 11s3 7 5 0 5-7 5-1 2 6 5 3" />
                </svg>
              </button>
            ))}
          </div>
          <div className="board-sizes" role="radiogroup" aria-label="Espessura">
            {SIZES.map((label, i) => (
              <button key={label} type="button" role="radio" aria-checked={size === i} aria-label={label} data-tip={label} onClick={() => pick({ size: i })}>
                {tool === 'text' ? <b style={{ fontSize: 12 + i * 5 }}>a</b> : <i style={{ height: 2 + i * 4 }} />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Guests({ channelId, boss }: { channelId: ID; boss: boolean }) {
  const { rule, allowed, host } = useBoard(useShallow((s) => ({ rule: s.board!.rule, allowed: s.board!.allowed, host: s.board!.host })));
  const people = useStore(useShallow((s) => voiceIn(s, channelId).map((v) => v.userId)));
  const users = useStore((s) => s.users);
  if (!boss) return null;
  const others = people.filter((id) => id !== host && id !== get().me?.id);
  return (
    <div className="board-guests">
      <Segmented
        label="Quem desenha"
        value={rule}
        onChange={(r) => setBoardRule(r, allowed)}
        options={[
          { value: 'all', label: 'Todos desenham' },
          { value: 'some', label: 'Eu escolho' },
        ]}
      />
      {rule === 'some' && (
        <ul>
          {others.length === 0 && <li className="board-note">Ninguém mais na sala.</li>}
          {others.map((id) => {
            const on = allowed.includes(id);
            return (
              <li key={id}>
                <button type="button" aria-pressed={on} onClick={() => setBoardRule('some', on ? allowed.filter((a) => a !== id) : [...allowed, id])}>
                  <Avatar user={users[id]} size={24} ring="var(--ink-1)" />
                  <span className="grow">{roomName(get(), id)}</span>
                  <small>{on ? 'desenha' : 'só assiste'}</small>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Actions({ boss, draws }: { boss: boolean; draws: boolean }) {
  const strokes = useBoard((s) => s.board!.strokes);
  const channel = useStore((s) => s.channels[useBoard.getState().board?.channelId ?? '']?.name ?? 'sala');
  const mine = strokes.some((s) => s.by === get().me?.id);
  return (
    <div className="board-actions">
      {draws && (
        <IconButton label="Desfazer (Ctrl+Z)" disabled={!mine} onClick={undoStroke}>
          <ArrowUUpLeft size={18} weight="bold" />
        </IconButton>
      )}
      <IconButton label="Salvar como imagem" disabled={!strokes.length} onClick={() => saveImage(strokes, channel)}>
        <DownloadSimple size={18} weight="bold" />
      </IconButton>
      {boss && (
        <IconButton
          label="Limpar a folha"
          danger
          disabled={!strokes.length}
          onClick={() =>
            openModal({
              kind: 'confirm',
              title: 'Limpar a folha?',
              body: 'Some o desenho de todo mundo, e não dá para desfazer. Se quiser guardar, salve como imagem antes.',
              confirm: 'Limpar',
              danger: true,
              onConfirm: clearBoard,
            })
          }
        >
          <Trash size={18} weight="bold" />
        </IconButton>
      )}
      <span className="grow" />
      {boss ? (
        <Button size="sm" onClick={closeBoard}>
          Fechar para todos
        </Button>
      ) : (
        <IconButton label="Esconder o quadro" tipSide="left" onClick={() => useBoard.setState({ hidden: true })}>
          <X size={18} weight="bold" />
        </IconButton>
      )}
    </div>
  );
}
