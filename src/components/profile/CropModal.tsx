// Recortar a foto (círculo) ou o banner (3:1) antes de pôr no perfil.
// Arrasta para mover, roda do mouse / controle / + e − para aproximar,
// setas para ajustar fino. GIF continua animado aqui dentro.
//
// No banner, um círculo tracejado mostra onde a foto fica por cima dele no
// cartão — assim ninguém escolhe um pedaço que a própria foto vai tapar.
import { MagnifyingGlassMinus, MagnifyingGlassPlus } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { BANNER_RATIO, type Crop } from '../../../shared/protocol.ts';
import { isTouch } from '../../lib/device.ts';
import { toast, type Modal as ModalState } from '../../lib/store.ts';
import { Button, IconButton, Modal, Slider } from '../ui/index.tsx';

type CropState = Extract<ModalState, { kind: 'crop' }>;

const PAD = 28;
const MAX_ZOOM = 5;
const FRAME = {
  avatar: { w: 280, h: 280 },
  banner: { w: 540, h: 540 / BANNER_RATIO },
};
// onde a foto fica sobre o banner no cartão (em frações do banner): ver .pcard-top
const AVATAR_ON_BANNER = { left: 18 / 330, size: 100 / 330, top: 1 - 46 / 110 };

interface View {
  z: number;
  ox: number;
  oy: number;
}

