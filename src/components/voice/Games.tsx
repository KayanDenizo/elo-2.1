// A aba de jogos do HUD da call: o botão "Jogos" do dock abre esta lista.
// Escolhe o jogo, ajusta (formato, relógio) e chama alguém da sala. Também
// mostra as partidas que estão rolando, para assistir.
import { ArrowLeft, CaretRight, HandPeace, X } from '@phosphor-icons/react';
import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { CHESS_CLOCKS, RPS_FORMATS, type ChessClock, type ID } from '../../../shared/protocol.ts';
import { challengeChess, chessSeats, CLOCK_LABEL, myChessGame, useChess, useChessOthers } from '../../lib/chess.ts';
import { challenge, myRpsGame, RPS_FORMAT_LABEL, useRps } from '../../lib/rps.ts';
import { get, openModal, roomName, useStore } from '../../lib/store.ts';
import { Avatar, Button, Segmented } from '../ui/index.tsx';
import { Piece } from './ChessPieces.tsx';
import { enterSnake, inSnake, useSnake } from '../../lib/snake.ts';
import { plural } from '../../lib/format.ts';

/** os que se jogam a dois, por convite (a cobrinha é uma arena aberta) */
type GameKind = 'rps' | 'chess';

export const useGames = create<{ open: boolean; pick: GameKind | null }>(() => ({ open: false, pick: null }));
export const toggleGames = () => useGames.setState((s) => ({ open: !s.open, pick: s.open ? null : s.pick }));
const closeGames = () => useGames.setState({ open: false, pick: null });

/** Estou numa partida (de qualquer jogo) que ainda não acabou? */
export function usePlaying() {
  const duel = useStore((s) => Boolean(myRpsGame(s, true) || myChessGame(s, true)));
  const snake = useSnake((s) => inSnake(s.game, true));
  return duel || snake;
}

const GAMES: { id: GameKind; name: string; note: string }[] = [
  { id: 'chess', name: 'Xadrez', note: 'Partida de verdade, com ou sem relógio. A sala assiste no palco.' },
  { id: 'rps', name: 'Pedra, papel e tesoura', note: 'Rapidinho: rodada única, melhor de 3 ou de 5.' },
];

function GameIcon({ id }: { id: GameKind }) {
  return id === 'chess' ? <Piece piece="N" className="games-icon-piece" /> : <HandPeace size={26} weight="fill" />;
}

export function GamesPanel({ channelId }: { channelId: ID }) {
  const { open, pick } = useGames();
  const box = useRef<HTMLDivElement>(null);

  // Esc fecha; clique fora também (menos no próprio botão do dock, que alterna)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (useGames.getState().pick) useGames.setState({ pick: null });
      else closeGames();
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (box.current?.contains(t) || t.closest('[data-games-toggle]')) return;
      closeGames();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  useEffect(() => {
    if (open) box.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }, [open, pick]);

  if (!open) return null;
  return (
    <div className="games-panel" ref={box} role="dialog" aria-label="Jogos">
      {pick ? <Invite kind={pick} /> : <List channelId={channelId} />}
    </div>
  );
}

