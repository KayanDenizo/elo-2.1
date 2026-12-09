// Pedra, papel e tesoura na tela: escolher com quem jogar, o convite, o duelo
// e a faixa de quem só assiste. As regras ficam no servidor.
import { Check, HandFist, HandPalm, HandPeace, HourglassSimple, Trophy, X } from '@phosphor-icons/react';
import { useEffect, useReducer, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { RPS_FORMATS, RPS_MOVES, RPS_TIMES, type ID, type RpsGame, type RpsMove } from '../../../shared/protocol.ts';
import { reducedMotion, usePresence } from '../../lib/motion.ts';
import {
  againRps,
  answerRps,
  challenge,
  myRpsGame,
  pickRps,
  quitRps,
  RPS_FORMAT_LABEL,
  RPS_NAME,
  RPS_VERB,
  rpsFoe,
  rpsSeats,
  serverNow,
  SHAKE_MS,
  turnKey,
  useRps,
  useRpsOthers,
} from '../../lib/rps.ts';
import { get, useStore } from '../../lib/store.ts';
import { Avatar, Button, Kbd, Modal, Segmented } from '../ui/index.tsx';

const ICON = { rock: HandFist, paper: HandPalm, scissors: HandPeace } as const;
type Seat = 0 | 1;

function MoveIcon({ move, size = 24 }: { move: RpsMove; size?: number }) {
  const Icon = ICON[move];
  return <Icon size={size} weight="fill" />;
}

/** Classe de quem ganhou ou perdeu a rodada, quando as mãos já abriram. */
function resultClass(game: RpsGame, shown: boolean, seat: Seat) {
  if (!shown || game.winner === null) return '';
  return game.winner === seat ? ' is-winner' : ' is-loser';
}

// ------------------------------------------------------ com quem jogar ----
export function RpsPickerModal({ onClose }: { onClose: () => void }) {
  const format = useRps((s) => s.format);
  const seats = useStore(useShallow(rpsSeats));
  const blocked = useStore((s) => s.blocked);
  const users = useStore((s) => s.users);
  const busyIds = useStore(useShallow((s) => Object.values(s.rps).filter((g) => g.phase !== 'over').flatMap((g) => g.players)));
  const people = seats.filter((v) => !blocked.includes(v.userId));

  return (
    <Modal title="Com quem você quer jogar?" eyebrow="pedra, papel e tesoura" onClose={onClose} width={440}>
      <Segmented
        label="Formato da partida"
        value={String(format)}
        onChange={(v) => useRps.setState({ format: RPS_FORMATS.find((f) => String(f) === v) ?? 3 })}
        options={RPS_FORMATS.map((f) => ({ value: String(f), label: RPS_FORMAT_LABEL[f][0].toUpperCase() + RPS_FORMAT_LABEL[f].slice(1) }))}
      />
      <ul className="rps-people">
        {people.length === 0 && <li className="dm-pick-empty">Só você na sala. Chama a galera para jogar!</li>}
        {people.map((v) => {
          const why = !v.rps ? 'a versão desta pessoa ainda não tem o jogo' : busyIds.includes(v.userId) ? 'já está numa partida' : null;
          return (
            <li key={v.userId}>
              <Avatar user={users[v.userId]} size={38} ring="var(--ink-2)" />
              <span className="grow">
                <strong>{users[v.userId]?.displayName}</strong>
                <small>{why ?? 'pode jogar'}</small>
              </span>
              <Button
                variant="primary"
                size="sm"
                disabled={Boolean(why)}
                onClick={() => {
                  onClose();
                  challenge(v.userId);
                }}
              >
                Desafiar
              </Button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

// --------------------------------------------------------------- tempo ----
function useRemaining(until: number) {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const t = setInterval(tick, 200);
    return () => clearInterval(t);
  }, [until]);
  return Math.max(0, until - serverNow());
}

function TimeBar({ until, total }: { until: number; total: number }) {
  const left = useRemaining(until);
  return (
    <span className={`rps-time${left < 5000 ? ' is-low' : ''}`} aria-hidden="true">
      <i style={{ transform: `scaleX(${Math.min(1, left / total)})` }} />
    </span>
  );
}

// ------------------------------------------------------------- convite ----
/** Em janela estreita a rádio e o chat abrem por cima do palco (radio.css). */
const narrow = window.matchMedia('(max-width: 1180px)');
const onNarrow = (fn: () => void) => {
  narrow.addEventListener('change', fn);
  return () => narrow.removeEventListener('change', fn);
};

/** O palco está escondido atrás das configurações ou da coluna da rádio/chat? */
function useStageCovered() {
  const isNarrow = useSyncExternalStore(onNarrow, () => narrow.matches);
  return useStore((s) => Boolean(s.settingsOpen || (isNarrow && (s.radioOpen || s.voiceChatOpen))));
}

/** Fica por cima de tudo: o convite aparece esteja você onde estiver no app. */
export function RpsLayer() {
  const game = useStore((s) => myRpsGame(s));
  const me = useStore((s) => s.me?.id);
  const invite = usePresence(game?.phase === 'invite' ? game : null, 160);
  // Na sala, o duelo fica no palco; fora dela (ou com o palco coberto), num cartão no canto.
  const covered = useStageCovered();
  const onStage = useStore((s) => s.view.kind === 'server' && s.view.channelId === game?.channelId) && !covered;
  const playing = game && game.phase !== 'invite' && !onStage ? game : null;
  if (!me) return null;
  return (
    <>
      {invite.item && <Invite key={invite.item.id} game={invite.item} me={me} leaving={invite.leaving} />}
      {playing && <Duel key={playing.id} game={playing} me={me} floating />}
    </>
  );
}

function Invite({ game, me, leaving }: { game: RpsGame; me: ID; leaving: boolean }) {
  const foe = useStore((s) => s.users[rpsFoe(game, me)]);
  const mine = game.players[0] === me;
  const name = foe?.displayName ?? 'Alguém';
  return (
    <section className={`rps-invite${leaving ? ' is-leaving' : ''}`} role="status" aria-label="Desafio de pedra, papel e tesoura">
      <Avatar user={foe} size={42} ring="var(--ink-3)" />
      <div className="rps-invite-text">
        <strong>{mine ? `Esperando ${name} aceitar` : `${name} te desafiou`}</strong>
        <small>
          <span className="rps-invite-art" aria-hidden="true">
            {RPS_MOVES.map((m) => (
              <MoveIcon key={m} move={m} size={14} />
            ))}
          </span>
          pedra, papel e tesoura · {RPS_FORMAT_LABEL[game.bestOf]}
        </small>
      </div>
      <div className="rps-invite-actions">
        {mine ? (
          <Button size="sm" onClick={() => quitRps(game)}>
            Cancelar
          </Button>
        ) : (
          <>
            <Button size="sm" onClick={() => answerRps(game, false)}>
              Agora não
            </Button>
            <Button size="sm" variant="primary" onClick={() => answerRps(game, true)}>
              Jogar
            </Button>
          </>
        )}
      </div>
      <TimeBar until={game.until} total={RPS_TIMES.invite} />
    </section>
  );
}

// -------------------------------------------------------------- o duelo ---
/** As mãos balançam um pouquinho antes de abrir. */
function useRevealed(game: RpsGame) {
  const key = turnKey(game);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (game.phase !== 'reveal') return;
    const since = RPS_TIMES.reveal - (game.until - serverNow());
    const wait = reducedMotion() ? 0 : Math.max(0, SHAKE_MS - Math.max(0, since));
    const t = setTimeout(() => setDone(key), wait);
    return () => clearTimeout(t);
  }, [key, game.phase, game.until]);
  return game.phase === 'over' || (game.phase === 'reveal' && done === key);
}

/** O placar só muda quando as mãos abrem. */
function scoreNow(game: RpsGame, shown: boolean): [number, number] {
  if (game.phase !== 'reveal' || shown || game.winner === null) return game.score;
  return [game.score[0] - (game.winner === 0 ? 1 : 0), game.score[1] - (game.winner === 1 ? 1 : 0)];
}

/** No palco da sala, logo acima dos botões. */
export function RpsStage() {
  const game = useStore((s) => myRpsGame(s));
  const me = useStore((s) => s.me?.id);
  const covered = useStageCovered();
  const { item, leaving } = usePresence(game && game.phase !== 'invite' && !covered ? game : null, 160);
  if (!item || !me) return null;
  return <Duel key={item.id} game={item} me={me} leaving={leaving} />;
}

function Duel({ game, me, floating, leaving }: { game: RpsGame; me: ID; floating?: boolean; leaving?: boolean }) {
  const seat: Seat = game.players[0] === me ? 0 : 1;
  const other: Seat = seat === 0 ? 1 : 0;
  const myUser = useStore((s) => s.users[me]);
  const foe = useStore((s) => s.users[game.players[other]]);
  const name = foe?.displayName ?? 'A pessoa';
  const pick = useRps((s) => (s.pick?.key === turnKey(game) ? s.pick.move : null));
  const shown = useRevealed(game);
  const score = scoreNow(game, shown);
  const need = (game.bestOf + 1) / 2;
  const picking = game.phase === 'pick';
  const over = game.phase === 'over';
  const shaking = game.phase === 'reveal' && !shown;
  const hands = shown ? game.picks : null;

  // 1, 2 e 3 jogam (menos digitando ou com outra janela aberta por cima).
  useEffect(() => {
    if (!picking || pick) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || get().modal) return;
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const move = RPS_MOVES[Number(e.key) - 1];
      if (!move) return;
      e.preventDefault();
      pickRps(game, move);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, picking, pick]);

  const mine = resultClass(game, shown, seat);
  const theirs = resultClass(game, shown, other);

  return (
    <section
      className={`rps${floating ? ' is-float' : ''}${leaving ? ' is-leaving' : ''}`}
      aria-label={`Pedra, papel e tesoura contra ${name}`}
      style={{ '--left': myUser?.accent, '--right': foe?.accent } as CSSProperties}
    >
      <header className="rps-head">
        <span className="label">
          {RPS_FORMAT_LABEL[game.bestOf]}
          {game.bestOf > 1 && !over && ` · rodada ${game.round}`}
        </span>
        <button className="rps-close" onClick={() => quitRps(game)} aria-label={over ? 'Fechar' : 'Desistir'} data-tip={over ? 'Fechar' : 'Desistir'}>
          <X size={15} weight="bold" />
        </button>
      </header>

      <div className="rps-board">
        <div className={`rps-side${mine}`}>
          <Avatar user={myUser} size={34} ring="var(--ink-1)" />
          <span className="rps-name">Você</span>
          {game.bestOf > 1 && <Pips won={score[seat]} of={need} />}
        </div>
        <Hand side="left" move={hands ? hands[seat] : picking ? pick : null} late={Boolean(hands && !hands[seat])} shaking={shaking} thinking={picking && !pick} ready={picking && Boolean(pick)} className={mine} />
        <b className="rps-score" aria-label={`${score[seat]} a ${score[other]}`}>
          {score[seat]} <i>×</i> {score[other]}
        </b>
        <Hand
          side="right"
          move={hands ? hands[other] : null}
          late={Boolean(hands && !hands[other])}
          shaking={shaking}
          thinking={picking && !game.ready[other]}
          ready={picking && game.ready[other]}
          className={theirs}
        />
        <div className={`rps-side${theirs}`}>
          <Avatar user={foe} size={34} ring="var(--ink-1)" />
          <span className="rps-name">{name}</span>
          {game.bestOf > 1 && <Pips won={score[other]} of={need} />}
        </div>
      </div>

      <p className={`rps-status${over ? ' is-over' : ''}`} aria-live="polite">
        {over && game.winner === seat && <Trophy size={18} weight="fill" />}
        {statusText(game, seat, name, pick, shown)}
      </p>

      {over ? (
        <div className="rps-actions">
          <Button onClick={() => quitRps(game)}>Fechar</Button>
          <Button variant="primary" disabled={game.again[seat]} onClick={() => againRps(game)}>
            {game.again[seat] ? `Esperando ${name}…` : game.again[other] ? 'Aceitar revanche' : 'Revanche'}
          </Button>
        </div>
      ) : (
        <div className="rps-moves" role="group" aria-label="Sua jogada">
          {RPS_MOVES.map((m, i) => (
            <button key={m} className={`rps-move${pick === m ? ' is-on' : ''}`} disabled={!picking || Boolean(pick)} aria-pressed={pick === m} onClick={() => pickRps(game, m)}>
              <MoveIcon move={m} size={30} />
              <span>{RPS_NAME[m]}</span>
              <Kbd>{i + 1}</Kbd>
            </button>
          ))}
        </div>
      )}
      {(picking || over) && <TimeBar until={game.until} total={RPS_TIMES[game.phase]} />}
    </section>
  );
}

function statusText(g: RpsGame, seat: Seat, name: string, pick: RpsMove | null, shown: boolean): string {
  const other: Seat = seat === 0 ? 1 : 0;
  if (g.phase === 'pick') {
    if (pick) return g.ready[other] ? 'Lá vai…' : `Esperando ${name}…`;
    return g.ready[other] ? `${name} já escolheu. Sua vez!` : 'Escolha a sua jogada';
  }
  if (g.phase === 'over') {
    if (g.again[other] && !g.again[seat]) return `${name} quer revanche!`;
    return g.winner === seat ? 'Você ganhou a partida!' : `${name} ganhou a partida.`;
  }
  if (!shown || !g.picks) return 'Pedra, papel, tesoura…';
  if (g.winner === null) return 'Empate! De novo.';
  const point = g.winner === seat ? 'Ponto seu!' : `Ponto de ${name}.`;
  if (!g.picks[seat]) return `Você não escolheu a tempo. ${point}`;
  if (!g.picks[other]) return `${name} não escolheu a tempo. ${point}`;
  return `${RPS_VERB[g.picks[g.winner]!]}. ${point}`;
}

function Hand({
  side,
  move,
  shaking,
  thinking,
  ready,
  late,
  className = '',
  size = 46,
}: {
  side: 'left' | 'right';
  /** null = punho fechado */
  move: RpsMove | null;
  shaking?: boolean;
  thinking?: boolean;
  ready?: boolean;
  /** não jogou a tempo */
  late?: boolean;
  className?: string;
  size?: number;
}) {
  return (
    <span className={`rps-hand is-${side}${shaking ? ' is-shaking' : ''}${thinking ? ' is-thinking' : ''}${move ? ' is-open' : ''}${className}`} aria-hidden="true">
      <span className="rps-hand-icon" key={late ? 'late' : (move ?? 'fist')}>
        {late ? <HourglassSimple size={size * 0.7} weight="fill" /> : <MoveIcon move={move ?? 'rock'} size={size} />}
      </span>
      {ready && (
        <i className="rps-ready">
          <Check size={12} weight="bold" />
        </i>
      )}
    </span>
  );
}

function Pips({ won, of }: { won: number; of: number }) {
  return (
    <span className="rps-pips" aria-hidden="true">
      {Array.from({ length: of }, (_, i) => (
        <i key={i} className={i < won ? 'is-on' : ''} />
      ))}
    </span>
  );
}

// ------------------------------------------------------- quem assiste ----
/** Partidas dos outros na sala: uma faixa fina no alto do palco. */
export function RpsSpectator({ channelId }: { channelId: ID }) {
  const games = useRpsOthers(channelId);
  if (!games.length) return null;
  return (
    <div className="rps-watch">
      {games.map((g) => (
        <Watch key={g.id} game={g} />
      ))}
    </div>
  );
}

function Watch({ game }: { game: RpsGame }) {
  const [a, b] = useStore(useShallow((s) => [s.users[game.players[0]], s.users[game.players[1]]]));
  const shown = useRevealed(game);
  const score = scoreNow(game, shown);
  const hands = shown ? game.picks : null;
  const shaking = game.phase === 'reveal' && !shown;
  const picking = game.phase === 'pick';
  const left = resultClass(game, shown, 0);
  const right = resultClass(game, shown, 1);
  return (
    <div
      className="rps-strip"
      style={{ '--left': a?.accent, '--right': b?.accent } as CSSProperties}
      aria-label={`${a?.displayName} contra ${b?.displayName}: ${score[0]} a ${score[1]}`}
      role="img"
    >
      <Avatar user={a} size={24} ring="var(--ink-1)" />
      <span className={`rps-strip-name${left}`}>{a?.displayName}</span>
      <Hand side="left" size={22} move={hands?.[0] ?? null} late={Boolean(hands && !hands[0])} shaking={shaking} ready={picking && game.ready[0]} className={left} />
      <b className="rps-score">
        {score[0]} <i>×</i> {score[1]}
      </b>
      <Hand side="right" size={22} move={hands?.[1] ?? null} late={Boolean(hands && !hands[1])} shaking={shaking} ready={picking && game.ready[1]} className={right} />
      <span className={`rps-strip-name${right}`}>{b?.displayName}</span>
      <Avatar user={b} size={24} ring="var(--ink-1)" />
      {game.phase === 'over' && <Trophy size={15} weight="fill" className="rps-strip-cup" />}
    </div>
  );
}
