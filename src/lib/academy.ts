// A Academia de xadrez do lado do app: quem pode ver (cargo "xadrez" em algum
// servidor), o progresso da pessoa (aulas, exercícios) e o repertório que ela
// decora, com revisão espaçada. Tudo fica neste aparelho.
import { create } from 'zustand';
import type { ChessRecord } from '../../shared/protocol.ts';
import { get, toast, useStore, type State } from './store.ts';

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();

/** Tem o cargo "xadrez" (do jeito que estiver escrito: Xadrez, XADREZ, ♟ xadrez…) em algum servidor? */
export function hasChessRole(s: State): boolean {
  const me = s.me?.id;
  if (!me) return false;
  for (const server of Object.values(s.servers)) {
    const mine = s.members[server.id]?.[me]?.roles;
    if (!mine?.length || !server.roles) continue;
    if (server.roles.some((r) => mine.includes(r.id) && norm(r.name) === 'xadrez')) return true;
  }
  return false;
}
export const useChessRole = () => useStore(hasChessRole);

// ------------------------------------------------------------- progresso --
export interface RepLine {
  id: string;
  name: string;
  side: 'w' | 'b';
  /** lances desde o começo, em UCI */
  moves: string[];
  /** caixinha da revisão espaçada: 0 = revisar já, 5 = já sabe bem */
  box: number;
  due: number;
  /** de qual abertura veio (para não pôr duas vezes) */
  from?: string;
}
interface Progress {
  lessons: Record<string, number>;
  puzzles: Record<string, true>;
  rep: RepLine[];
}
interface AcademyUi extends Progress {
  me: string | null;
  /** abrir direto na análise de uma partida guardada */
  analyse: { moves: string[]; perspective: 'w' | 'b'; title: string } | null;
}
const EMPTY: Progress = { lessons: {}, puzzles: {}, rep: [] };
const key = (me: string) => `sintonia.academia.${me}`;

export const useAcademy = create<AcademyUi>(() => ({ ...EMPTY, me: null, analyse: null }));

/** Carrega o progresso da conta que está usando o app (outra conta no mesmo aparelho tem o seu). */
export function loadAcademy() {
  const me = get().me?.id ?? null;
  if (useAcademy.getState().me === me) return;
  let saved: Progress = EMPTY;
  if (me) {
    try {
      const raw = JSON.parse(localStorage.getItem(key(me)) ?? 'null');
      if (raw && typeof raw === 'object') saved = { lessons: raw.lessons ?? {}, puzzles: raw.puzzles ?? {}, rep: Array.isArray(raw.rep) ? raw.rep : [] };
    } catch {}
  }
  useAcademy.setState({ ...saved, me });
}

function save(change: Partial<Progress>) {
  useAcademy.setState(change);
  const { me, lessons, puzzles, rep } = useAcademy.getState();
  if (me) localStorage.setItem(key(me), JSON.stringify({ lessons, puzzles, rep }));
}

export function lessonDone(id: string, steps: number) {
  const before = useAcademy.getState().lessons[id] ?? 0;
  if (steps > before) save({ lessons: { ...useAcademy.getState().lessons, [id]: steps } });
}
export function puzzleSolved(id: string) {
  if (!useAcademy.getState().puzzles[id]) save({ puzzles: { ...useAcademy.getState().puzzles, [id]: true } });
}

// -------------------------------------------------------- repertório ------
const DAY = 86_400_000;
/** Quanto esperar até revisar de novo, por caixinha. */
const WAIT = [0, 1, 3, 7, 16, 35].map((d) => d * DAY);

export function addLine(line: Omit<RepLine, 'id' | 'box' | 'due'>) {
  const rep = useAcademy.getState().rep;
  if (line.from && rep.some((r) => r.from === line.from)) return toast('Essa abertura já está no seu repertório.');
  if (rep.some((r) => r.side === line.side && r.moves.join() === line.moves.join())) return toast('Essa linha já está no seu repertório.');
  save({ rep: [...rep, { ...line, id: Math.random().toString(36).slice(2, 10), box: 0, due: Date.now() }] });
  toast(`"${line.name}" entrou no seu repertório.`, 'ok');
}
export function removeLine(id: string) {
  save({ rep: useAcademy.getState().rep.filter((r) => r.id !== id) });
}
/** Treinou a linha: acertou tudo sobe uma caixinha, errou volta para o começo. */
export function reviewed(id: string, clean: boolean) {
  save({
    rep: useAcademy.getState().rep.map((r) => {
      if (r.id !== id) return r;
      const box = clean ? Math.min(WAIT.length - 1, r.box + 1) : 0;
      return { ...r, box, due: Date.now() + (clean ? WAIT[box]! : 10 * 60_000) };
    }),
  });
}
export const dueLines = (rep: RepLine[], now = Date.now()) => rep.filter((r) => r.due <= now);

/** Uma partida de "Minhas partidas" aberta na análise. */
export function analyseRecord(r: ChessRecord, me: string | undefined, title: string) {
  useAcademy.setState({ analyse: { moves: r.moves, perspective: r.black === me ? 'b' : 'w', title } });
}

// ------------------------------------------------------- porta secreta ----
/** Quando a pessoa ganha o cargo, avisa uma vez só (por conta, neste aparelho). */
export function watchChessRole() {
  let had: boolean | null = null;
  return useStore.subscribe((s) => {
    if (!s.me) return;
    const has = hasChessRole(s);
    if (had === has) return;
    const first = had === null;
    had = has;
    const seen = `sintonia.academia.porta.${s.me.id}`;
    if (!has || localStorage.getItem(seen)) return;
    localStorage.setItem(seen, '1');
    // na primeira olhada, só avisa se o cargo é novo; quem já tinha também ganha o aviso uma vez
    setTimeout(() => toast(first ? 'Cargo xadrez: a Academia de xadrez está aberta para você. Fica em Xadrez, na aba Academia.' : 'Você ganhou o cargo xadrez: a Academia de xadrez abriu. Fica em Xadrez, na aba Academia.', 'ok'), 1200);
  });
}