function List({ channelId }: { channelId: ID }) {
  const playing = usePlaying();
  const others = useChessOthers(channelId);
  const watching = useChess((s) => s.watching);
  return (
    <>
      <header className="games-head">
        <strong>Jogos</strong>
        <button type="button" className="games-x" aria-label="Fechar" onClick={closeGames}>
          <X size={15} weight="bold" />
        </button>
      </header>
      {playing && <p className="games-note">Você já está numa partida. Termine ela para chamar outra.</p>}
      <ul className="games-list">
        {GAMES.map((g) => (
          <li key={g.id}>
            <button type="button" className="games-item" disabled={playing} onClick={() => useGames.setState({ pick: g.id })}>
              <span className="games-icon" aria-hidden="true">
                <GameIcon id={g.id} />
              </span>
              <span className="grow">
                <strong>{g.name}</strong>
                <small>{g.note}</small>
              </span>
              <CaretRight size={16} weight="bold" aria-hidden="true" />
            </button>
          </li>
        ))}
        <SnakeItem channelId={channelId} playing={playing} />
      </ul>
      {others.length > 0 && (
        <>
          <p className="games-sub label">Rolando agora</p>
          <ul className="games-list">
            {others.map((g) => (
              <li key={g.id}>
                <button
                  type="button"
                  className="games-item is-small"
                  onClick={() => {
                    useChess.setState({ watching: g.id });
                    closeGames();
                  }}
                >
                  <span className="games-icon is-small" aria-hidden="true">
                    <Piece piece="N" className="games-icon-piece" />
                  </span>
                  <span className="grow">
                    <strong>
                      {roomName(get(), g.players[0])} × {roomName(get(), g.players[1])}
                    </strong>
                    <small>{watching === g.id ? 'você está assistindo' : 'xadrez · assistir no palco'}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function SnakeItem({ channelId, playing }: { channelId: ID; playing: boolean }) {
  const game = useSnake((s) => (s.game?.channelId === channelId ? s.game.phase : null));
  const people = useSnake((s) => (s.game?.channelId === channelId ? s.game.players.length : 0));
  const inside = useSnake((s) => inSnake(s.game));
  const running = game === 'play' || game === 'count';
  const note = running
    ? `Rolando com ${plural(people, 'pessoa', 'pessoas')}. Clique para assistir.`
    : game && !inside
      ? `Arena aberta, com ${plural(people, 'pessoa', 'pessoas')} dentro. Clique para entrar.`
      : 'De 1 a 6 pessoas na mesma arena. Quem ficar por último ganha.';
  return (
    <li>
      <button
        type="button"
        className="games-item"
        disabled={playing && !running}
        onClick={() => {
          closeGames();
          if (running || inside) useSnake.setState({ hidden: null });
          else enterSnake();
        }}
      >
        <span className="games-icon" aria-hidden="true">
          <SnakeGlyph />
        </span>
        <span className="grow">
          <strong>Cobrinha</strong>
          <small>{note}</small>
        </span>
        <CaretRight size={16} weight="bold" aria-hidden="true" />
      </button>
    </li>
  );
}

/** Uma cobra de pontos, como no visor. */
function SnakeGlyph() {
  const cells = [20, 15, 10, 5, 0, 1, 2, 7, 12, 17, 22, 23, 24, 19];
  return (
    <svg width={30} height={30} viewBox="0 0 20 20" fill="currentColor">
      {cells.map((c) => (
        <rect key={c} x={(c % 5) * 4 + 0.35} y={Math.floor(c / 5) * 4 + 0.35} width={3.3} height={3.3} rx={1} />
      ))}
      <circle cx={18} cy={4.5} r={1.5} opacity={0.7} />
    </svg>
  );
}

function Invite({ kind }: { kind: GameKind }) {
  const game = GAMES.find((g) => g.id === kind)!;
  const seats = useStore(useShallow(chessSeats));
  const blocked = useStore((s) => s.blocked);
  const users = useStore((s) => s.users);
  const busy = useStore(
    useShallow((s) => [
      ...Object.values(s.rps)
        .filter((g) => g.phase !== 'over')
        .flatMap((g) => g.players),
      ...Object.values(s.chess)
        .filter((g) => g.phase !== 'over')
        .flatMap((g) => g.players),
    ]),
  );
  const format = useRps((s) => s.format);
  const minutes = useChess((s) => s.minutes);
  const people = seats.filter((v) => !blocked.includes(v.userId));

  return (
    <>
      <header className="games-head">
        <button type="button" className="games-back" onClick={() => useGames.setState({ pick: null })}>
          <ArrowLeft size={15} weight="bold" />
          Jogos
        </button>
        <button type="button" className="games-x" aria-label="Fechar" onClick={closeGames}>
          <X size={15} weight="bold" />
        </button>
      </header>
      <div className="games-title">
        <span className="games-icon" aria-hidden="true">
          <GameIcon id={kind} />
        </span>
        <strong>{game.name}</strong>
      </div>
      {kind === 'rps' ? (
        <Segmented
          label="Formato da partida"
          value={String(format)}
          onChange={(v) => useRps.setState({ format: RPS_FORMATS.find((f) => String(f) === v) ?? 3 })}
          options={RPS_FORMATS.map((f) => ({ value: String(f), label: RPS_FORMAT_LABEL[f][0].toUpperCase() + RPS_FORMAT_LABEL[f].slice(1) }))}
        />
      ) : (
        <Segmented
          label="Relógio"
          value={String(minutes)}
          onChange={(v) => useChess.setState({ minutes: (CHESS_CLOCKS.find((m) => String(m) === v) ?? 10) as ChessClock })}
          options={CHESS_CLOCKS.map((m) => ({ value: String(m), label: CLOCK_LABEL[m] }))}
        />
      )}
      {kind === 'chess' && (
        <div className="games-alone">
          <Button
            size="sm"
            onClick={() => {
              closeGames();
              openModal({ kind: 'chess', tab: 'bot' });
            }}
          >
            Jogar contra o robô
          </Button>
          <Button
            size="sm"
            onClick={() => {
              closeGames();
              openModal({ kind: 'chess', tab: 'games' });
            }}
          >
            Minhas partidas
          </Button>
        </div>
      )}
      <p className="games-sub label">Chamar alguém da sala</p>
      <ul className="rps-people games-people">
        {people.length === 0 && <li className="dm-pick-empty">Só você na sala. Chama a galera para jogar!</li>}
        {people.map((v) => {
          const has = kind === 'rps' ? v.rps : v.chess;
          const why = !has ? 'a versão desta pessoa ainda não tem esse jogo' : busy.includes(v.userId) ? 'já está numa partida' : null;
          return (
            <li key={v.userId}>
              <Avatar user={users[v.userId]} size={34} ring="var(--ink-2)" />
              <span className="grow">
                <strong>{roomName(get(), v.userId)}</strong>
                <small>{why ?? 'pode jogar'}</small>
              </span>
              <Button
                variant="primary"
                size="sm"
                disabled={Boolean(why)}
                onClick={() => {
                  closeGames();
                  if (kind === 'rps') challenge(v.userId);
                  else challengeChess(v.userId);
                }}
              >
                Convidar
              </Button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
