// ============================================================================
// Quadro de ideias — uma folha por sala de voz.
//
// Alguém abre e a sala toda vê. Quem abriu manda: escolhe quem desenha, limpa
// e fecha. Se essa pessoa sai, o quadro passa para outra da sala; quando a
// sala esvazia, ele fecha. Os traços ficam no banco: abrir de novo, outro dia,
// traz a folha como estava.
// ============================================================================
import { BOARD, canDraw, cleanStroke, type BoardRule, type BoardState, type Stroke } from '../../shared/board.ts';
import type { ID } from '../../shared/protocol.ts';
import type { Store } from './db.ts';

interface Open extends Omit<BoardState, 'strokes' | 'allowed'> {
  allowed: Set<ID>;
  strokes: Map<ID, Stroke>;
  /** quantos números já tem na folha */
  weight: number;
}
const weigh = (s: Stroke) => s.pts.length + (s.text?.length ?? 0);

export class Boards {
  private open = new Map<ID, Open>();
  private store: Store;
  constructor(store: Store) {
    this.store = store;
  }

  get(channelId: ID): BoardState | null {
    const b = this.open.get(channelId);
    return b ? { serverId: b.serverId, channelId, host: b.host, rule: b.rule, allowed: [...b.allowed], strokes: [...b.strokes.values()] } : null;
  }

  /** Abre a folha da sala. false = já estava aberta. */
  start(serverId: ID, channelId: ID, host: ID): boolean {
    if (this.open.has(channelId)) return false;
    const strokes = this.store.boardStrokes(channelId);
    this.open.set(channelId, {
      serverId,
      channelId,
      host,
      rule: 'all',
      allowed: new Set(),
      strokes: new Map(strokes.map((s) => [s.id, s])),
      weight: strokes.reduce((n, s) => n + weigh(s), 0),
    });
    return true;
  }

  close(channelId: ID) {
    return this.open.delete(channelId);
  }

  isHost(channelId: ID, userId: ID) {
    return this.open.get(channelId)?.host === userId;
  }
  canDraw(channelId: ID, userId: ID, boss: boolean) {
    const b = this.open.get(channelId);
    return Boolean(b && (boss || canDraw({ ...b, allowed: [...b.allowed] }, userId)));
  }

  setRule(channelId: ID, rule: BoardRule, allowed: ID[]) {
    const b = this.open.get(channelId);
    if (!b) return;
    b.rule = rule;
    b.allowed = new Set(allowed);
  }

  /** Guarda o traço; 'full' = a folha encheu, null = não dá para usar. */
  add(channelId: ID, userId: ID, raw: unknown): Stroke | 'full' | null {
    const b = this.open.get(channelId);
    const clean = cleanStroke(raw);
    if (!b || !clean || b.strokes.has(clean.id) || this.store.hasStroke(clean.id)) return null;
    const stroke: Stroke = { ...clean, by: userId };
    if (b.weight + weigh(stroke) > BOARD.sheetMax) return 'full';
    b.strokes.set(stroke.id, stroke);
    b.weight += weigh(stroke);
    this.store.addStroke(channelId, stroke);
    return stroke;
  }

  /** Apaga os traços pedidos: cada um os seus; quem manda, qualquer um. */
  erase(channelId: ID, userId: ID, boss: boolean, ids: ID[]): ID[] {
    const b = this.open.get(channelId);
    if (!b) return [];
    const gone = [...new Set(ids)].filter((id) => {
      const s = b.strokes.get(id);
      return s && (boss || s.by === userId);
    });
    for (const id of gone) {
      b.weight -= weigh(b.strokes.get(id)!);
      b.strokes.delete(id);
    }
    if (gone.length) this.store.removeStrokes(gone);
    return gone;
  }

  clear(channelId: ID) {
    const b = this.open.get(channelId);
    if (!b) return;
    b.strokes.clear();
    b.weight = 0;
    this.store.clearBoard(channelId);
  }

  /** Alguém saiu. `left`: quem ficou na sala, na ordem em que entrou. */
  left(channelId: ID, userId: ID, left: ID[]): 'closed' | 'host' | null {
    const b = this.open.get(channelId);
    if (!b) return null;
    if (!left.length) {
      this.open.delete(channelId);
      return 'closed';
    }
    if (b.host !== userId || left.includes(userId)) return null; // só trocou de janela
    b.host = left[0]!;
    return 'host';
  }
}
