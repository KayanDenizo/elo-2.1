// Xadrez na tela: o convite, o tabuleiro no palco da sala (para quem joga e
// para quem assiste) e o cartão no canto quando você sai da sala no meio da
// partida. As regras e o relógio ficam no servidor; aqui só se mostra e se
// manda o lance.
import { ArrowLeft, ArrowUUpLeft, Eye, Flag, Handshake, X } from '@phosphor-icons/react';
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { fromUci, inCheck, kingSquare, makeMove, parseFen, san, squareIndex, START_FEN, toUci, type Move } from '../../../shared/chess.ts';
import type { BotLevel } from '../../../shared/chessBot.ts';
import { BOT_ELO, ELO_START } from '../../../shared/elo.ts';
import { CHESS_TIMES, type ChessGame, type ID, type MateFace, type PublicUser } from '../../../shared/protocol.ts';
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
import { endMateEdit, forgetMateEdit, startMateEdit, useBoardOnScreen, useMateEdit, watchRoomMates } from '../../lib/mateEdit.ts';
import { warmMateMusic } from '../../lib/sounds.ts';
import { apiBase } from '../../lib/api.ts';
import { get, openChannel, openModal, roomName, useStore } from '../../lib/store.ts';
import { useVoice } from '../../lib/voice/engine.ts';
import { Avatar, Button } from '../ui/index.tsx';
import { BotFace } from './BotFace.tsx';
import { BoardView } from './ChessBoard.tsx';
import { Piece } from './ChessPieces.tsx';
import { MateEdit, type EditRatings } from './MateEdit.tsx';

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
export function Board({ game, perspective, interactive, floating = false }: { game: ChessGame; perspective: 'w' | 'b'; interactive: boolean; floating?: boolean }) {
  const real = useMemo(() => parseFen(game.fen) ?? parseFen(START_FEN)!, [game.fen]);
  // lance mandado e ainda não confirmado: já aparece no tabuleiro
  const [pending, setPending] = useState<{ n: number; move: Move } | null>(null);
  useEffect(() => setPending(null), [game.moves.length, game.id]);
  const waiting = pending && pending.n === game.moves.length ? pending.move : null;
  const pos = useMemo(() => (waiting ? makeMove(real, waiting) : real), [real, waiting]);
  const myTurn = interactive && !waiting && pos.turn === perspective;

  const lastUci = waiting ? toUci(waiting) : game.moves.at(-1);
  const last = lastUci ? { from: squareIndex(lastUci.slice(0, 2)), to: squareIndex(lastUci.slice(2, 4)) } : null;
  // fim: o rei de quem perdeu tomba; no mate, entra o edit
  const how = game.phase === 'over' ? game.result?.reason : undefined;
  const winnerSeat = game.result?.winner ?? null;
  const loser = winnerSeat === null ? null : colorOfSeat(game, winnerSeat === 0 ? 1 : 0);
  const fallenSq = loser && (how === 'mate' || how === 'resign') ? kingSquare(pos, loser) : -1;
  // só anima se eu vi acabar: abrir de novo a partida acabada já mostra o rei caído
  const wasPlaying = useRef(game.phase === 'play');
  const live = wasPlaying.current && game.phase === 'over';
  // o edit é um só para o app inteiro (lib/mateEdit.ts): aparece em cada tabuleiro desta partida na tela
  const editKey = useMateEdit((e) => (e.gameId === game.id ? e.key : null));
  const editPhase = useMateEdit((e) => e.phase);
  const edit = editKey ? { key: editKey, phase: editPhase } : null;
  useBoardOnScreen(game.id, !floating);
  // a partida da sala é vigiada pelo MateEditLayer (para quem joga e para quem está na call);
  // a contra o robô só existe aqui, então é o tabuleiro que começa o edit dela
  const inRoom = useStore((s) => Boolean(s.chess[game.id]));
  // o edit do servidor da partida (contra o robô: o da sala de voz, ou o servidor aberto)
  const voiceRoom = useVoice((v) => v.channelId);
  const serverId = useStore((s) => game.serverId || (voiceRoom && s.channels[voiceRoom]?.serverId) || (s.view.kind === 'server' ? s.view.serverId : null));
  const mate = useStore((s) => (serverId ? s.servers[serverId]?.mate : undefined));
  const musicUrl = mate?.music ? `${apiBase()}${mate.music.url}` : null;
  const image = (m: { url: string; face: MateFace } | null | undefined) => (m ? { url: `${apiBase()}${m.url}`, face: m.face } : null);
  const scenes = { wall: image(mate?.wall), table: image(mate?.image), close: image(mate?.shot3), end: image(mate?.shot4) };
  const music = useRef(musicUrl);
  music.current = musicUrl;
  useEffect(() => void warmMateMusic(musicUrl), [musicUrl]);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  useEffect(() => {
    if (game.phase === 'play') {
      wasPlaying.current = true;
      if (!inRoom) {
        endMateEdit(game.id);
        forgetMateEdit(game.id);
      }
      return;
    }
    if (inRoom || !wasPlaying.current || how !== 'mate') return;
    startMateEdit(game, music.current);
    // fechou a partida contra o robô no meio do edit: o edit para junto (o React em
    // desenvolvimento desmonta e monta de novo na hora; por isso confere depois)
    return () => queueMicrotask(() => !alive.current && endMateEdit(game.id));
    // (o edit começa na virada de fase, não a cada lance: por isso não depende de `game` inteiro)
  }, [game.phase, game.id, how, inRoom]);
  const skip = () => endMateEdit();
  // no edit: [quem ganhou, quem perdeu]
  const order = winnerSeat === null ? ([0, 1] as const) : winnerSeat === 0 ? ([0, 1] as const) : ([1, 0] as const);
  const names = useStore(useShallow((s) => order.map((seat) => playerName(s, game.players[seat], '…')) as [string, string]));
  const users = useStore(useShallow((s) => order.map((seat) => s.users[game.players[seat]]) as [PublicUser | undefined, PublicUser | undefined]));
  const level = useBot((s) => s.level);
  // o Elo do perfil de cada um: vale no edit quando a partida veio sem Elo
  const profileElo = useStore(useShallow((s) => game.players.map((id) => (id === BOT_ID ? BOT_ELO[level] : (s.users[id]?.chessElo ?? ELO_START))) as [number, number]));
  const faces = order.map((seat, i) =>
    game.players[seat] === BOT_ID ? <BotFace key={i} level={level} size={64} /> : <Avatar key={i} user={users[i]} size={64} ring="#fff" />,
  ) as [ReactNode, ReactNode];

  const commit = (m: Move) => {
    if (!moveChess(game, toUci(m))) return;
    setPending({ n: game.moves.length, move: m });
  };

  return (
    <BoardView
      pos={pos}
      perspective={perspective}
      movable={myTurn ? perspective : null}
      onMove={commit}
      last={last}
      fallen={fallenSq >= 0 ? { sq: fallenSq, live } : null}
      ripple={live && how === 'mate' ? fallenSq : null}
      className={edit ? `is-edit is-edit-${edit.phase}` : undefined}
    >
      {edit && winnerSeat !== null && (
        <MateEdit
          key={edit.key}
          phase={edit.phase}
          moves={game.moves}
          winner={colorOfSeat(game, winnerSeat)}
          names={names}
          faces={faces}
          elo={eloOf(game, winnerSeat) ?? { now: profileElo[winnerSeat], delta: 0 }}
          ratings={ratingsOf(game, winnerSeat) ?? { from: [profileElo[winnerSeat], profileElo[1 - winnerSeat]!], to: [profileElo[winnerSeat], profileElo[1 - winnerSeat]!] }}
          scenes={scenes}
          onSkip={skip}
        />
      )}
    </BoardView>
  );
}

