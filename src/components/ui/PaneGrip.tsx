// A alça entre duas colunas: arraste para mudar a largura, dois cliques (ou
// Enter) para voltar ao normal, setas do teclado para ajustar fino.
//
// Durante o arrasto só a variável de CSS muda, sem passar pelo React: a
// conversa e o palco acompanham o mouse sem engasgar. A largura só é guardada
// quando a pessoa solta.
import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { PANES, useSettings, type Pane } from '../../lib/settings.ts';

/** perto da largura original, a alça "encaixa" nela */
const SNAP = 6;

export function PaneGrip({ pane, label }: { pane: Pane; label: string }) {
  const { min, max, base, edge, cssVar } = PANES[pane];
  const width = useSettings((s) => s.panes[pane] ?? base);
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; from: number; host: HTMLElement; before: string } | null>(null);

  /** a coluna de verdade: a janela pequena pode deixar ela menor do que o guardado */
  const column = () => ref.current!.closest('.shell')!.querySelector<HTMLElement>(`[data-pane="${pane}"]`)!;
  const host = () => ref.current!.closest<HTMLElement>('.shell')!;
  const fit = (w: number) => {
    const v = Math.round(Math.min(max, Math.max(min, w)));
    return Math.abs(v - base) <= SNAP ? base : v;
  };
  const save = (w: number | undefined) => {
    const { panes, set } = useSettings.getState();
    set({ panes: { ...panes, [pane]: w } });
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const h = host();
    drag.current = { x: e.clientX, from: column().getBoundingClientRect().width, host: h, before: h.style.getPropertyValue(cssVar) };
    document.documentElement.classList.add('is-resizing');
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) * (edge === 'right' ? 1 : -1);
    d.host.style.setProperty(cssVar, `${fit(d.from + dx)}px`);
  };
  const finish = (keep: boolean) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    document.documentElement.classList.remove('is-resizing');
    const now = Math.round(column().getBoundingClientRect().width);
    if (!keep || Math.abs(now - d.from) < 1) d.host.style.setProperty(cssVar, d.before);
    else save(now === base ? undefined : now);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 48 : 12;
    const grow = edge === 'right' ? 'ArrowRight' : 'ArrowLeft';
    const shrink = edge === 'right' ? 'ArrowLeft' : 'ArrowRight';
    const now = column().getBoundingClientRect().width;
    if (e.key === grow) save(Math.round(Math.min(max, now + step)));
    else if (e.key === shrink) save(Math.round(Math.max(min, now - step)));
    else if (e.key === 'Enter') save(undefined);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      ref={ref}
      className={`pane-grip is-${pane} on-${edge}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => finish(true)}
      onPointerCancel={() => finish(false)}
      onLostPointerCapture={() => finish(true)}
      onDoubleClick={() => save(undefined)}
      onKeyDown={onKeyDown}
    >
      <i aria-hidden="true" />
    </div>
  );
}

/** as larguras guardadas, para a moldura do app */
export function usePaneStyle(): CSSProperties {
  const panes = useSettings((s) => s.panes);
  const style: Record<string, string> = {};
  for (const [pane, { base, cssVar }] of Object.entries(PANES)) style[cssVar] = `${panes[pane as Pane] ?? base}px`;
  return style as CSSProperties;
}
