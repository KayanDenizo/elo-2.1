// Xadrez sem precisar de sala: jogar contra o robô e rever as partidas que
// ficaram guardadas, lance por lance.
import { ArrowLeft, CaretLeft, CaretRight, MagnifyingGlass, Pause, Play, SkipBack, SkipForward } from '@phosphor-icons/react';
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { fromUci, inCheck, makeMove, parseFen, START_FEN, toFen, type Color } from '../../../shared/chess.ts';
import { BOT_LEVELS, type BotLevel } from '../../../shared/chessBot.ts';
import type { ChessGame, ChessRecord } from '../../../shared/protocol.ts';
import { analyseRecord, useChessRole } from '../../lib/academy.ts';
import { RESULT_TEXT } from '../../lib/chess.ts';
import { BOT_ID, BOT_LEVEL_LABEL, BOT_NAME, loadChessGames, resumeBot, startBot, useBot } from '../../lib/chessBot.ts';
import { fmtDate, plural } from '../../lib/format.ts';
import { play } from '../../lib/sounds.ts';
import { get, nameOf, toast, useStore, type Modal as ModalState } from '../../lib/store.ts';
import { Academy } from '../academy/Academy.tsx';
import { Avatar, Button, IconButton, Modal, Segmented, Slider } from '../ui/index.tsx';
import { BotFace } from './BotFace.tsx';
import { Board, ChessTable, MoveList, PlayerBar } from './Chess.tsx';
import { Piece } from './ChessPieces.tsx';

