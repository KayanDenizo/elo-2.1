import type { PresenceStatus } from '../../shared/protocol.ts';

const SMALL_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'o', 'a', 'os', 'as', 'the', 'of']);

export function initials(name: string, max = 2): string {
  const all = name.trim().split(/\s+/).filter(Boolean);
  const words = all.length > 1 ? all.filter((w) => !SMALL_WORDS.has(w.toLowerCase())) : all;
  if (!words.length) return '?';
  if (words.length === 1) return [...words[0]][0].toUpperCase();
  return words
    .slice(0, max)
    .map((w) => [...w][0])
    .join('')
    .toUpperCase();
}

const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' });
const dayYear = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
const full = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full', timeStyle: 'short' });

export const fmtTime = (ts: number) => time.format(ts);
/** "29 de novembro de 2026" */
export const fmtDate = (ts: number) => dayYear.format(ts);
export const fmtFull = (ts: number) => full.format(ts);

function startOfDay(ts: number) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function sameDay(a: number, b: number) {
  return startOfDay(a) === startOfDay(b);
}

export function fmtDay(ts: number) {
  const today = startOfDay(Date.now());
  const d = startOfDay(ts);
  if (d === today) return 'Hoje';
  if (d === today - 86_400_000) return 'Ontem';
  return new Date(ts).getFullYear() === new Date().getFullYear() ? day.format(ts) : dayYear.format(ts);
}

/** "14:02" (hoje) / "Ontem às 09:10" / "12/03/2026 14:02" — para a linha do autor. */
export function fmtStamp(ts: number) {
  const label = fmtDay(ts);
  if (label === 'Hoje') return fmtTime(ts);
  if (label === 'Ontem') return `Ontem às ${fmtTime(ts)}`;
  return `${new Date(ts).toLocaleDateString('pt-BR')} ${fmtTime(ts)}`;
}

export function greeting(name: string) {
  const h = new Date().getHours();
  const part = h < 5 ? 'Boa madrugada' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  return `${part}, ${name.split(' ')[0]}.`;
}

export const PRESENCE_LABEL: Record<PresenceStatus, string> = {
  online: 'Disponível',
  idle: 'Ausente',
  dnd: 'Não perturbe',
  offline: 'Fora do ar',
};

export function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}
