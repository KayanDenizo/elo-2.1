// Imagem do perfil com o recorte aplicado na hora de mostrar. O arquivo é o
// original (um GIF continua animado); a <img> fica maior que a caixa e é
// deslocada até o pedaço escolhido aparecer certinho.
//
//   caixa ┌──────────┐            img = caixa ÷ recorte
//         │  pedaço  │  ← left = −x ÷ w, top = −y ÷ h
//         └──────────┘
//
// Com "menos movimento" ligado, um GIF vira o primeiro quadro (num canvas).
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { ProfileMedia } from '../../../shared/protocol.ts';
import { apiBase } from '../../lib/api.ts';
import { useSettings } from '../../lib/settings.ts';

type Media = Pick<ProfileMedia, 'url' | 'crop' | 'animated'>;

const prefersLess = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function useStillMedia() {
  const reduce = useSettings((s) => s.reduceMotion);
  return reduce || prefersLess();
}

export function CroppedImg({ media, className = '' }: { media: Media; className?: string }) {
  const still = useStillMedia() && media.animated;
  const { x, y, w, h } = media.crop;
  const style: CSSProperties = {
    width: `${100 / w}%`,
    height: `${100 / h}%`,
    left: `${(-x / w) * 100}%`,
    top: `${(-y / h) * 100}%`,
  };
  const src = media.url.startsWith('blob:') ? media.url : `${apiBase()}${media.url}`;
  if (still) return <StillFrame src={src} style={style} className={className} />;
  return <img className={`cropped ${className}`} src={src} style={style} alt="" draggable={false} decoding="async" />;
}

function StillFrame({ src, style, className }: { src: string; style: CSSProperties; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    const img = new Image();
    img.onload = () => {
      const c = ref.current;
      if (!live || !c) return;
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d')!.drawImage(img, 0, 0);
      setReady(true);
    };
    img.src = src;
    return () => {
      live = false;
    };
  }, [src]);
  return <canvas ref={ref} className={`cropped ${className}`} style={{ ...style, opacity: ready ? 1 : 0 }} />;
}
