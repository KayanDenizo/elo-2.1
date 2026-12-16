// O edit do xeque-mate, no estilo dos edits do Fischer que rodam por aí, mas
// feito do zero com a própria partida (sem foto, vídeo ou música de ninguém):
//
//   1. o gráfico de "rating" subindo: uma linha para cada lado, mais as
//      linhas dos "rivais", e quem deu o mate passa todo mundo até 2785;
//   2. a "foto" em preto e branco: o enxadrista sentado com a foto de quem
//      ganhou no rosto (EditPortrait.tsx), zoom lento, a frase com o Elo de
//      quem ganhou brilhando e a legenda embaixo.
//
// O ritmo é o da trilha em lib/sounds.ts (editTrack) e o visual está em
// styles/mate-edit.css. Clique em qualquer ponto pula.
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { fromUci, inCheck, makeMove, parseFen, START_FEN, type Color } from '../../../shared/chess.ts';
import { plural } from '../../lib/format.ts';
import { Portrait, type FaceSpot } from './EditPortrait.tsx';

/** Quando o gráfico aparece, quando corta para a frase e quando acaba (ms). */
export const RACE_AT = 650;
export const QUOTE_AT = 3900;
export const EDIT_MS = 7800;
/** O "rating" de quem ganha no fim: o pico do Fischer. */
const PEAK = 2785;

export type EditPhase = 'race' | 'quote';

// ------------------------------------------------------------ o gráfico ---
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
/** As linhas dos "rivais", atrás das duas que importam. */
const RIVALS = ['#e98a3c', '#e8c547', '#3f8fd8', '#2fb5a4', '#d4495e', '#93c46b'];
const WINNER_COLOR = '#f5f2e9';
const LOSER_COLOR = '#5fa8ec';
/** Onde o gráfico fica dentro do quadrado (em %): as linhas entram pela borda e a direita é dos nomes. */
const X0 = -4;
const X1 = 56;
/** Faixa de altura usada (em %): em cima o "lance", embaixo a legenda. */
const Y_TOP = 17;
const Y_BOTTOM = 80;

type Pt = [number, number];
export interface RaceLine {
  pts: Pt[];
  /** "rating" a cada ponto, para o número que sobe junto com a ponta */
  ratings: number[];
  color: string;
}
export interface Race {
  winner: RaceLine;
  loser: RaceLine;
  rivals: RaceLine[];
  moves: number;
}

/** Catmull-Rom: passa pelos pontos com curva suave (as linhas do vídeo são curvas, não degraus). */
function smooth(ys: number[], steps = 64): number[] {
  const out: number[] = [];
  const n = ys.length;
  for (let s = 0; s < steps; s++) {
    const f = (s / (steps - 1)) * (n - 1);
    const i = Math.min(n - 2, Math.floor(f));
    const u = f - i;
    const p0 = ys[Math.max(0, i - 1)]!;
    const p1 = ys[i]!;
    const p2 = ys[i + 1]!;
    const p3 = ys[Math.min(n - 1, i + 2)]!;
    out.push(0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u));
  }
  return out;
}
/** Uma curva de "rating" (amostrada em poucos pontos e alisada), ainda sem lugar na tela. */
function line(samples: number[], color: string): RaceLine {
  // a curva pode passar um pouco do ponto: ninguém passa de 2785
  return { ratings: smooth(samples).map((r) => Math.min(PEAK, r)), color, pts: [] };
}
/** Põe as linhas na tela: o menor "rating" de todas embaixo, 2785 em cima. */
function place(lines: RaceLine[]) {
  const lo = Math.min(...lines.flatMap((l) => l.ratings)) - 30;
  const hi = PEAK + 25;
  for (const l of lines) {
    const n = l.ratings.length - 1;
    l.pts = l.ratings.map((r, i) => [X0 + ((X1 - X0) * i) / n, Y_BOTTOM - ((r - lo) / (hi - lo)) * (Y_BOTTOM - Y_TOP)]);
  }
}
/** Os valores de `hist` em `k` pontos igualmente espaçados. */
function sample(hist: number[], k: number): number[] {
  return Array.from({ length: k }, (_, i) => {
    const f = (i / (k - 1)) * (hist.length - 1);
    const a = Math.floor(f);
    const b = Math.min(hist.length - 1, a + 1);
    return hist[a]! + (hist[b]! - hist[a]!) * (f - a);
  });
}
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A corrida sai da própria partida: cada lado sobe um pouco a cada lance e
 * mais quando come peça, dá xeque ou promove. O mate leva quem ganhou ao
 * topo (2785); o resto fica na proporção.
 */
