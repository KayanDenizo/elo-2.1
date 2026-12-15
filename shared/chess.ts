// ============================================================================
// Regras do xadrez, sem dependência nenhuma. O servidor usa para conferir cada
// lance (ninguém joga lance ilegal mexendo na rede) e o app usa para mostrar
// os lances possíveis e a notação. Conferido com "perft" (contagem de lances
// das posições clássicas) em server/test/chess.test.ts.
//
// Casas: índice 0..63, linha a linha de cima para baixo: 0 = a8, 7 = h8,
// 56 = a1, 63 = h1. Peças: "PNBRQK" brancas, "pnbrqk" pretas, null = vazio.
// ============================================================================

export type Color = 'w' | 'b';
export type Promo = 'q' | 'r' | 'b' | 'n';

export interface Position {
  board: (string | null)[];
  turn: Color;
  /** direitos de roque que sobraram: subconjunto de "KQkq" */
  castling: string;
  /** casa de captura en passant, ou -1 */
  ep: number;
  /** lances desde a última captura ou lance de peão (regra dos 50 lances) */
  half: number;
  full: number;
}

export interface Move {
  from: number;
  to: number;
  piece: string;
  captured: string | null;
  promo?: Promo;
  ep?: boolean;
  castle?: 'K' | 'Q';
  double?: boolean;
}

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KING = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];

const at = (r: number, f: number) => r * 8 + f;
const inside = (r: number, f: number) => r >= 0 && r < 8 && f >= 0 && f < 8;
export const colorOf = (p: string): Color => (p === p.toUpperCase() ? 'w' : 'b');
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const own = (c: Color, p: string) => (c === 'w' ? p.toUpperCase() : p.toLowerCase());

export const squareName = (i: number) => `${'abcdefgh'[i & 7]}${8 - (i >> 3)}`;
export function squareIndex(name: string): number {
  const f = name.charCodeAt(0) - 97;
  const r = 8 - Number(name[1]);
  return inside(r, f) && name.length === 2 ? at(r, f) : -1;
}

// ---------------------------------------------------------------- FEN ---
export function parseFen(fen: string): Position | null {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) return null;
  const board: (string | null)[] = [];
  const rows = parts[0].split('/');
  if (rows.length !== 8) return null;
  for (const row of rows) {
    for (const ch of row) {
      if (/[1-8]/.test(ch)) for (let k = 0; k < Number(ch); k++) board.push(null);
      else if (/[pnbrqkPNBRQK]/.test(ch)) board.push(ch);
      else return null;
    }
    if (board.length % 8 !== 0) return null;
  }
  if (board.length !== 64 || (parts[1] !== 'w' && parts[1] !== 'b')) return null;
  const castling = parts[2] === '-' ? '' : parts[2].replace(/[^KQkq]/g, '');
  return {
    board,
    turn: parts[1],
    castling,
    ep: parts[3] === '-' ? -1 : squareIndex(parts[3]),
    half: Number(parts[4] ?? 0) || 0,
    full: Number(parts[5] ?? 1) || 1,
  };
}

export function toFen(p: Position): string {
  const rows: string[] = [];
  for (let r = 0; r < 8; r++) {
    let row = '';
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const x = p.board[at(r, f)];
      if (!x) empty++;
      else {
        if (empty) row += empty;
        empty = 0;
        row += x;
      }
    }
    rows.push(row + (empty || ''));
  }
  return `${rows.join('/')} ${p.turn} ${p.castling || '-'} ${p.ep >= 0 ? squareName(p.ep) : '-'} ${p.half} ${p.full}`;
}

/** A posição sem os relógios de lance: é o que conta para a repetição. */
export const positionKey = (p: Position) => toFen(p).split(' ').slice(0, 4).join(' ');

