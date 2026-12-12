// Quadro de ideias, do lado do app: guarda a folha da sala, manda os traços e
// junta o que os outros estão desenhando agora. Quem decide é o servidor.
import { create } from 'zustand';
import { canDraw, type BoardRule, type BoardState, type Stroke, type StrokeTool } from '../../shared/board.ts';
import type { ID } from '../../shared/protocol.ts';
import { canI } from './perms.ts';
import { send } from './socket.ts';
import { play } from './sounds.ts';
import { get, onServerEvent, roomName, toast, type useStore } from './store.ts';

type State = ReturnType<typeof useStore.getState>;
export type BoardTool = StrokeTool | 'eraser';

interface BoardUi {
  board: BoardState | null;
  /** escondi o quadro no meu palco */
  hidden: boolean;
  /** traços que os outros ainda estão fazendo, por pessoa */
  live: Record<ID, Stroke>;
  /** os meus, mandados e ainda não confirmados */
  pending: Stroke[];
  tool: BoardTool;
  ink: number;
  size: number;
}
export const useBoard = create<BoardUi>(() => ({ board: null, hidden: false, live: {}, pending: [], tool: 'pen', ink: 0, size: 1 }));

/** O app de todo mundo aqui tem quadro? Basta o meu: quem não tem só não vê. */
export const boardSupported = (s: State) => Boolean(s.sessionId && s.voice[s.sessionId]?.board);

/** Mando neste quadro (abri, ou meu cargo cuida dos canais)? */
export const isBoss = (b: BoardState) => b.host === get().me?.id || canI(get(), b.serverId, 'manageChannels');
export const iCanDraw = (b: BoardState) => canDraw(b, get().me?.id ?? '', isBoss(b));

const tell = (op: Parameters<typeof send>[0]) => {
  if (!send(op)) toast('Sem conexão com o servidor agora.', 'error');
};
export const openBoard = () => {
  useBoard.setState({ hidden: false });
  tell({ op: 'board.open' });
};
export const closeBoard = () => tell({ op: 'board.close' });
export const clearBoard = () => tell({ op: 'board.clear' });
export const setBoardRule = (rule: BoardRule, allowed: ID[]) => tell({ op: 'board.rule', rule, allowed });

/** Quanto esperar a confirmação de um traço antes de desistir dele. */
const GIVE_UP = 4000;
export function addStroke(s: Omit<Stroke, 'by'>) {
  const stroke: Stroke = { ...s, by: get().me!.id };
  useBoard.setState((u) => ({ pending: [...u.pending, stroke] }));
  tell({ op: 'board.add', stroke: s });
  setTimeout(() => useBoard.setState((u) => ({ pending: u.pending.filter((p) => p.id !== s.id) })), GIVE_UP);
}
/** O traço no meio do caminho, para os outros verem a mão andando. */
export const sendLive = (stroke: Omit<Stroke, 'by'>) => send({ op: 'board.live', stroke });

export function eraseStrokes(ids: ID[]) {
  if (!ids.length) return;
  drop(ids);
  tell({ op: 'board.erase', ids });
}
/** Desfaz o meu último traço. */
export function undoStroke() {
  const { board } = useBoard.getState();
  const last = board?.strokes.findLast((s) => s.by === get().me?.id);
  if (last) eraseStrokes([last.id]);
}

const drop = (ids: ID[]) =>
  useBoard.setState((u) => (u.board ? { board: { ...u.board, strokes: u.board.strokes.filter((s) => !ids.includes(s.id)) } } : u));
const noLive = (live: Record<ID, Stroke>, userId: ID | null) => {
  if (!userId || !live[userId]) return live;
  const { [userId]: _, ...rest } = live;
  return rest;
};

export function startBoard() {
  const timers = new Map<ID, ReturnType<typeof setTimeout>>();
  return onServerEvent((e) => {
    const me = get().me?.id;
    const { board } = useBoard.getState();
    if (e.t === 'board.state') {
      const fresh = board?.channelId !== e.board.channelId;
      useBoard.setState({ board: e.board, live: {}, pending: [], ...(fresh && e.board.host !== me ? { hidden: false } : {}) });
      // entrando numa sala que já estava com o quadro aberto não é novidade
      const joined = get().voice[get().sessionId ?? '']?.joinedAt ?? 0;
      if (fresh && e.board.host !== me && Date.now() + get().clockOffset - joined > 3000) {
        play('rpsInvite');
        toast(`${roomName(get(), e.board.host, 'Alguém')} abriu o quadro de ideias.`);
      }
      return;
    }
    // saí da sala ou a conexão recomeçou: se o quadro ainda estiver aberto, ele chega de novo
    if (e.t === 'ready' || e.t === 'voice.kicked' || (e.t === 'voice.leave' && e.sessionId === get().sessionId)) {
      return useBoard.setState({ board: null, live: {}, pending: [], hidden: false });
    }
    if (!board || !('channelId' in e) || e.channelId !== board.channelId) return;
    switch (e.t) {
      case 'board.rule': {
        const could = iCanDraw(board);
        const next = { ...board, host: e.host, rule: e.rule, allowed: e.allowed };
        useBoard.setState({ board: next });
        if (could !== iCanDraw(next)) toast(could ? 'Agora só quem foi escolhido desenha no quadro.' : 'Você já pode desenhar no quadro.');
        else if (e.host === me && board.host !== me) toast('O quadro passou para você.');
        return;
      }
      case 'board.live':
        if (!e.stroke.by) return;
        clearTimeout(timers.get(e.stroke.by));
        timers.set(e.stroke.by, setTimeout(() => useBoard.setState((u) => ({ live: noLive(u.live, e.stroke.by) })), GIVE_UP));
        return useBoard.setState((u) => ({ live: { ...u.live, [e.stroke.by!]: e.stroke } }));
      case 'board.add':
        return useBoard.setState((u) => ({
          board: { ...u.board!, strokes: [...u.board!.strokes, e.stroke] },
          pending: u.pending.filter((p) => p.id !== e.stroke.id),
          live: u.live[e.stroke.by ?? '']?.id === e.stroke.id ? noLive(u.live, e.stroke.by) : u.live,
        }));
      case 'board.erase':
        return drop(e.ids);
      case 'board.clear':
        return useBoard.setState({ board: { ...board, strokes: [] }, live: {}, pending: [] });
      case 'board.end':
        useBoard.setState({ board: null, live: {}, pending: [], hidden: false });
        if (board.host !== me) toast('O quadro foi fechado. O desenho fica guardado para a próxima.');
        return;
    }
  });
}
