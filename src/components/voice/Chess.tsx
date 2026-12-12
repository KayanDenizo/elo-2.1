// Xadrez na tela: o convite, o tabuleiro no palco da sala (para quem joga e
// para quem assiste) e o cartão no canto quando você sai da sala no meio da
// partida. As regras e o relógio ficam no servidor; aqui só se mostra e se
// manda o lance.
import { ArrowLeft, ArrowUUpLeft, Eye, Flag, Handshake, X } from '@phosphor-icons/react';
import { useEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKey, type PointerEvent as ReactPointer } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  colorOf,
  fromUci,
  inCheck,
  kingSquare,
  legalMoves,
  makeMove,
  parseFen,
  san,
  squareIndex,
  squareName,
  START_FEN,
  toUci,
  type Move,
  type Promo,
} from '../../../shared/chess.ts';
import type { BotLevel } from '../../../shared/chessBot.ts';
import { CHESS_TIMES, type ChessGame, type ID } from '../../../shared/protocol.ts';
import {
  againChess,
  answerChess,
  chessFoe,
  clockLeft,
  colorOfSeat,
  drawChess,
  fmtClock,
  moveChess,
  myChessGame,
  playerName,
  quitChess,
  resignChess,
  RESULT_TEXT,
  seatToMove,
  useChess,
  useChessOthers,
} from '../../lib/chess.ts';
import { BOT_ID, BOT_LEVEL_LABEL, isBot, recordOf, resignBot, undoBot, useBot } from '../../lib/chessBot.ts';
import { usePresence } from '../../lib/motion.ts';
import { get, openChannel, openModal, roomName, useStore } from '../../lib/store.ts';
import { Avatar, Button } from '../ui/index.tsx';
import { BotFace } from './BotFace.tsx';
import { Piece, pieceName } from './ChessPieces.tsx';

type Seat = 0 | 1;
const serverNow = () => Date.now() + get().clockOffset;

/** Re-desenha de tempos em tempos (relógio). */
function useTick(on: boolean, ms = 200) {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(tick, ms);
    return () => clearInterval(t);
  }, [on, ms]);
}

/** A partida que aparece no palco: a minha, ou a que estou assistindo. */
export function useChessTable(channelId: ID): ChessGame | null {
  const mine = useStore((s) => myChessGame(s));
  const watching = useChess((s) => s.watching);
  const watched = useStore((s) => (watching ? s.chess[watching] : undefined));
  if (mine && mine.phase !== 'invite') return mine;
  if (watched && watched.channelId === channelId && watched.phase !== 'invite') return watched;
  return null;
}

// =========================================================== no palco ====
export function ChessTable({ game }: { game: ChessGame }) {
  const me = useStore((s) => s.me?.id ?? '');
  const seat = game.players.indexOf(me) as Seat | -1;
  const player = seat !== -1;
  const myColor = player ? colorOfSeat(game, seat as Seat) : 'w';
  // de baixo: eu (ou as brancas, para quem assiste)
  const bottom: Seat = player ? (seat as Seat) : game.white;
  const top: Seat = bottom === 0 ? 1 : 0;
  useTick(game.phase === 'play' && Boolean(game.clock));

  return (
    <section className="chess-box" aria-label="Partida de xadrez">
      <div className="chess">
        <Board game={game} perspective={myColor} interactive={player && game.phase === 'play'} />
        <aside className="chess-side">
          <PlayerBar game={game} seat={top} where="top" />
          <MoveList game={game} />
          <Status game={game} seat={player ? (seat as Seat) : null} />
          <PlayerBar game={game} seat={bottom} where="bottom" />
          <Controls game={game} seat={player ? (seat as Seat) : null} />
        </aside>
      </div>
    </section>
  );
}