export function ChessRoom({ modal, onClose }: { modal: Extract<ModalState, { kind: 'chess' }>; onClose: () => void }) {
  // a Academia é o segredo de quem tem o cargo "xadrez"
  const academy = useChessRole();
  const [tab, setTab] = useState<'bot' | 'games' | 'academy'>(modal.replay ? 'games' : modal.tab === 'academy' && !academy ? 'bot' : (modal.tab ?? 'bot'));
  const [replay, setReplay] = useState<ChessRecord | null>(modal.replay ?? null);
  const game = useBot((s) => s.game);
  useEffect(resumeBot, []);
  useEffect(() => {
    if (!academy && tab === 'academy') setTab('bot');
  }, [academy, tab]);
  const study = (r: ChessRecord, title: string) => {
    analyseRecord(r, get().me?.id, title);
    setReplay(null);
    setTab('academy');
  };

  return (
    <Modal title="Xadrez" onClose={onClose} width={tab === 'academy' && !replay ? 1120 : 940} className={`chess-modal${tab === 'academy' && !replay ? ' is-academy' : ''}`}>
      {replay ? (
        <Replay key={replay.id} game={replay} onBack={() => setReplay(null)} onStudy={academy ? study : undefined} />
      ) : (
        <>
          <Segmented
            label="O que fazer"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'bot', label: 'Contra o robô' },
              { value: 'games', label: 'Minhas partidas' },
              ...(academy ? [{ value: 'academy' as const, label: 'Academia' }] : []),
            ]}
          />
          {tab === 'academy' && academy ? (
            <Academy />
          ) : tab === 'games' ? (
            <Games onOpen={setReplay} />
          ) : game ? (
            <div className="chess-room">
              <ChessTable game={game} />
            </div>
          ) : (
            <Setup />
          )}
        </>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------ contra o robô --
const ABOUT: Record<BotLevel, string> = {
  easy: 'Joga sem olhar muito. Bom para aprender.',
  medium: 'Não dá peça de graça e aproveita a sua.',
  hard: 'Pensa vários lances à frente.',
};

function Setup() {
  const level = useBot((s) => s.level);
  const [color, setColor] = useState<Color | 'any'>('w');
  return (
    <div className="bot-setup">
      <p>
        O {BOT_NAME} é o robô da casa. A partida fica guardada neste aparelho: dá para fechar e continuar depois.
      </p>
      <div className="bot-levels" role="radiogroup" aria-label="Nível do robô">
        {BOT_LEVELS.map((l) => (
          <button key={l} type="button" role="radio" aria-checked={level === l} onClick={() => useBot.setState({ level: l })}>
            <BotFace level={l} size={64} />
            <strong>{BOT_LEVEL_LABEL[l][0]!.toUpperCase() + BOT_LEVEL_LABEL[l].slice(1)}</strong>
            <small>{ABOUT[l]}</small>
          </button>
        ))}
      </div>
      <div className="bot-go">
        <Segmented
          label="Suas peças"
          value={color}
          onChange={setColor}
          options={[
            { value: 'w', label: 'Brancas' },
            { value: 'b', label: 'Pretas' },
            { value: 'any', label: 'Sortear' },
          ]}
        />
        <Button variant="primary" onClick={() => startBot(level, color)}>
          Começar partida
        </Button>
      </div>
    </div>
  );
}

// --------------------------------------------------------- minhas partidas --
function Games({ onOpen }: { onOpen: (g: ChessRecord) => void }) {
  const [games, setGames] = useState<ChessRecord[] | null>(null);
  const me = useStore((s) => s.me?.id);
  const users = useStore((s) => s.users);
  useEffect(() => {
    let off = false;
    loadChessGames()
      .then((g) => !off && setGames(g))
      .catch((e) => {
        if (off) return;
        toast(e.message, 'error');
        setGames([]);
      });
    return () => {
      off = true;
    };
  }, []);
  if (!games) return <p className="chess-games-empty">Buscando suas partidas…</p>;
  if (!games.length) {
    return (
      <div className="chess-games-empty">
        <Piece piece="N" />
        <p>Nenhuma partida ainda. As que você terminar, na sala ou contra o robô, ficam aqui para rever.</p>
      </div>
    );
  }
  const count = (w: boolean) => games.filter((g) => g.winner && (g.winner === (g.white === me ? 'w' : 'b')) === w).length;
  return (
    <>
      <p className="chess-tally">
        {plural(count(true), 'vitória', 'vitórias')}, {plural(count(false), 'derrota', 'derrotas')} e {plural(games.filter((g) => !g.winner).length, 'empate', 'empates')}
      </p>
      <ul className="chess-games">
        {games.map((g) => {
          const mine: Color = g.white === me ? 'w' : 'b';
          const foe = mine === 'w' ? g.black : g.white;
          const end = g.winner === null ? 'Empate' : g.winner === mine ? 'Vitória' : 'Derrota';
          return (
            <li key={g.id}>
              <button type="button" onClick={() => onOpen(g)}>
                {g.level ? <BotFace level={g.level} size={34} /> : <Avatar user={foe ? users[foe] : undefined} size={34} ring="var(--ink-2)" />}
                <span className="grow">
                  <strong>{g.level ? `${BOT_NAME} (${BOT_LEVEL_LABEL[g.level]})` : foe ? nameOf(get(), foe) : 'Conta apagada'}</strong>
                  <small>
                    {fmtDate(g.endedAt)} · {plural(Math.ceil(g.moves.length / 2), 'lance', 'lances')} · {mine === 'w' ? 'de brancas' : 'de pretas'}
                  </small>
                </span>
                <span className={`chess-end is-${g.winner === null ? 'draw' : g.winner === mine ? 'win' : 'loss'}`}>
                  <b>{end}</b>
                  <small>{RESULT_TEXT[g.reason] ?? g.reason}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

// ------------------------------------------------------------------- rever --
function Replay({ game: r, onBack, onStudy }: { game: ChessRecord; onBack: () => void; onStudy?: (r: ChessRecord, title: string) => void }) {
  const me = useStore((s) => s.me?.id);
  const steps = useMemo(() => {
    let p = parseFen(START_FEN)!;
    const out = [{ fen: START_FEN, check: false, hit: false }];
    for (const uci of r.moves) {
      const m = fromUci(p, uci);
      if (!m) break;
      p = makeMove(p, m);
      out.push({ fen: toFen(p), check: inCheck(p), hit: Boolean(m.captured) });
    }
    return out;
  }, [r]);
  const last = steps.length - 1;
  const [ply, setPly] = useState(0);
  const [running, setRunning] = useState(false);

  const go = (to: number, keep = false) => {
    const n = Math.max(0, Math.min(last, to));
    if (!keep) setRunning(false);
    if (n === ply) return;
    setPly(n);
    play(n === last && r.reason === 'mate' ? 'chessMate' : steps[n]!.check ? 'chessCheck' : steps[n]!.hit ? 'chessCapture' : 'chessMove');
  };
  useEffect(() => {
    if (!running) return;
    if (ply >= last) return setRunning(false);
    const t = setTimeout(() => go(ply + 1, true), 900);
    return () => clearTimeout(t);
  }, [running, ply, last]);

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if ((e.target as HTMLElement).matches('input[type=range]')) return;
    e.preventDefault();
    e.stopPropagation();
    go(ply + (e.key === 'ArrowRight' ? 1 : -1));
  };

  const seat = (id: string | null, color: Color) => id ?? (r.level && (color === 'w' ? r.black : r.white) ? BOT_ID : '');
  const view: ChessGame = {
    id: `rever-${r.id}`,
    serverId: '',
    channelId: '',
    players: [seat(r.white, 'w'), seat(r.black, 'b')],
    white: 0,
    minutes: 0,
    // o último lance acaba a partida: o rei tomba aqui também
    phase: ply === last ? 'over' : 'play',
    fen: steps[ply]!.fen,
    moves: r.moves.slice(0, ply),
    clock: null,
    turnSince: 0,
    drawOffer: null,
    result: ply === last ? { winner: r.winner === null ? null : r.winner === 'w' ? 0 : 1, reason: r.reason } : null,
    again: [false, false],
    until: 0,
  };
  const down: 0 | 1 = r.black === me ? 1 : 0;

  return (
    <div className="chess-room is-replay" onKeyDownCapture={onKey}>
      <button type="button" className="games-back" onClick={onBack}>
        <ArrowLeft size={15} weight="bold" />
        Minhas partidas
      </button>
      <section className="chess-box" aria-label="Revendo a partida">
        <div className="chess">
          <Board game={view} perspective={down === 0 ? 'w' : 'b'} interactive={false} />
          <aside className="chess-side">
            <PlayerBar game={view} seat={down === 0 ? 1 : 0} where="top" level={r.level} />
            <MoveList game={{ ...view, moves: r.moves }} ply={ply} onPick={(n) => go(n)} />
            <div className="chess-status">
              <p>{r.winner === null ? 'Empate' : r.winner === 'w' ? 'Brancas ganharam' : 'Pretas ganharam'}: {RESULT_TEXT[r.reason] ?? r.reason}.</p>
              {onStudy && (
                <Button size="sm" icon={<MagnifyingGlass size={15} weight="bold" />} onClick={() => onStudy(r, `Partida de ${fmtDate(r.endedAt)}`)}>
                  Analisar com o Stockfish
                </Button>
              )}
            </div>
            <PlayerBar game={view} seat={down} where="bottom" level={r.level} />
            <div className="chess-controls chess-replay">
              <Slider label="Lance" value={ply} min={0} max={last} step={1} onChange={(n) => go(n)} format={(n) => `${n}/${last}`} />
              <div>
                <IconButton label="Começo" disabled={ply === 0} onClick={() => go(0)}>
                  <SkipBack size={17} weight="fill" />
                </IconButton>
                <IconButton label="Lance anterior" disabled={ply === 0} onClick={() => go(ply - 1)}>
                  <CaretLeft size={18} weight="bold" />
                </IconButton>
                <IconButton
                  label={running ? 'Pausar' : 'Rodar a partida'}
                  onClick={() => {
                    if (!running && ply === last) setPly(0);
                    setRunning(!running);
                  }}
                >
                  {running ? <Pause size={18} weight="fill" /> : <Play size={18} weight="fill" />}
                </IconButton>
                <IconButton label="Próximo lance" disabled={ply === last} onClick={() => go(ply + 1)}>
                  <CaretRight size={18} weight="bold" />
                </IconButton>
                <IconButton label="Fim" disabled={ply === last} onClick={() => go(last)}>
                  <SkipForward size={17} weight="fill" />
                </IconButton>
              </div>
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
