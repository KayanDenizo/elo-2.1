import { lazy, Suspense } from 'react';

// three.js pesa ~600 KB: só carrega quando a cena aparece de fato.
const Scene = lazy(() => import('./LinkScene.tsx').then((m) => ({ default: m.LinkScene })));

export function LinkScene(props: { className?: string; animate?: boolean }) {
  return (
    <Suspense fallback={<div className={`link-scene ${props.className ?? ''}`} aria-hidden="true" />}>
      <Scene {...props} />
    </Suspense>
  );
}
