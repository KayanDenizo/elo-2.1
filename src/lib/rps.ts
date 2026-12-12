// Pedra, papel e tesoura, do lado da interface: quem pode jogar, o que mandar
// para o servidor (que é o juiz) e os sons e avisos de cada momento.
import { useShallow } from 'zustand/react/shallow';
import { create } from 'zustand';
import type { ID, RpsFormat, RpsGame, RpsMove, VoiceState } from '../../shared/protocol.ts';
import { settings } from './settings.ts';
import { send } from './socket.ts';
import { play } from './sounds.ts';
import { get, onServerEvent, openModal, roomName, toast, useStore, voiceIn } from './store.ts';
import { bringToFront } from './window.ts';

type State = ReturnType<typeof get>;

export const RPS_NAME: Record<RpsMove, string> = { rock: 'Pedra', paper: 'Papel', scissors: 'Tesoura' };
export const RPS_FORMAT_LABEL: Record<RpsFormat, string> = { 1: 'rodada única', 3: 'melhor de 3', 5: 'melhor de 5' };
/** "Pedra quebra tesoura": a frase de quem ganhou a rodada. */
export const RPS_VERB: Record<RpsMove, string> = { rock: 'Pedra quebra tesoura', paper: 'Papel embrulha pedra', scissors: 'Tesoura corta papel' };
/** As três balançadas antes de mostrar as mãos (bate com o rps.css e com o som). */
export const SHAKE_MS = 1050;

interface RpsUi {
  /** o que escolhi nesta rodada: o servidor guarda segredo, então quem lembra sou eu */
  pick: { key: string; move: RpsMove } | null;
  format: RpsFormat;
}
export const useRps = create<RpsUi>(() => ({ pick: null, format: 3 }));

export const turnKey = (g: RpsGame) => `${g.id}:${g.turn}`;
export const serverNow = () => Date.now() + get().clockOffset;

// ------------------------------------------------------------- seletores --
const mySeat = (s: State) => {
  const v = s.sessionId ? s.voice[s.sessionId] : undefined;
  return v?.serverId ? v : undefined; // em ligação no privado não tem jogo
};

/** Este servidor tem o jogo (um servidor antigo não devolve a marca). */
export const rpsSupported = (s: State) => Boolean(mySeat(s)?.rps);

/** As outras pessoas da minha sala de voz. */
export function rpsSeats(s: State): VoiceState[] {
  const mine = mySeat(s);
  return mine ? voiceIn(s, mine.channelId).filter((v) => v.userId !== mine.userId) : [];
}

/** A partida em que estou. `busy`: só se ainda não acabou (o resultado na tela não prende ninguém). */
export function myRpsGame(s: State, busy = false): RpsGame | null {
  const mine = mySeat(s);
  if (!mine) return null;
  const g = Object.values(s.rps).find((x) => x.channelId === mine.channelId && x.players.includes(mine.userId));
  return g && !(busy && g.phase === 'over') ? g : null;
}

export const rpsFoe = (g: RpsGame, me: ID) => g.players[g.players[0] === me ? 1 : 0];

/** Estou com a partida na tela (o convite ainda não conta)? */
export const useRpsActive = () => useStore((s) => ['pick', 'reveal', 'over'].includes(myRpsGame(s)?.phase ?? ''));

/** Partidas dos outros na sala, para assistir. */
export const useRpsOthers = (channelId: ID) =>
  useStore(useShallow((s) => Object.values(s.rps).filter((g) => g.channelId === channelId && g.phase !== 'invite' && !g.players.includes(s.me?.id ?? ''))));

// ----------------------------------------------------------------- ações --
function tell(op: Parameters<typeof send>[0]) {
  const ok = send(op);
  if (!ok) toast('Sem conexão agora. Espere um instante.', 'error');
  return ok;
}

export function challenge(userId: ID, bestOf = useRps.getState().format) {
  tell({ op: 'rps.challenge', to: userId, bestOf });
}

