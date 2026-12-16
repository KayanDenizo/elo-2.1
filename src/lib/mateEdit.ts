// O edit do xeque-mate é um evento da sala: quando sai o mate, os dois
// jogadores e todo mundo que está na call veem e ouvem juntos, olhando o
// tabuleiro ou não.
//
// Um só edit por vez, para o app inteiro: a música toca uma vez, e cada
// tabuleiro daquela partida que está na tela mostra o edit por cima. Se
// nenhum está na tela (a pessoa está no chat, nas configurações, ou na call
// sem ter clicado em "assistir"), o MateEditLayer (Chess.tsx) abre o
// tabuleiro numa janela por cima de tudo.
import { useEffect } from 'react';
import { create } from 'zustand';
import type { ChessGame, ID } from '../../shared/protocol.ts';
import type { State } from './store.ts';
import { apiBase } from './api.ts';
import { editFx, playMateEdit, stopEditTrack } from './sounds.ts';
import { useVoice } from './voice/engine.ts';

/** Quando o gráfico corta para as fotos e quando o edit acaba (ms). */
export const QUOTE_AT = 3900;
export const EDIT_MS = 7800;

export type EditPhase = 'race' | 'quote';

interface EditState {
  /** a partida e o lance do mate (null: nenhum edit agora) */
  key: string | null;
  gameId: ID | null;
  phase: EditPhase;
  /** quantos tabuleiros de cada partida estão na tela */
  boards: Record<ID, number>;
}
export const useMateEdit = create<EditState>(() => ({ key: null, gameId: null, phase: 'race', boards: {} }));

/** Os mates que já tocaram: o mesmo mate não toca duas vezes (o tabuleiro e a sala podem ver juntos). */
const done = new Set<string>();
let timers: ReturnType<typeof setTimeout>[] = [];

export const mateKey = (game: { id: ID; moves: string[] }) => `${game.id}:${game.moves.length}`;

/** A música do edit do servidor da partida (sem servidor, ou sem música: a da Sintonia). */
export function mateMusicOf(s: State, serverId: ID | null | undefined): string | null {
  const music = serverId ? s.servers[serverId]?.mate?.music : null;
  return music ? `${apiBase()}${music.url}` : null;
}

export function startMateEdit(game: { id: ID; moves: string[] }, music: string | null) {
  const key = mateKey(game);
  if (done.has(key)) return;
  done.add(key);
  timers.forEach(clearTimeout);
  useMateEdit.setState({ key, gameId: game.id, phase: 'race' });
  editFx.until = performance.now() + EDIT_MS;
  playMateEdit(music);
  timers = [
    setTimeout(() => useMateEdit.setState({ phase: 'quote' }), QUOTE_AT),
    setTimeout(() => endMateEdit(undefined, true), EDIT_MS),
  ];
}

/**
 * Acaba o edit (clicou para pular, ou deu o tempo). Com `gameId`, só se for o
 * daquela partida. No fim natural a música já acabou sozinha: não mexe nela.
 */
export function endMateEdit(gameId?: ID, natural = false) {
  const s = useMateEdit.getState();
  if (!s.key || (gameId && s.gameId !== gameId)) return;
  timers.forEach(clearTimeout);
  timers = [];
  if (!natural) stopEditTrack();
  editFx.until = 0;
  useMateEdit.setState({ key: null, gameId: null, phase: 'race' });
}

/** A partida recomeçou (revanche): um mate igual ao de antes pode tocar de novo. */
export function forgetMateEdit(gameId: ID) {
  for (const key of done) if (key.startsWith(`${gameId}:`)) done.delete(key);
}

/** Este tabuleiro está na tela: o edit da partida aparece nele, e não na janela por cima. */
export function useBoardOnScreen(gameId: ID, on: boolean) {
  useEffect(() => {
    if (!on) return;
    const add = (n: number) => useMateEdit.setState((s) => ({ boards: { ...s.boards, [gameId]: Math.max(0, (s.boards[gameId] ?? 0) + n) } }));
    add(1);
    return () => add(-1);
  }, [gameId, on]);
}

/**
 * Vigia as partidas da sala (as que o servidor manda: as minhas e as da call
 * onde estou). Partida que eu vi em jogo e acabou em mate: começa o edit.
 * Partida que já chegou acabada (entrei depois) não toca.
 */
export function watchRoomMates(getState: () => State, subscribe: (fn: (s: State) => void) => () => void) {
  const last = new Map<ID, ChessGame['phase']>();
  for (const g of Object.values(getState().chess)) last.set(g.id, g.phase);
  return subscribe((s) => {
    for (const g of Object.values(s.chess)) {
      const before = last.get(g.id);
      if (before === g.phase) continue;
      last.set(g.id, g.phase);
      if (g.phase === 'play') {
        // revanche: o edit do mate de antes para, e o mesmo mate pode tocar de novo
        endMateEdit(g.id);
        forgetMateEdit(g.id);
        continue;
      }
      if (before !== 'play' || g.phase !== 'over' || g.result?.reason !== 'mate') continue;
      const me = s.me?.id ?? '';
      if (!g.players.includes(me) && useVoice.getState().channelId !== g.channelId) continue;
      startMateEdit(g, mateMusicOf(s, g.serverId));
    }
    for (const id of last.keys()) if (!s.chess[id]) last.delete(id);
  });
}
