// Arrastar uma linha pela alça com o dedo. O arraste do navegador (draggable) é
// coisa de mouse: com o dedo, quem acompanha a linha é este módulo. Perto da
// beirada de cima ou de baixo, a lista rola sozinha.
import type { PointerEvent } from 'react';

interface Handlers {
  /** o dedo está em cima desta linha (do atributo data-sort), na metade de baixo ou na de cima */
  over: (id: string, after: boolean) => void;
  /** terminou; `drop` falso = cancelou no meio */
  end: (drop: boolean) => void;
}

export function fingerDrag(e: PointerEvent<HTMLElement>, scroller: string, { over, end }: Handlers) {
  if (e.pointerType !== 'touch' || !e.isPrimary) return;
  const grip = e.currentTarget;
  const box = grip.closest<HTMLElement>(scroller);
  let y = e.clientY;
  let raf = 0;
  grip.setPointerCapture(e.pointerId);
  navigator.vibrate?.(8);

  const look = () => {
    const x = grip.getBoundingClientRect().left + 60;
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-sort]');
    if (!row) return;
    const r = row.getBoundingClientRect();
    over(row.dataset.sort!, y > r.top + r.height / 2);
  };
  const roll = () => {
    if (box) {
      const r = box.getBoundingClientRect();
      const by = y < r.top + 56 ? y - (r.top + 56) : y > r.bottom - 56 ? y - (r.bottom - 56) : 0;
      if (by) {
        box.scrollTop += Math.max(-14, Math.min(14, by / 3));
        look();
      }
    }
    raf = requestAnimationFrame(roll);
  };
  raf = requestAnimationFrame(roll);

  const stop = (drop: boolean) => {
    cancelAnimationFrame(raf);
    grip.removeEventListener('pointermove', onMove);
    grip.removeEventListener('pointerup', onUp);
    grip.removeEventListener('pointercancel', onCancel);
    end(drop);
  };
  const onMove = (ev: globalThis.PointerEvent) => {
    y = ev.clientY;
    look();
  };
  const onUp = () => stop(true);
  const onCancel = () => stop(false);
  grip.addEventListener('pointermove', onMove);
  grip.addEventListener('pointerup', onUp);
  grip.addEventListener('pointercancel', onCancel);
}