export const answerRps = (g: RpsGame, accept: boolean) => tell({ op: 'rps.answer', id: g.id, accept });

export function pickRps(g: RpsGame, move: RpsMove) {
  const key = turnKey(g);
  if (g.phase !== 'pick' || useRps.getState().pick?.key === key) return;
  if (!tell({ op: 'rps.pick', id: g.id, move })) return;
  useRps.setState({ pick: { key, move } });
  play('rpsPick');
}

let askedAgain: ID | null = null;
export function againRps(g: RpsGame) {
  askedAgain = g.id;
  tell({ op: 'rps.again', id: g.id });
}

/** Fecha o resultado ou retira o convite na hora; no meio da partida, pergunta antes. */
export function quitRps(g: RpsGame) {
  const quit = () => tell({ op: 'rps.quit', id: g.id });
  if (g.phase === 'invite' || g.phase === 'over') return quit();
  openModal({
    kind: 'confirm',
    title: 'Desistir da partida?',
    body: 'A partida acaba para os dois.',
    confirm: 'Desistir',
    danger: true,
    onConfirm: quit,
  });
}

// -------------------------------------------------------- sons e avisos ----
export function startRps() {
  let last = '';
  return onServerEvent((e) => {
    const s = get();
    const me = s.me?.id;
    if (!me) return;

    if (e.t === 'rps.state') {
      const g = e.game;
      const seat = g.players.indexOf(me);
      const key = `${turnKey(g)}:${g.phase}`;
      if (seat < 0 || key === last) return;
      last = key;
      // Começou (ou recomeçou): o pedido de revanche já foi atendido.
      if (g.phase === 'pick') askedAgain = null;
      if (g.phase === 'invite' && seat === 1) return invited(g);
      if (g.phase === 'reveal') {
        play('rpsShake');
        setTimeout(() => play(g.winner === null ? 'rpsDraw' : g.winner === seat ? 'rpsWin' : 'rpsLose'), SHAKE_MS);
      }
      if (g.phase === 'over') play(g.winner === seat ? 'rpsChampion' : 'rpsDefeat');
      return;
    }

    if (e.t === 'rps.end') {
      const again = askedAgain === e.id;
      if (again) askedAgain = null;
      // Só na janela que está na sala, e só para quem não foi quem encerrou.
      if (!e.players.includes(me) || e.by === me || mySeat(s)?.channelId !== e.channelId) return;
      const challenger = e.players[0] === me;
      const name = roomName(s, e.players[challenger ? 1 : 0], 'A pessoa');
      if (e.reason === 'declined') toast(`${name} não quis jogar agora.`);
      else if (e.reason === 'expired' && challenger) toast(`${name} não respondeu ao desafio.`);
      else if (e.reason === 'cancelled') toast(`${name} retirou o desafio.`);
      else if (e.reason === 'left') toast(`${name} saiu. A partida acabou.`);
      else if (e.reason === 'idle') toast('Ninguém jogou a tempo. A partida acabou.');
      else if (e.reason === 'closed' && again) toast(`${name} não quis revanche.`);
    }
  });
}

/** Chegou um desafio: toca, pisca a barra de tarefas e notifica, como uma mensagem. */
function invited(g: RpsGame) {
  const s = get();
  if (s.presence[s.me!.id] === 'dnd') return; // o cartão aparece, mas em silêncio
  play('rpsInvite');
  if (document.hasFocus() && !document.hidden) return;
  const cfg = settings();
  if (cfg.flashTaskbar) window.eloDesktop?.flashFrame();
  if (!cfg.desktopNotifications || !('Notification' in window) || Notification.permission !== 'granted') return;
  const from = s.users[g.players[0]];
  const n = new Notification(`${roomName(s, g.players[0], 'Alguém')} te desafiou`, {
    body: `Pedra, papel e tesoura, ${RPS_FORMAT_LABEL[g.bestOf]}`,
    silent: true,
    tag: 'rps',
    icon: from?.avatar || undefined,
  });
  n.onclick = () => bringToFront();
}