export function raceOf(moves: string[], winner: Color): Race {
  let p = parseFen(START_FEN)!;
  const score = { w: 0, b: 0 };
  const hist = { w: [0], b: [0] };
  for (const uci of moves) {
    const m = fromUci(p, uci);
    if (!m) break;
    const side = p.turn;
    let gain = 0.4 + (m.captured ? (VALUE[m.captured.toLowerCase()] ?? 0) : 0) + (m.promo ? 4 : 0);
    p = makeMove(p, m);
    if (inCheck(p)) gain += 0.8;
    score[side] += gain;
    hist.w.push(score.w);
    hist.b.push(score.b);
  }
  const loser: Color = winner === 'w' ? 'b' : 'w';
  // o mate: quem ganhou sobe numa curva no último terço da partida, não num risco reto
  const top = Math.max(score.w, score.b) * 1.3 + 2;
  const bump = top - score[winner];
  const n = hist[winner].length;
  hist[winner] = hist[winner].map((v, i) => {
    const f = (i / Math.max(1, n - 1) - 0.55) / 0.45;
    return f > 0 ? v + bump * f * f : v;
  });
  hist[winner].push(top);
  hist[loser].push(score[loser]);
  const rating = (v: number) => 1450 + ((PEAK - 1450) * v) / top;
  const rnd = seeded(moves.length * 7919 + moves.join('').length);
  const rivals = RIVALS.map((color) => {
    const start = 1470 + rnd() * 420;
    const end = Math.min(PEAK - 70, 1950 + rnd() * 760);
    const bend = 0.55 + rnd() * 1.5;
    const wob = (rnd() - 0.5) * 160;
    return line(
      Array.from({ length: 8 }, (_, i) => {
        const f = i / 7;
        return start + (end - start) * f ** bend + wob * Math.sin(f * Math.PI);
      }),
      color,
    );
  });
  const race = {
    winner: line(sample(hist[winner].map(rating), 9), WINNER_COLOR),
    loser: line(sample(hist[loser].map((v) => Math.min(PEAK - 40, rating(v))), 9), LOSER_COLOR),
    rivals,
    moves: Math.ceil(moves.length / 2),
  };
  place([race.winner, race.loser, ...rivals]);
  return race;
}

/** Até onde a linha já foi desenhada (u de 0 a 1): os pontos e a ponta. */
function upTo(l: RaceLine, u: number): { pts: Pt[]; tip: Pt; rating: number } {
  const k = u * (l.pts.length - 1);
  const i = Math.floor(k);
  const f = k - i;
  const a = l.pts[i]!;
  const b = l.pts[Math.min(l.pts.length - 1, i + 1)]!;
  const tip: Pt = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  const r = l.ratings[i]! + (l.ratings[Math.min(l.ratings.length - 1, i + 1)]! - l.ratings[i]!) * f;
  return { pts: [...l.pts.slice(0, i + 1), tip], tip, rating: r };
}

const reduced = () =>
  typeof document !== 'undefined' &&
  (document.documentElement.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches);

/** O desenho do gráfico leva 2,6 s, começando logo depois de ele aparecer, já com o começo da história na tela. */
const DRAW_DELAY = RACE_AT + 120;
const DRAW_MS = 2600;
const DRAW_FROM = 0.3;
const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);