// ------------------------------------------------------------ ataques ---
export function attacked(p: Position, sq: number, by: Color): boolean {
  const r = sq >> 3;
  const f = sq & 7;
  const b = p.board;
  // um peão branco ataca de baixo (linha de número maior), um preto, de cima
  const pr = by === 'w' ? r + 1 : r - 1;
  const pawn = own(by, 'p');
  for (const df of [-1, 1]) if (inside(pr, f + df) && b[at(pr, f + df)] === pawn) return true;
  const knight = own(by, 'n');
  for (const [dr, df] of KNIGHT) if (inside(r + dr, f + df) && b[at(r + dr, f + df)] === knight) return true;
  const king = own(by, 'k');
  for (const [dr, df] of KING) if (inside(r + dr, f + df) && b[at(r + dr, f + df)] === king) return true;
  const slide = (dirs: number[][], a: string, q: string) => {
    for (const [dr, df] of dirs) {
      let rr = r + dr;
      let ff = f + df;
      while (inside(rr, ff)) {
        const x = b[at(rr, ff)];
        if (x) {
          if (x === a || x === q) return true;
          break;
        }
        rr += dr;
        ff += df;
      }
    }
    return false;
  };
  return slide(DIAG, own(by, 'b'), own(by, 'q')) || slide(ORTH, own(by, 'r'), own(by, 'q'));
}

export function kingSquare(p: Position, c: Color) {
  return p.board.indexOf(own(c, 'k'));
}

export const inCheck = (p: Position, c: Color = p.turn) => {
  const k = kingSquare(p, c);
  return k >= 0 && attacked(p, k, other(c));
};

// ------------------------------------------------------------- lances ---
export function pseudoMoves(p: Position): Move[] {
  const out: Move[] = [];
  const b = p.board;
  const us = p.turn;
  const them = other(us);
  const enemy = (x: string | null) => Boolean(x) && colorOf(x!) === them;
  const add = (from: number, to: number, extra: Partial<Move> = {}) => out.push({ from, to, piece: b[from]!, captured: b[to], ...extra });

  for (let sq = 0; sq < 64; sq++) {
    const piece = b[sq];
    if (!piece || colorOf(piece) !== us) continue;
    const r = sq >> 3;
    const f = sq & 7;
    switch (piece.toLowerCase()) {
      case 'p': {
        const dir = us === 'w' ? -1 : 1;
        const startRow = us === 'w' ? 6 : 1;
        const lastRow = us === 'w' ? 0 : 7;
        const push = (to: number, extra: Partial<Move> = {}) => {
          if (to >> 3 === lastRow) for (const promo of ['q', 'r', 'b', 'n'] as Promo[]) add(sq, to, { ...extra, promo });
          else add(sq, to, extra);
        };
        const one = at(r + dir, f);
        if (inside(r + dir, f) && !b[one]) {
          push(one);
          const two = at(r + 2 * dir, f);
          if (r === startRow && !b[two]) add(sq, two, { double: true });
        }
        for (const df of [-1, 1]) {
          if (!inside(r + dir, f + df)) continue;
          const to = at(r + dir, f + df);
          if (enemy(b[to])) push(to);
          else if (to === p.ep) out.push({ from: sq, to, piece, captured: own(them, 'p'), ep: true });
        }
        break;
      }
      case 'n':
      case 'k': {
        const steps = piece.toLowerCase() === 'n' ? KNIGHT : KING;
        for (const [dr, df] of steps) {
          if (!inside(r + dr, f + df)) continue;
          const to = at(r + dr, f + df);
          if (!b[to] || enemy(b[to])) add(sq, to);
        }
        break;
      }
      default: {
        const kind = piece.toLowerCase();
        const dirs = kind === 'b' ? DIAG : kind === 'r' ? ORTH : [...DIAG, ...ORTH];
        for (const [dr, df] of dirs) {
          let rr = r + dr;
          let ff = f + df;
          while (inside(rr, ff)) {
            const to = at(rr, ff);
            if (b[to]) {
              if (enemy(b[to])) add(sq, to);
              break;
            }
            add(sq, to);
            rr += dr;
            ff += df;
          }
        }
      }
    }
  }

  // roque: casas do meio vazias, rei fora de xeque e sem passar por casa atacada
  const row = us === 'w' ? 7 : 0;
  const k = at(row, 4);
  if (b[k] === own(us, 'k') && !attacked(p, k, them)) {
    const K = us === 'w' ? 'K' : 'k';
    const Q = us === 'w' ? 'Q' : 'q';
    if (p.castling.includes(K) && b[at(row, 7)] === own(us, 'r') && !b[at(row, 5)] && !b[at(row, 6)] && !attacked(p, at(row, 5), them) && !attacked(p, at(row, 6), them)) {
      out.push({ from: k, to: at(row, 6), piece: b[k]!, captured: null, castle: 'K' });
    }
    if (
      p.castling.includes(Q) &&
      b[at(row, 0)] === own(us, 'r') &&
      !b[at(row, 1)] &&
      !b[at(row, 2)] &&
      !b[at(row, 3)] &&
      !attacked(p, at(row, 3), them) &&
      !attacked(p, at(row, 2), them)
    ) {
      out.push({ from: k, to: at(row, 2), piece: b[k]!, captured: null, castle: 'Q' });
    }
  }
  return out;
}

