// O Stockfish, só para a Academia de xadrez. Roda num worker à parte (o
// arquivo vem do jeito que está no pacote, em src/vendor/stockfish) e fala UCI
// por mensagens: "position fen …", "go depth 14", e volta "info … pv …" e
// "bestmove e2e4". Uma conta de cada vez; pedir outra no meio para a anterior.
import sfJs from '../vendor/stockfish/stockfish-19-lite-single.js?url';
import sfWasm from '../vendor/stockfish/stockfish-19-lite-single.wasm?url';

/** Uma linha que o motor achou. Nota sempre do ponto de vista das brancas. */
export interface EngineLine {
  rank: number;
  depth: number;
  /** centésimos de peão (+ é bom para as brancas) */
  cp: number | null;
  /** mate em N (+ as brancas dão, - as pretas dão) */
  mate: number | null;
  pv: string[];
}

export interface EngineAsk {
  fen: string;
  depth?: number;
  movetime?: number;
  /** quantas linhas diferentes (1 a 5) */
  lines?: number;
  /** 0 a 20: abaixo de 20 ele erra de propósito */
  skill?: number;
}

type Job = EngineAsk & {
  onInfo?: (lines: EngineLine[]) => void;
  onDone: (best: string | null, lines: EngineLine[]) => void;
};

let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let current: Job | null = null;
let next: Job | null = null;
let lines: EngineLine[] = [];
let lastInfo = 0;
let failed = false;
const opts = { lines: 0, skill: -1 };
const waiting: ((line: string) => boolean)[] = [];

const send = (cmd: string) => worker?.postMessage(cmd);

function boot(): Promise<void> {
  if (ready) return ready;
  ready = new Promise((resolve, reject) => {
    try {
      const wasm = new URL(sfWasm, location.href).href;
      worker = new Worker(`${sfJs}#${encodeURIComponent(wasm)}`);
    } catch (e) {
      failed = true;
      reject(e);
      return;
    }
    const timer = setTimeout(() => {
      failed = true;
      reject(new Error('O Stockfish não respondeu.'));
    }, 15_000);
    worker.onerror = () => {
      failed = true;
      clearTimeout(timer);
      reject(new Error('Não deu para ligar o Stockfish.'));
    };
    worker.onmessage = (e: MessageEvent<string>) => hear(String(e.data));
    waiting.push((line) => {
      if (line !== 'uciok') return false;
      send('isready');
      waiting.push((l) => {
        if (l !== 'readyok') return false;
        clearTimeout(timer);
        resolve();
        return true;
      });
      return true;
    });
    send('uci');
  });
  return ready;
}

function hear(line: string) {
  const w = waiting[0];
  if (w && w(line)) waiting.shift();
  if (line.startsWith('info ') && line.includes(' pv ')) return onInfo(line);
  if (line.startsWith('bestmove')) return onBest(line);
}

function onInfo(line: string) {
  const job = current;
  if (!job) return;
  const num = (key: string) => {
    const m = line.match(new RegExp(`\\b${key} (-?\\d+)`));
    return m ? Number(m[1]) : null;
  };
  const rank = num('multipv') ?? 1;
  const depth = num('depth') ?? 0;
  let cp = num('score cp');
  let mate = num('score mate');
  // o motor fala do ponto de vista de quem joga; aqui fica sempre das brancas
  if (job.fen.split(' ')[1] === 'b') {
    if (cp !== null) cp = -cp;
    if (mate !== null) mate = -mate;
  }
  const pv = line.split(' pv ')[1]?.trim().split(/\s+/) ?? [];
  lines = [...lines.filter((l) => l.rank !== rank), { rank, depth, cp, mate, pv }].sort((a, b) => a.rank - b.rank);
  const now = performance.now();
  if (job.onInfo && now - lastInfo > 120) {
    lastInfo = now;
    job.onInfo(lines);
  }
}

function onBest(line: string) {
  const job = current;
  current = null;
  const best = line.split(/\s+/)[1];
  if (job && job !== next) job.onDone(best && best !== '(none)' ? best : null, lines);
  if (next) start(next);
}

function start(job: Job) {
  next = null;
  current = job;
  lines = [];
  lastInfo = 0;
  const want = Math.max(1, Math.min(5, job.lines ?? 1));
  if (want !== opts.lines) {
    send(`setoption name MultiPV value ${want}`);
    opts.lines = want;
  }
  const skill = Math.max(0, Math.min(20, job.skill ?? 20));
  if (skill !== opts.skill) {
    send(`setoption name Skill Level value ${skill}`);
    opts.skill = skill;
  }
  send(`position fen ${job.fen}`);
  send(job.movetime ? `go movetime ${job.movetime}` : `go depth ${job.depth ?? 14}`);
}

/**
 * Pede uma conta. `onInfo` vai recebendo as linhas enquanto ele pensa;
 * `onDone` recebe o melhor lance. Devolve uma função que cancela.
 */
export function analyse(ask: EngineAsk, onInfo: Job['onInfo'], onDone: Job['onDone'] = () => {}): () => void {
  const job: Job = { ...ask, onInfo, onDone };
  boot()
    .then(() => {
      if (job.onDone === noop) return; // cancelado antes de ligar
      if (current) {
        next = job;
        send('stop');
      } else start(job);
    })
    .catch(() => job.onDone(null, []));
  return () => {
    job.onInfo = undefined;
    job.onDone = noop;
    if (next === job) next = null;
    if (current === job) send('stop');
  };
}
const noop = () => {};

/** O lance que ele jogaria (em uma partida contra ele, com o nível dado). */
export function bestMove(ask: EngineAsk): Promise<string | null> {
  return new Promise((resolve) => analyse(ask, undefined, (best) => resolve(best)));
}

export const engineFailed = () => failed;
/** Liga o motor antes de precisar (o arquivo tem 1,8 MB). */
export const warmEngine = () => {
  boot().catch(() => {});
};
