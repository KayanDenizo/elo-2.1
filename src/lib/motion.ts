// Movimento: o mínimo para que nada apareça ou suma "do nada".
import { createContext, useContext, useEffect, useReducer, useRef, useState } from 'react';
import { settings } from './settings.ts';

export function reducedMotion() {
  return settings().reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Duração da saída — tem que bater com --d-exit (tokens.css). */
export const EXIT_MS = 160;

/**
 * Mantém o último valor montado por mais `ms` depois que ele vira null, para
 * a animação de saída tocar. Trocar de A para B é imediato (sem saída).
 *
 *   const { item, leaving } = usePresence(store.modal);
 *   item && <Modal className={leaving ? 'is-leaving' : ''} />
 */
export function usePresence<T>(value: T | null | undefined, ms = EXIT_MS): { item: T | null; leaving: boolean } {
  const [last, setLast] = useState<T | null>(value ?? null);
  // Atualiza durante a renderização (padrão "derivar estado"): o valor novo
  // aparece já no mesmo quadro, sem um quadro velho no meio.
  if (value != null && value !== last) setLast(value);

  useEffect(() => {
    if (value != null) return;
    const t = setTimeout(() => setLast(null), reducedMotion() ? 0 : ms);
    return () => clearTimeout(t);
  }, [value, ms]);

  const item = value ?? last;
  return { item, leaving: value == null && item != null };
}

/**
 * Lista que segura por `ms` os itens que saíram — no MESMO lugar onde
 * estavam, marcados como `leaving` — para a animação de saída tocar (ex.:
 * alguém sendo sugado de volta pelo portal ao sair da sala). Com "reduzir
 * movimento", quem sai some na hora.
 */
export function useExiting<T>(items: T[], keyOf: (t: T) => string, ms: number): { item: T; leaving: boolean }[] {
  const shown = useRef<{ item: T; key: string; leftAt: number | null }[]>([]);
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const now = Date.now();
  const present = new Set(items.map(keyOf));
  const rows = items.map((item) => ({ item, key: keyOf(item), leftAt: null as number | null }));
  if (!reducedMotion()) {
    shown.current.forEach((r, i) => {
      if (present.has(r.key)) return;
      const leftAt = r.leftAt ?? now;
      if (now - leftAt < ms) rows.splice(Math.min(i, rows.length), 0, { item: r.item, key: r.key, leftAt });
    });
  }
  shown.current = rows;

  // Acorda quando o próximo que está saindo terminar, para tirá-lo da lista.
  const nextExit = rows.reduce((min, r) => (r.leftAt === null ? min : Math.min(min, r.leftAt + ms)), Infinity);
  useEffect(() => {
    if (nextExit === Infinity) return;
    const t = setTimeout(bump, Math.max(0, nextExit - Date.now()) + 16);
    return () => clearTimeout(t);
  }, [nextExit]);

  return rows.map((r) => ({ item: r.item, leaving: r.leftAt !== null }));
}

/** Componentes que estão saindo leem isto para pôr a classe de saída. */
export const LeavingContext = createContext(false);
export const useLeaving = () => useContext(LeavingContext);