const CORNER_RIGHT: Record<number, string> = { 63: 'K', 56: 'Q', 7: 'k', 0: 'q' };

export function makeMove(p: Position, m: Move): Position {
  const board = p.board.slice();
  const us = p.turn;
  board[m.to] = m.promo ? own(us, m.promo) : m.piece;
  board[m.from] = null;
  if (m.ep) board[at(m.from >> 3, m.to & 7)] = null;
  if (m.castle) {
    const row = m.from >> 3;
    const [rf, rt] = m.castle === 'K' ? [7, 5] : [0, 3];
    board[at(row, rt)] = board[at(row, rf)];
    board[at(row, rf)] = null;
  }
  let castling = p.castling;
  if (m.piece.toLowerCase() === 'k') castling = castling.replace(us === 'w' ? /[KQ]/g : /[kq]/g, '');
  for (const sq of [m.from, m.to]) if (CORNER_RIGHT[sq]) castling = castling.replace(CORNER_RIGHT[sq], '');
  return {
    board,
    turn: other(us),
    castling,
    ep: m.double ? (m.from + m.to) / 2 : -1,
    half: m.piece.toLowerCase() === 'p' || m.captured ? 0 : p.half + 1,
    full: p.full + (us === 'b' ? 1 : 0),
  };
}

export function legalMoves(p: Position): Move[] {
  return pseudoMoves(p).filter((m) => {
    const next = makeMove(p, m);
    const k = kingSquare(next, p.turn);
    return k >= 0 && !attacked(next, k, next.turn);
  });
}

// ---------------------------------------------------------- notação ----
export const toUci = (m: Move) => `${squareName(m.from)}${squareName(m.to)}${m.promo ?? ''}`;