/** O Elo de [quem ganhou, quem perdeu], antes e depois, para o gráfico do edit. */
function ratingsOf(game: ChessGame, winner: Seat): EditRatings | null {
  if (!game.elo) return null;
  const loser: Seat = winner === 0 ? 1 : 0;
  const { before, after } = game.elo;
  return { from: [before[winner], before[loser]], to: [after?.[winner] ?? before[winner], after?.[loser] ?? before[loser]] };
}

// ---------------------------------------------------------- jogadores ----
/** O Elo de quem está no lugar `seat`: o de agora e quanto mudou nesta partida (0 enquanto joga). */
export function eloOf(game: ChessGame, seat: Seat): { now: number; delta: number } | null {
  if (!game.elo) return null;
  const before = game.elo.before[seat];
  const after = game.elo.after?.[seat];
  return after === undefined ? { now: before, delta: 0 } : { now: after, delta: after - before };
}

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
  // revendo partida antiga (past definido), o Elo de agora não diz nada
  const elo = past === undefined ? eloOf(game, seat) : null;
  return (
    <div className={`chess-player is-${where}${active ? ' is-active' : ''}${won ? ' is-winner' : ''}`}>
      {bot ? <BotFace level={level} size={30} thinking={thinking} /> : <Avatar user={user} size={30} ring="var(--ink-2)" />}
      <span className="chess-player-name">
        <strong>{name}</strong>
        <small>
          <i className={`chess-dot is-${color}`} aria-hidden="true" />
          {color === 'w' ? 'brancas' : 'pretas'}
          {bot && ` · ${BOT_LEVEL_LABEL[level]}`}
          {elo && (
            <span className="chess-elo mono" aria-label={`Elo ${elo.now}${elo.delta ? `, ${elo.delta > 0 ? 'ganhou' : 'perdeu'} ${Math.abs(elo.delta)}` : ''}`}>
              {elo.now}
              {elo.delta !== 0 && <b className={elo.delta > 0 ? 'is-up' : 'is-down'}>{elo.delta > 0 ? `+${elo.delta}` : elo.delta}</b>}
            </span>
          )}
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
  // mate numa partida da sala: o edit toca para quem joga e para quem está na call
  useEffect(() => watchRoomMates(get, (fn) => useStore.subscribe(fn)), []);
  if (!me) return null;
  return (
    <>
      {invite.item && <ChessInvite key={invite.item.id} game={invite.item} me={me} leaving={invite.leaving} />}
      {game && game.phase !== 'invite' && !onStage && <FloatCard game={game} me={me} />}
      <MateEditFloat me={me} />
    </>
  );
}

/**
 * O edit para quem não está com o tabuleiro da partida na tela (no chat, nas
 * configurações, na call sem assistir): o tabuleiro numa janela por cima de
 * tudo. Clicar em qualquer lugar pula.
 */
function MateEditFloat({ me }: { me: ID }) {
  const gameId = useMateEdit((e) => (e.key ? e.gameId : null));
  const onScreen = useMateEdit((e) => (gameId ? (e.boards[gameId] ?? 0) > 0 : false));
  const live = useStore((s) => (gameId ? s.chess[gameId] : undefined));
  // a partida pode fechar no meio do edit (alguém clicou em Fechar): o edit termina com a última foto dela
  const last = useRef<ChessGame | null>(null);
  if (live) last.current = live;
  const game = live ?? (last.current?.id === gameId ? last.current : null);
  if (!gameId || !game || onScreen) return null;
  const seat = game.players.indexOf(me);
  return (
    <div className="mate-float" onClick={() => endMateEdit()}>
      <div className="mate-float-box">
        <Board game={game} perspective={seat === -1 ? 'w' : colorOfSeat(game, seat as Seat)} interactive={false} floating />
      </div>
    </div>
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
