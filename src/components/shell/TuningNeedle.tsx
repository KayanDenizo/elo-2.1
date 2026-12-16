// A agulha de sintonia da lateral. A coluna de canais tem uma régua na borda
// esquerda, como o mostrador de um rádio na vertical, e a agulha corre por ela
// até a linha em que você está. Trocar de canal é girar o dial.
import { useLayoutEffect, useRef } from 'react';

export function TuningNeedle({ selector }: { selector: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const needle = ref.current;
    const box = needle?.parentElement;
    if (!needle || !box) return;
    let frame = 0;
    let placed = false;
    const place = () => {
      frame = 0;
      const row = box.querySelector<HTMLElement>(selector);
      if (!row) {
        needle.classList.remove('is-on');
        placed = false;
        return;
      }
      const b = box.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      const y = Math.round(r.top - b.top + box.scrollTop + r.height / 2);
      // a primeira vez ela já nasce no lugar; depois, desliza
      needle.classList.toggle('is-still', !placed);
      needle.style.translate = `0 ${y}px`;
      needle.classList.add('is-on');
      placed = true;
    };
    const later = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    place();
    const mo = new MutationObserver(later);
    mo.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    const ro = new ResizeObserver(later);
    ro.observe(box);
    return () => {
      mo.disconnect();
      ro.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [selector]);
  return <span ref={ref} className="needle" aria-hidden="true" />;
}