function RaceChart({ race, names, faces }: { race: Race; names: [string, string]; faces: [ReactNode, ReactNode] }) {
  const [u, setU] = useState(() => (reduced() ? 1 : DRAW_FROM));
  useEffect(() => {
    if (reduced()) return;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0 - DRAW_DELAY) / DRAW_MS));
      setU(DRAW_FROM + (1 - DRAW_FROM) * ease(k));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const rivals = race.rivals.map((l) => upTo(l, u));
  const w = upTo(race.winner, u);
  const l = upTo(race.loser, u);
  // os dois nomes não se atropelam: se as pontas estão perto, abrem espaço
  let yw = w.tip[1];
  let yl = l.tip[1];
  if (Math.abs(yw - yl) < 11) {
    const mid = (yw + yl) / 2;
    const up = yw <= yl ? -1 : 1;
    yw = mid + up * 5.5;
    yl = mid - up * 5.5;
  }
  const poly = (pts: Pt[]) => pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const move = Math.max(1, Math.round(u * race.moves));
  const next = move < race.moves ? move + 1 : null;
  return (
    <div className={`edit-race${u >= 1 ? ' is-done' : ''}`}>
      <i className="race-grid" />
      <i className="race-scan" />
      <span className="race-move mono">
        <b>lance {move}</b>
        {next && <b className="is-next">lance {next}</b>}
      </span>
      <svg className="race-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {rivals.map((r, i) => (
          <polyline key={i} points={poly(r.pts)} stroke={race.rivals[i]!.color} className="is-rival" />
        ))}
        <polyline points={poly(l.pts)} stroke={race.loser.color} className="is-loser" />
        <polyline points={poly(w.pts)} stroke={race.winner.color} className="is-winner" />
      </svg>
      {rivals.map((r, i) => (
        <i key={i} className="race-dot" style={{ left: `${r.tip[0]}%`, top: `${r.tip[1]}%`, background: race.rivals[i]!.color }} />
      ))}
      <span className="race-head is-loser" style={{ left: `${l.tip[0]}%`, top: `${yl}%`, '--c': race.loser.color } as CSSProperties}>
        <span className="race-face">{faces[1]}</span>
        <span className="race-name">
          <span>{names[1]}</span>
          <b className="mono">{Math.round(l.rating)}</b>
        </span>
      </span>
      <span className="race-head is-winner" style={{ left: `${w.tip[0]}%`, top: `${yw}%`, '--c': race.winner.color } as CSSProperties}>
        <span className="race-face">{faces[0]}</span>
        <span className="race-name">
          <span>{names[0]}</span>
          <b className="mono">{Math.round(w.rating)}</b>
        </span>
      </span>
      <span className="race-cap">
        <b className="is-1">[TUDO]</b>
        <b className="is-2">[CALCULADO]</b>
      </span>
    </div>
  );
}

// ------------------------------------------------------------- a frase ---
export interface EditElo {
  now: number;
  delta: number;
}
function Quote({ winner, moves, face, elo, portrait }: { winner: string; moves: number; face: ReactNode; elo: EditElo | null; portrait?: { url: string; face: FaceSpot } | null }) {
  return (
    <div className="edit-photo">
      <Portrait face={face} image={portrait} />
      <i className="edit-grain" />
      <i className="edit-vignette" />
      <i className="edit-glitch" />
      <p className="edit-quote">
        <span>
          “Odeio xadrez...” ({elo ? elo.now : PEAK} ELO)
          {elo && elo.delta !== 0 && <b className="edit-delta">{elo.delta > 0 ? `+${elo.delta}` : elo.delta}</b>}
        </span>
        <small>-{winner}</small>
      </p>
      <span className="edit-subs">
        <b className="is-1">Xeque...</b>
        <b className="is-2">...e mate.</b>
        <b className="is-3">{plural(moves, 'lance', 'lances')}. Fim de jogo.</b>
      </span>
      <i className="edit-fade" />
    </div>
  );
}

/**
 * O edit inteiro, por cima do tabuleiro. `names` e `faces` vêm na ordem
 * [quem ganhou, quem perdeu]. A fase muda por fora (Chess.tsx), que também
 * cuida da câmera no tabuleiro.
 */
export function MateEdit({
  phase,
  moves,
  winner,
  names,
  faces,
  elo,
  portrait,
  onSkip,
}: {
  phase: EditPhase;
  moves: string[];
  winner: Color;
  names: [string, string];
  faces: [ReactNode, ReactNode];
  /** o Elo de quem ganhou (null: sem Elo, fica o do Fischer) */
  elo: EditElo | null;
  /** a imagem que o dono do servidor escolheu no lugar do desenho */
  portrait?: { url: string; face: FaceSpot } | null;
  onSkip: () => void;
}) {
  const race = useMemo(() => raceOf(moves, winner), [moves, winner]);
  return (
    <div className={`mate-edit is-${phase}`} role="status" aria-label={`Xeque-mate. ${names[0]} venceu em ${plural(race.moves, 'lance', 'lances')}.`} onClick={onSkip}>
      {phase === 'race' ? (
        <RaceChart race={race} names={names} faces={faces} />
      ) : (
        <Quote winner={names[0]} moves={race.moves} face={faces[0]} elo={elo} portrait={portrait} />
      )}
    </div>
  );
}
