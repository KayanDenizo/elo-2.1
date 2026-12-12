// O robô pensa aqui, fora da tela: conta pesada não pode engasgar o app.
import { parseFen } from '../../shared/chess.ts';
import { think, type BotLevel } from '../../shared/chessBot.ts';

export interface BotAsk {
  n: number;
  fen: string;
  level: BotLevel;
  seen: [string, number][];
}

self.onmessage = (e: MessageEvent<BotAsk>) => {
  const { n, fen, level, seen } = e.data;
  self.postMessage({ n, uci: think(parseFen(fen)!, level, { seen: new Map(seen) }) });
};
