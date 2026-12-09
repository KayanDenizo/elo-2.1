// Acessibilidade aplicada na página: zoom da janela (app desktop), letras
// pequenas maiores e links sublinhados. Roda antes da primeira pintura e
// acompanha as Configurações.

import { useSettings } from './settings.ts';

export function startA11y() {
  const root = document.documentElement;
  let lastZoom = 0;
  const run = () => {
    const s = useSettings.getState();
    root.classList.toggle('a11y-big-text', s.bigSmallText);
    root.classList.toggle('a11y-underline-links', s.underlineLinks);
    const zoom = Math.min(1.5, Math.max(0.8, s.uiScale || 1));
    if (zoom !== lastZoom) {
      lastZoom = zoom;
      window.eloDesktop?.setZoom?.(zoom);
    }
  };
  run();
  useSettings.subscribe(run);
}