export function CropModal({ modal, onClose }: { modal: CropState; onClose: () => void }) {
  const { image, shape } = modal;
  // em tela estreita o quadro encolhe na mesma proporção (decidido ao abrir)
  const [fit] = useState(() => Math.min(1, (innerWidth - 36 - PAD * 2) / FRAME[shape].w));
  const fw = Math.round(FRAME[shape].w * fit);
  const fh = Math.round(FRAME[shape].h * fit);
  const cover = Math.max(fw / image.width, fh / image.height);

  const clamp = (v: View): View => {
    const z = Math.min(MAX_ZOOM, Math.max(1, v.z));
    const s = cover * z;
    const dw = image.width * s;
    const dh = image.height * s;
    return { z, ox: Math.min(0, Math.max(fw - dw, v.ox)), oy: Math.min(0, Math.max(fh - dh, v.oy)) };
  };

  const [view, setView] = useState<View>(() => {
    const c = modal.initial;
    if (c) {
      const z = fw / (c.w * image.width) / cover;
      const s = cover * z;
      return clamp({ z, ox: -c.x * image.width * s, oy: -c.y * image.height * s });
    }
    const dw = image.width * cover;
    const dh = image.height * cover;
    return { z: 1, ox: (fw - dw) / 2, oy: (fh - dh) / 2 };
  });
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());

  const s = cover * view.z;
  const dw = image.width * s;
  const dh = image.height * s;

  /** Aproxima mantendo parado o ponto (cx, cy) do quadro. */
  const zoomAt = (z: number, cx = fw / 2, cy = fh / 2) =>
    setView((v) => {
      const s0 = cover * v.z;
      const nz = Math.min(MAX_ZOOM, Math.max(1, z));
      const s1 = cover * nz;
      const u = (cx - v.ox) / s0;
      const w = (cy - v.oy) / s0;
      return clamp({ z: nz, ox: cx - u * s1, oy: cy - w * s1 });
    });

  // roda do mouse: precisa ser listener "não passivo" para não rolar a página
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setView((v) => {
        const nz = Math.min(MAX_ZOOM, Math.max(1, v.z * Math.exp(-e.deltaY * 0.0016)));
        const cx = e.clientX - r.left - PAD;
        const cy = e.clientY - r.top - PAD;
        const s0 = cover * v.z;
        const s1 = cover * nz;
        return clamp({ z: nz, ox: cx - ((cx - v.ox) / s0) * s1, oy: cy - ((cy - v.oy) / s0) * s1 });
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cover]);

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType !== 'touch') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    drag.current = { x: e.clientX, y: e.clientY, ox: view.ox, oy: view.oy };
    setDragging(true);
  };
  const onMove = (e: PointerEvent) => {
    const all = fingers.current;
    const was = all.get(e.pointerId);
    if (!was) return;
    const now = { x: e.clientX, y: e.clientY };
    all.set(e.pointerId, now);
    const other = [...all].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      // dois dedos: a pinça aproxima, o meio dos dois arrasta
      const r = e.currentTarget.getBoundingClientRect();
      const ratio = Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y));
      const cx = (now.x + other.x) / 2 - r.left - PAD;
      const cy = (now.y + other.y) / 2 - r.top - PAD;
      setView((v) => {
        const nz = Math.min(MAX_ZOOM, Math.max(1, v.z * ratio));
        const k = nz / v.z;
        return clamp({ z: nz, ox: cx - (cx - v.ox) * k + (now.x - was.x) / 2, oy: cy - (cy - v.oy) * k + (now.y - was.y) / 2 });
      });
      return;
    }
    const d = drag.current;
    if (d) setView((v) => clamp({ ...v, ox: d.ox + now.x - d.x, oy: d.oy + now.y - d.y }));
  };
  const onUp = (e: PointerEvent) => {
    fingers.current.delete(e.pointerId);
    // sobrou um dedo da pinça: ele continua arrastando de onde está
    const left = [...fingers.current.values()][0];
    drag.current = left ? { ...left, ox: view.ox, oy: view.oy } : null;
    setDragging(Boolean(left));
  };
  const onKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 40 : 8;
    const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      const [dx, dy] = moves[e.key];
      setView((v) => clamp({ ...v, ox: v.ox + dx, oy: v.oy + dy }));
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      zoomAt(view.z * 1.15);
    } else if (e.key === '-') {
      e.preventDefault();
      zoomAt(view.z / 1.15);
    }
  };

  const crop = (): Crop => {
    const c = (n: number) => Math.min(1, Math.max(0, n));
    return { x: c(-view.ox / dw), y: c(-view.oy / dh), w: c(fw / dw), h: c(fh / dh) };
  };

  const done = async () => {
    setBusy(true);
    try {
      await modal.onDone(crop());
      onClose();
    } catch (err: any) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };

  const fmtZoom = (z: number) => `${z.toFixed(1).replace('.', ',')}×`;

  return (
    <Modal
      title={shape === 'avatar' ? 'Recortar foto' : 'Recortar banner'}
      onClose={onClose}
      width={fw + PAD * 2 + 48}
      className="crop-modal"
      footer={
        <>
          <Button variant="quiet" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={done} loading={busy}>
            Usar este pedaço
          </Button>
        </>
      }
    >
      <div
        ref={stage}
        className={`crop-stage is-${shape}${dragging ? ' is-dragging' : ''}`}
        style={{ width: fw + PAD * 2, height: fh + PAD * 2 }}
        tabIndex={0}
        role="application"
        aria-label="Área do recorte. Arraste ou use as setas para mover; + e − para aproximar."
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
        onDoubleClick={() => setView(clamp({ z: 1, ox: (fw - image.width * cover) / 2, oy: (fh - image.height * cover) / 2 }))}
      >
        <img
          className="crop-img"
          src={image.url}
          alt=""
          draggable={false}
          style={{ width: dw, height: dh, transform: `translate(${PAD + view.ox}px, ${PAD + view.oy}px)` }}
        />
        <div className="crop-frame" style={{ left: PAD, top: PAD, width: fw, height: fh }}>
          {shape === 'banner' && (
            <i
              className="crop-ghost"
              style={{
                left: AVATAR_ON_BANNER.left * fw,
                top: AVATAR_ON_BANNER.top * fh,
                width: AVATAR_ON_BANNER.size * fw,
                height: AVATAR_ON_BANNER.size * fw,
              }}
            />
          )}
        </div>
        {image.animated && <span className="crop-tag mono">GIF · animado</span>}
      </div>

      <div className="crop-zoom">
        <IconButton label="Afastar" onClick={() => zoomAt(view.z / 1.25)} disabled={view.z <= 1}>
          <MagnifyingGlassMinus size={17} weight="bold" />
        </IconButton>
        <Slider label="Zoom" value={view.z} min={1} max={MAX_ZOOM} step={0.01} onChange={(z) => zoomAt(z)} format={fmtZoom} />
        <IconButton label="Aproximar" onClick={() => zoomAt(view.z * 1.25)} disabled={view.z >= MAX_ZOOM}>
          <MagnifyingGlassPlus size={17} weight="bold" />
        </IconButton>
      </div>
      <p className="crop-hint">
        {shape === 'banner'
          ? 'Arraste para escolher o pedaço. O círculo tracejado é onde sua foto fica por cima.'
          : isTouch()
            ? 'Arraste para centralizar e aproxime com dois dedos.'
            : 'Arraste para centralizar. Duplo clique volta ao começo.'}
        {image.animated && ' O GIF roda quando abrem seu perfil.'}
      </p>
    </Modal>
  );
}