// ------------------------------------------------------------ tabuleiro ---
export function Board({ game, perspective, interactive }: { game: ChessGame; perspective: 'w' | 'b'; interactive: boolean }) {
  const real = useMemo(() => parseFen(game.fen) ?? parseFen(START_FEN)!, [game.fen]);
  // lance mandado e ainda não confirmado: já aparece no tabuleiro
  const [pending, setPending] = useState<{ n: number; move: Move } | null>(null);
  useEffect(() => setPending(null), [game.moves.length, game.id]);
  const pos = pending && pending.n === game.moves.length ? makeMove(real, pending.move) : real;

  const myTurn = interactive && !pending && pos.turn === perspective;
  const moves = useMemo(() => (myTurn ? legalMoves(pos) : []), [myTurn, pos]);
  const [selected, setSelected] = useState<number | null>(null);
  const [promo, setPromo] = useState<{ from: number; to: number } | null>(null);
  const [cursor, setCursor] = useState(() => squareIndex(perspective === 'w' ? 'e2' : 'e7'));
  useEffect(() => {
    setSelected(null);
    setPromo(null);
  }, [game.moves.length, game.phase]);

  const last = game.moves.at(-1);
  const lastFrom = last ? squareIndex(last.slice(0, 2)) : -1;
  const lastTo = last ? squareIndex(last.slice(2, 4)) : -1;
  const checkSq = inCheck(pos) ? kingSquare(pos, pos.turn) : -1;
  const targets = selected === null ? [] : moves.filter((m) => m.from === selected);
  // fim: o rei de quem perdeu tomba; no mate, a batida se espalha pelo tabuleiro
  const how = game.phase === 'over' ? game.result?.reason : undefined;
  const loser = game.result?.winner == null ? null : colorOfSeat(game, game.result.winner === 0 ? 1 : 0);
  const fallen = loser && (how === 'mate' || how === 'resign') ? kingSquare(pos, loser) : -1;
  // só anima se eu vi acabar: abrir de novo a partida acabada já mostra o rei caído
  const wasPlaying = useRef(game.phase === 'play');
  const live = wasPlaying.current && game.phase === 'over';
  const [plate, setPlate] = useState(false);
  useEffect(() => {
    if (game.phase === 'play') {
      wasPlaying.current = true;
      setPlate(false);
      return;
    }
    if (!wasPlaying.current || how !== 'mate') return;
    setPlate(true);
    const t = setTimeout(() => setPlate(false), 4200);
    return () => clearTimeout(t);
  }, [game.phase, game.id, how]);
  const reach = (sq: number) => Math.max(Math.abs((sq >> 3) - (fallen >> 3)), Math.abs((sq & 7) - (fallen & 7)));

  const mine = (sq: number) => Boolean(pos.board[sq]) && colorOf(pos.board[sq]!) === perspective;

  const commit = (m: Move) => {
    if (!moveChess(game, toUci(m))) return;
    setPending({ n: game.moves.length, move: m });
    setSelected(null);
    setPromo(null);
  };
  const tryMove = (from: number, to: number) => {
    const options = moves.filter((m) => m.from === from && m.to === to);
    if (!options.length) {
      setSelected(mine(to) && to !== from ? to : null);
      return;
    }
    if (options.some((m) => m.promo)) setPromo({ from, to });
    else commit(options[0]);
  };
  const click = (sq: number) => {
    if (!myTurn) return;
    setCursor(sq);
    if (selected !== null && selected !== sq && targets.some((m) => m.to === sq)) return tryMove(selected, sq);
    setSelected(mine(sq) && selected !== sq ? sq : null);
  };

  // arrastar a peça
  const drag = useRef<{ from: number; x: number; y: number; moved: boolean } | null>(null);
  const [ghost, setGhost] = useState<{ piece: string; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const onPointerDown = (e: ReactPointer, sq: number) => {
    if (!myTurn || !mine(sq) || e.button !== 0) return;
    drag.current = { from: sq, x: e.clientX, y: e.clientY, moved: false };
    const onMove = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      if (!d.moved && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 5) return;
      d.moved = true;
      setSelected(d.from);
      setGhost({ piece: pos.board[d.from]!, x: ev.clientX, y: ev.clientY });
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const d = drag.current;
      drag.current = null;
      setGhost(null);
      if (!d?.moved) return;
      suppressClick.current = true;
      const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-sq]');
      if (el) tryMove(d.from, Number(el.dataset.sq));
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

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

  return (
    <div className={`chess-board${myTurn ? ' is-my-turn' : ''}${live && how === 'mate' ? ' is-mate' : ''}`} role="group" aria-label={`Tabuleiro${myTurn ? ', sua vez. Setas andam pelas casas, Enter escolhe' : ''}`}>
      {order.map((sq, i) => {
        const r = sq >> 3;
        const f = sq & 7;
        const piece = pos.board[sq];
        const target = targets.find((m) => m.to === sq);
        const name = squareName(sq);
        const label = `${name}, ${piece ? pieceName(piece) : 'vazia'}${target ? ', pode jogar aqui' : ''}${selected === sq ? ', selecionada' : ''}`;
        return (
          <button
            key={sq}
            ref={(el) => {
              refs.current[sq] = el;
            }}
            type="button"
            data-sq={sq}
            tabIndex={sq === cursor ? 0 : -1}
            style={live && how === 'mate' ? ({ '--far': reach(sq) } as CSSProperties) : undefined}
            aria-label={label}
            className={[
              'sq',
              (r + f) % 2 === 0 ? 'is-light' : 'is-dark',
              selected === sq && 'is-selected',
              (sq === lastFrom || sq === lastTo) && 'is-last',
              sq === checkSq && 'is-check',
              target && (piece || target.ep ? 'is-capture' : 'is-target'),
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
            {piece && <Piece piece={piece} className={ghost && selected === sq ? 'is-lifted' : sq === fallen ? (live ? 'is-falling' : 'is-fallen') : ''} />}
          </button>
        );
      })}
      {promo && (
        <div className="chess-promo" role="dialog" aria-label="Promover o peão para">
          <p>Promover para</p>
          <div>
            {(['q', 'r', 'b', 'n'] as Promo[]).map((p) => (
              <button
                key={p}
                type="button"
                aria-label={pieceName(perspective === 'w' ? p.toUpperCase() : p)}
                onClick={() => {
                  const m = moves.find((x) => x.from === promo.from && x.to === promo.to && x.promo === p);
                  if (m) commit(m);
                }}
              >
                <Piece piece={perspective === 'w' ? p.toUpperCase() : p} />
              </button>
            ))}
          </div>
          <button type="button" className="link-btn" onClick={() => setPromo(null)}>
            Cancelar
          </button>
        </div>
      )}
      {plate && (
        <p className="chess-mate" role="status">
          Xeque-mate
        </p>
      )}
      {ghost && (
        <div className="chess-ghost" style={{ left: ghost.x, top: ghost.y } as CSSProperties} aria-hidden="true">
          <Piece piece={ghost.piece} />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------- jogadores ----
export function PlayerBar({ game, seat, where, level: past }: { game: ChessGame; seat: Seat; where: 'top' | 'bottom'; level?: BotLevel | null }) {
  const id = game.players[seat];
  const bot = id === BOT_ID;
  const user = useStore((s) => s.users[id]);
  const name = useStore((s) => playerName(s, id, id ? '…' : 'Conta apagada'));
  const now = useBot((s) => s.level);
  const level = past ?? now; // revendo uma partida: o nível daquela
  const thinking = useBot((s) => s.thinking) && bot && isBot(game);
  const color = colorOfSeat(game, seat);
  const active = game.phase === 'play' && seatToMove(game) === seat;
  const left = clockLeft(game, seat);
  const won = game.phase === 'over' && game.result?.winner === seat;
  return (
    <div className={`chess-player is-${where}${active ? ' is-active' : ''}${won ? ' is-winner' : ''}`}>
      {bot ? <BotFace level={level} size={30} thinking={thinking} /> : <Avatar user={user} size={30} ring="var(--ink-2)" />}
      <span className="chess-player-name">
        <strong>{name}</strong>
        <small>
          <i className={`chess-dot is-${color}`} aria-hidden="true" />
          {color === 'w' ? 'brancas' : 'pretas'}
          {bot && ` · ${BOT_LEVEL_LABEL[level]}`}
        </small>
      </span>
      {left !== null && (
        <span className={`chess-clock mono${active ? ' is-running' : ''}${left < 20_000 ? ' is-low' : ''}`} aria-label={`Tempo: ${fmtClock(left)}`}>
          {fmtClock(left)}
        </span>
      )}
    </div>
  );
}

/** Os lances. `ply` e `onPick`: revendo uma partida, dá para pular para um lance. */
export function MoveList({ game, ply, onPick }: { game: ChessGame; ply?: number; onPick?: (ply: number) => void }) {
  const sans = useMemo(() => {
    let p = parseFen(START_FEN)!;
    const out: string[] = [];
    for (const u of game.moves) {
      const m = fromUci(p, u);
      if (!m) break;
      out.push(san(p, m));
      p = makeMove(p, m);
    }
    return out;
  }, [game.id, game.moves]);
  const box = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = box.current;
    const on = el?.querySelector<HTMLElement>('.is-on');
    if (ply === undefined) el?.scrollTo({ top: el.scrollHeight });
    else el?.scrollTo({ top: on ? on.offsetTop - el.offsetTop - el.clientHeight / 2 : 0, behavior: 'smooth' });
  }, [sans.length, ply]);
  const cell = (text: string | undefined, n: number) =>
    onPick && text ? (
      <button type="button" className={ply === n ? 'is-on' : ''} aria-current={ply === n || undefined} onClick={() => onPick(n)}>
        {text}
      </button>
    ) : (
      <span>{text ?? ''}</span>
    );
  const rows: [string, string | undefined][] = [];
  for (let i = 0; i < sans.length; i += 2) rows.push([sans[i], sans[i + 1]]);
  return (
    <ol className="chess-moves mono" ref={box} aria-label="Lances">
      {rows.length === 0 && <li className="chess-moves-empty">As brancas começam.</li>}
      {rows.map(([w, b], i) => (
        <li key={i}>
          <span className="n">{i + 1}.</span>
          {cell(w, i * 2 + 1)}
          {cell(b, i * 2 + 2)}
        </li>
      ))}
    </ol>
  );
}

function statusText(game: ChessGame, seat: Seat | null, names: [string, string]): string {
  if (game.phase === 'over' && game.result) {
    const { winner, reason } = game.result;
    const why = RESULT_TEXT[reason] ?? reason;
    if (winner === null) return `Empate: ${why}.`;
    if (seat !== null) return winner === seat ? `Você ganhou: ${why}.` : `${names[winner]} ganhou: ${why}.`;
    return `${names[winner]} ganhou: ${why}.`;
  }
  const pos = parseFen(game.fen);
  const check = pos && inCheck(pos) ? 'Xeque! ' : '';
  const turn = seatToMove(game);
  if (seat !== null) return `${check}${turn === seat ? 'Sua vez.' : `Vez de ${names[turn]}.`}`;
  return `${check}Vez das ${pos?.turn === 'w' ? 'brancas' : 'pretas'} (${names[turn]}).`;
}

function Status({ game, seat }: { game: ChessGame; seat: Seat | null }) {
  const names = useStore(useShallow((s) => game.players.map((id) => playerName(s, id)) as [string, string]));
  const text = statusText(game, seat, names);
  const foeOffered = seat !== null && game.drawOffer !== null && game.drawOffer !== seat;
  const iOffered = seat !== null && game.drawOffer === seat;
  return (
    <div className="chess-status">
      <p aria-live="polite">{text}</p>
      {foeOffered && (
        <div className="chess-offer">
          <span>{names[game.drawOffer!]} ofereceu empate.</span>
          <Button size="sm" variant="primary" onClick={() => drawChess(game, true)}>
            Aceitar
          </Button>
          <Button size="sm" onClick={() => drawChess(game, false)}>
            Recusar
          </Button>
        </div>
      )}
      {iOffered && (
        <div className="chess-offer">
          <span>Você ofereceu empate.</span>
          <button type="button" className="link-btn" onClick={() => drawChess(game, false)}>
            Retirar
          </button>
        </div>
      )}
    </div>
  );
}

function Controls({ game, seat }: { game: ChessGame; seat: Seat | null }) {
  const foeName = useStore((s) => (seat === null ? '' : roomName(s, game.players[seat === 0 ? 1 : 0], 'a pessoa')));
  if (isBot(game)) return <BotControls game={game} />;
  if (seat === null) {
    return (
      <div className="chess-controls">
        <Button size="sm" icon={<ArrowLeft size={15} weight="bold" />} onClick={() => useChess.setState({ watching: null })}>
          Parar de assistir
        </Button>
      </div>
    );
  }
  if (game.phase === 'over') {
    const asked = game.again[seat];
    return (
      <div className="chess-controls">
        <Button size="sm" variant="primary" disabled={asked} onClick={() => againChess(game)}>
          {asked ? `Esperando ${foeName}…` : game.again[seat === 0 ? 1 : 0] ? `Revanche (${foeName} topou)` : 'Revanche'}
        </Button>
        {game.moves.length > 1 && (
          <Button size="sm" onClick={() => openModal({ kind: 'chess', replay: recordOf(game) })}>
            Rever
          </Button>
        )}
        <Button size="sm" onClick={() => quitChess(game)}>
          Fechar
        </Button>
      </div>
    );
  }
  return (
    <div className="chess-controls">
      <Button size="sm" icon={<Handshake size={15} weight="bold" />} disabled={game.drawOffer === seat} onClick={() => drawChess(game, true)}>
        Oferecer empate
      </Button>
      <Button size="sm" variant="danger" icon={<Flag size={15} weight="bold" />} onClick={() => resignChess(game)}>
        Desistir
      </Button>
    </div>
  );
}

/** Contra o robô: dá para voltar atrás, e desistir pede um segundo clique. */
function BotControls({ game }: { game: ChessGame }) {
  const [sure, setSure] = useState(false);
  useEffect(() => setSure(false), [game.moves.length, game.phase]);
  const undo = game.moves.length >= (game.white === 0 ? 1 : 2) && (
    <Button size="sm" icon={<ArrowUUpLeft size={15} weight="bold" />} onClick={() => undoBot(game)}>
      Voltar lance
    </Button>
  );
  if (game.phase === 'over') {
    return (
      <div className="chess-controls">
        <Button size="sm" variant="primary" onClick={() => againChess(game)}>
          Jogar de novo
        </Button>
        {game.moves.length > 1 && (
          <Button size="sm" onClick={() => openModal({ kind: 'chess', replay: recordOf(game) })}>
            Rever
          </Button>
        )}
        {undo}
        <Button size="sm" onClick={() => quitChess(game)}>
          Trocar nível
        </Button>
      </div>
    );
  }
  return (
    <div className="chess-controls">
      {undo}
      <Button size="sm" variant="danger" icon={<Flag size={15} weight="bold" />} onClick={() => (game.moves.length < 2 ? quitChess(game) : sure ? resignBot(game) : setSure(true))}>
        {sure ? 'Desistir mesmo' : 'Desistir'}
      </Button>
    </div>
  );
}

// ========================================================== quem assiste ==
export function ChessWatch({ channelId }: { channelId: ID }) {
  const games = useChessOthers(channelId);
  const watching = useChess((s) => s.watching);
  const mine = useStore((s) => Boolean(myChessGame(s)));
  if (!games.length || mine) return null;
  return (
    <div className="chess-watch">
      {games.map((g) => (
        <button
          key={g.id}
          type="button"
          className={`chess-watch-chip${watching === g.id ? ' is-on' : ''}`}
          onClick={() => useChess.setState({ watching: watching === g.id ? null : g.id })}
        >
          <Piece piece="N" />
          <span>
            {roomName(get(), g.players[0])} × {roomName(get(), g.players[1])}
          </span>
          <small>{watching === g.id ? 'assistindo' : 'assistir'}</small>
          <Eye size={15} weight={watching === g.id ? 'fill' : 'bold'} />
        </button>
      ))}
    </div>
  );
}

// ============================================== convite e cartão no canto ==
export function ChessLayer() {
  const game = useStore((s) => myChessGame(s));
  const me = useStore((s) => s.me?.id);
  const invite = usePresence(game?.phase === 'invite' ? game : null, 160);
  const onStage = useStore((s) => s.view.kind === 'server' && s.view.channelId === game?.channelId && !s.settingsOpen);
  if (!me) return null;
  return (
    <>
      {invite.item && <ChessInvite key={invite.item.id} game={invite.item} me={me} leaving={invite.leaving} />}
      {game && game.phase !== 'invite' && !onStage && <FloatCard game={game} me={me} />}
    </>
  );
}

function ChessInvite({ game, me, leaving }: { game: ChessGame; me: ID; leaving: boolean }) {
  const foe = useStore((s) => s.users[chessFoe(game, me)]);
  const mine = game.players[0] === me;
  const name = useStore((s) => roomName(s, chessFoe(game, me), 'Alguém'));
  useTick(true, 250);
  const left = Math.max(0, game.until - serverNow());
  return (
    <section className={`rps-invite${leaving ? ' is-leaving' : ''}`} role="status" aria-label="Convite para o xadrez">
      <Avatar user={foe} size={42} ring="var(--ink-3)" />
      <div className="rps-invite-text">
        <strong>{mine ? `Esperando ${name} aceitar` : `${name} te chamou para o xadrez`}</strong>
        <small>
          <span className="rps-invite-art chess-invite-art" aria-hidden="true">
            <Piece piece="N" />
            <Piece piece="K" />
          </span>
          xadrez · {game.minutes ? `${game.minutes} min para cada um` : 'sem relógio'}
        </small>
      </div>
      <div className="rps-invite-actions">
        {mine ? (
          <Button size="sm" onClick={() => quitChess(game)}>
            Cancelar
          </Button>
        ) : (
          <>
            <Button size="sm" onClick={() => answerChess(game, false)}>
              Agora não
            </Button>
            <Button size="sm" variant="primary" onClick={() => answerChess(game, true)}>
              Jogar
            </Button>
          </>
        )}
      </div>
      <span className={`rps-time${left < 5000 ? ' is-low' : ''}`} aria-hidden="true">
        <i style={{ transform: `scaleX(${Math.min(1, left / CHESS_TIMES.invite)})` }} />
      </span>
    </section>
  );
}

function FloatCard({ game, me }: { game: ChessGame; me: ID }) {
  const seat = game.players.indexOf(me) as Seat;
  const foe = useStore((s) => s.users[chessFoe(game, me)]);
  const names = useStore(useShallow((s) => game.players.map((id) => roomName(s, id, 'Alguém')) as [string, string]));
  useTick(game.phase === 'play' && Boolean(game.clock));
  const left = clockLeft(game, seat);
  const yourTurn = game.phase === 'play' && seatToMove(game) === seat;
  return (
    <section className={`chess-float${yourTurn ? ' is-turn' : ''}`} aria-label="Sua partida de xadrez">
      <Avatar user={foe} size={34} ring="var(--ink-3)" />
      <div className="grow">
        <strong>Xadrez com {names[seat === 0 ? 1 : 0]}</strong>
        <small>
          {statusText(game, seat, names).replace(/\.$/, '')}
          {left !== null && game.phase === 'play' && ` · ${fmtClock(left)}`}
        </small>
      </div>
      <Button size="sm" variant={yourTurn ? 'primary' : 'ghost'} onClick={() => openChannel(game.channelId)}>
        Voltar para a sala
      </Button>
      {game.phase === 'over' && (
        <button type="button" className="chess-float-close" aria-label="Fechar" onClick={() => quitChess(game)}>
          <X size={14} weight="bold" />
        </button>
      )}
    </section>
  );
}