/** O lance legal que bate com "e2e4" / "e7e8q", ou null. */
export function fromUci(p: Position, uci: string): Move | null {
  if (typeof uci !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return null;
  const from = squareIndex(uci.slice(0, 2));
  const to = squareIndex(uci.slice(2, 4));
  const promo = (uci[4] as Promo | undefined) ?? undefined;
  return legalMoves(p).find((m) => m.from === from && m.to === to && m.promo === promo) ?? null;
}

/** Letras da notação em português: Rei, Dama, Torre, Bispo, Cavalo. */
const PT: Record<string, string> = { k: 'R', q: 'D', r: 'T', b: 'B', n: 'C' };

/** Notação algébrica em português ("Cf3", "exd5", "O-O", "e8=D+"). */
export function san(p: Position, m: Move): string {
  let s: string;
  if (m.castle) s = m.castle === 'K' ? 'O-O' : 'O-O-O';
  else {
    const kind = m.piece.toLowerCase();
    const target = squareName(m.to);
    if (kind === 'p') {
      s = m.captured ? `${squareName(m.from)[0]}x${target}` : target;
      if (m.promo) s += `=${PT[m.promo]}`;
    } else {
      // dois cavalos (ou torres...) podem ir para a mesma casa: diz de onde
      const rivals = legalMoves(p).filter((o) => o.piece === m.piece && o.to === m.to && o.from !== m.from);
      let from = '';
      if (rivals.length) {
        const fromName = squareName(m.from);
        if (!rivals.some((o) => (o.from & 7) === (m.from & 7))) from = fromName[0];
        else if (!rivals.some((o) => o.from >> 3 === m.from >> 3)) from = fromName[1];
        else from = fromName;
      }
      s = `${PT[kind]}${from}${m.captured ? 'x' : ''}${target}`;
    }
  }
  const next = makeMove(p, m);
  if (inCheck(next)) s += legalMoves(next).length ? '+' : '#';
  return s;
}

/** Letras da notação dos livros (inglês) para as nossas. */
const EN: Record<string, string> = { K: 'R', Q: 'D', R: 'T', B: 'B', N: 'C' };

/** Lê um lance escrito em notação inglesa ("Nf3", "exd5", "O-O", "e8=Q+"), o jeito que livros e sites escrevem. */
export function fromSan(p: Position, text: string): Move | null {
  const clean = text.replace(/[+#!?]/g, '').replace(/0/g, 'O').trim();
  const ours = clean.replace(/^[KQRBN]/, (c) => EN[c]!).replace(/=([QRBN])$/, (_, c: string) => `=${EN[c]}`);
  return legalMoves(p).find((m) => san(p, m).replace(/[+#]/g, '') === ours) ?? null;
}

/** Joga uma sequência em notação inglesa ("e4 e5 Nf3"). null se algum lance não vale. */
export function playSan(line: string, fen = START_FEN): { pos: Position; moves: Move[]; uci: string[] } | null {
  let pos = parseFen(fen);
  if (!pos) return null;
  const moves: Move[] = [];
  for (const word of line.split(/\s+/).filter((w) => w && !/^\d+\.+$/.test(w))) {
    const m = fromSan(pos, word.replace(/^\d+\.+/, ''));
    if (!m) return null;
    moves.push(m);
    pos = makeMove(pos, m);
  }
  return { pos, moves, uci: moves.map(toUci) };
}

// -------------------------------------------------------------- fim ----
export type Outcome = 'mate' | 'stalemate' | 'material' | 'fifty' | 'repetition';

/** Material que não dá mate de jeito nenhum: só reis, rei e uma peça menor, ou bispos da mesma cor. */
export function insufficient(p: Position): boolean {
  const rest = p.board.map((x, i) => (x && x.toLowerCase() !== 'k' ? { x, i } : null)).filter(Boolean) as { x: string; i: number }[];
  if (rest.length === 0) return true;
  if (rest.length === 1 && /[nbNB]/.test(rest[0].x)) return true;
  if (rest.every((r) => r.x.toLowerCase() === 'b')) {
    const shade = (i: number) => ((i >> 3) + (i & 7)) % 2;
    return rest.every((r) => shade(r.i) === shade(rest[0].i));
  }
  return false;
}

/**
 * Como a partida está depois do último lance. `seen`: quantas vezes cada
 * posição (positionKey) já apareceu, contando a atual.
 */
export function outcome(p: Position, seen?: Map<string, number>): Outcome | null {
  if (legalMoves(p).length === 0) return inCheck(p) ? 'mate' : 'stalemate';
  if (insufficient(p)) return 'material';
  if (p.half >= 100) return 'fifty';
  if (seen && (seen.get(positionKey(p)) ?? 0) >= 3) return 'repetition';
  return null;
}

/** Joga a partida inteira de novo; null se algum lance não vale (ou veio depois do fim). */
export function replay(moves: string[]): { turn: Color; outcome: Outcome | null } | null {
  let p = parseFen(START_FEN)!;
  const seen = new Map([[positionKey(p), 1]]);
  let end: Outcome | null = null;
  for (const uci of moves) {
    const m = end ? null : fromUci(p, uci);
    if (!m) return null;
    p = makeMove(p, m);
    const key = positionKey(p);
    seen.set(key, (seen.get(key) ?? 0) + 1);
    end = outcome(p, seen);
  }
  return { turn: p.turn, outcome: end };
}

/** Conta as folhas da árvore de lances (só para os testes de regra). */
export function perft(p: Position, depth: number): number {
  if (depth === 0) return 1;
  const moves = legalMoves(p);
  if (depth === 1) return moves.length;
  let n = 0;
  for (const m of moves) n += perft(makeMove(p, m), depth - 1);
  return n;
}
