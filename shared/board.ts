// Quadro de ideias da sala de voz: uma folha para desenhar junto. O servidor
// guarda os traços e decide quem desenha; o app só desenha o que chega.
import type { ID } from './protocol.ts';

export const BOARD = {
  /** tamanho da folha, em pontos: igual para todo mundo, seja qual for a tela */
  w: 1600,
  h: 1000,
  /** números num traço só (x, y, x, y…) */
  strokeMax: 800,
  /** números na folha toda (uns 300 KB): passou disso, precisa apagar */
  sheetMax: 60_000,
  textMax: 140,
} as const;

/** As tintas. O nome vai para quem usa leitor de tela. */
export const INKS = [
  { name: 'preto', color: '#23221f' },
  { name: 'azul', color: '#2356b8' },
  { name: 'vermelho', color: '#cf3527' },
  { name: 'verde', color: '#2c7d3c' },
  { name: 'laranja', color: '#e07a15' },
  { name: 'roxo', color: '#7a3fb0' },
] as const;
/** espessura do traço (e corpo do texto) de cada tamanho */
export const PEN = [4, 9, 18] as const;
export const MARKER = [22, 38, 60] as const;
export const TEXT = [26, 42, 68] as const;

export type StrokeTool = 'pen' | 'marker' | 'text';
export interface Stroke {
  id: ID;
  /** quem fez; null = conta apagada */
  by: ID | null;
  tool: StrokeTool;
  ink: number;
  size: number;
  /** x, y, x, y… ; no texto, só o canto de onde ele começa */
  pts: number[];
  text?: string;
}

/** all = todo mundo da sala desenha · some = só quem foi escolhido */
export type BoardRule = 'all' | 'some';
export interface BoardState {
  serverId: ID;
  channelId: ID;
  /** quem manda no quadro agora (abriu, ou herdou de quem saiu) */
  host: ID;
  rule: BoardRule;
  /** escolhidos para desenhar, quando a regra é `some` */
  allowed: ID[];
  strokes: Stroke[];
}

/** `boss`: manda no quadro (abriu, ou tem o cargo de cuidar dos canais). */
export const canDraw = (b: Pick<BoardState, 'rule' | 'allowed' | 'host'>, userId: ID, boss = false) =>
  boss || b.host === userId || b.rule === 'all' || b.allowed.includes(userId);

const int = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : null);

/** Confere um traço que veio do app; null = não dá para usar. */
export function cleanStroke(raw: unknown): Omit<Stroke, 'by'> | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  if (typeof s.id !== 'string' || !/^[\w-]{8,40}$/.test(s.id)) return null;
  if (s.tool !== 'pen' && s.tool !== 'marker' && s.tool !== 'text') return null;
  if (!Number.isInteger(s.ink) || !INKS[s.ink as number] || !Number.isInteger(s.size) || !PEN[s.size as number]) return null;
  if (!Array.isArray(s.pts) || s.pts.length < 2 || s.pts.length % 2 || s.pts.length > BOARD.strokeMax) return null;
  const pts: number[] = [];
  for (const [i, v] of s.pts.entries()) {
    const n = int(v, i % 2 ? BOARD.h : BOARD.w);
    if (n === null) return null;
    pts.push(n);
  }
  const base = { id: s.id, tool: s.tool, ink: s.ink as number, size: s.size as number } as const;
  if (s.tool !== 'text') return { ...base, pts };
  const text = typeof s.text === 'string' ? s.text.replace(/[\u0000-\u0009\u000b-\u001f]/g, '').trim().slice(0, BOARD.textMax) : '';
  return text ? { ...base, pts: pts.slice(0, 2), text } : null;
}

/** Distância de um ponto a um traço (para a borracha). */
export function distanceTo(pts: number[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    const ax = pts[i]!;
    const ay = pts[i + 1]!;
    const bx = pts[i + 2] ?? ax;
    const by = pts[i + 3] ?? ay;
    const len = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = len ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len)) : 0;
    best = Math.min(best, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
  }
  return best;
}
