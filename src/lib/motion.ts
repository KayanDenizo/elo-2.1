// Movimento: o mínimo para que nada apareça ou suma "do nada".
import { createContext, useContext, useEffect, useState } from 'react';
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

/** Componentes que estão saindo leem isto para pôr a classe de saída. */
export const LeavingContext = createContext(false);
export const useLeaving = () => useContext(LeavingContext);
