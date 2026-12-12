// Quem pode me ver e me chamar, e a pausa total. Quem decide é o servidor:
// aqui só se escolhe, e se cala o que tocaria nesta janela durante a pausa.
import type { Privacy } from '../../shared/protocol.ts';
import { api } from './api.ts';
import { fmtTime, sameDay } from './format.ts';
import { get, setState, toast, useStore } from './store.ts';

type S = ReturnType<typeof useStore.getState>;

const HOUR = 3_600_000;

/** Hora do servidor (a pausa é marcada no relógio dele). */
const now = (s: S) => Date.now() + s.clockOffset;

/** Até quando vai a minha pausa, no relógio deste PC (null = não estou em pausa). */
export const pausedUntil = (s: S): number | null => {
  const until = s.privacy.pausedUntil;
  return until && until > now(s) ? until - s.clockOffset : null;
};
export const isPaused = (s: S = get()) => pausedUntil(s) !== null;

async function change(patch: Partial<Privacy>, body: object) {
  const before = get().privacy;
  setState({ privacy: { ...before, ...patch } }); // na hora; se o servidor recusar, volta
  try {
    setState({ privacy: await api<Privacy>('PATCH', '/me/privacy', body) });
  } catch (err: any) {
    setState({ privacy: before });
    toast(err.message, 'error');
  }
}

export const setReach = (patch: Partial<Omit<Privacy, 'pausedUntil'>>) => change(patch, patch);
export const pause = (ms: number) => change({ pausedUntil: now(get()) + ms }, { pause: ms });
export const resume = () => change({ pausedUntil: null }, { pause: null });

export interface PauseOption {
  id: string;
  /** na tecla: "1 h" */
  label: string;
  ms: number;
}

/** As teclas da pausa. A última vai até as 8h (a próxima que esteja a mais de uma hora daqui). */
export function pauseOptions(at = new Date()): PauseOption[] {
  const morning = new Date(at);
  morning.setHours(8, 0, 0, 0);
  while (morning.getTime() - at.getTime() < HOUR) morning.setDate(morning.getDate() + 1);
  return [
    { id: '1h', label: '1 h', ms: HOUR },
    { id: '3h', label: '3 h', ms: 3 * HOUR },
    { id: '8h', label: '8 h', ms: 8 * HOUR },
    { id: 'manha', label: 'até 8:00', ms: morning.getTime() - at.getTime() },
  ];
}

/** "23:40", ou "8:00 de amanhã" quando passa da meia-noite. */
export function fmtUntil(ts: number, at = Date.now()) {
  return sameDay(ts, at) ? fmtTime(ts) : `${fmtTime(ts)} de amanhã`;
}
