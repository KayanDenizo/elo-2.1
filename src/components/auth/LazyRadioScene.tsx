import { lazy, Suspense } from 'react';

// three.js pesa ~600 KB: só carrega quando a cena aparece de fato.
const Scene = lazy(() => import('./RadioScene.tsx').then((m) => ({ default: m.RadioScene })));

export function RadioScene(props: { className?: string; animate?: boolean; zoom?: number; station?: number | null; interactive?: boolean }) {
  return (
    <Suspense fallback={<div className={`radio-scene ${props.className ?? ''}`} aria-hidden="true" />}>
      <Scene {...props} />
    </Suspense>
  );
}
