// ============================================================================
// Imagens no chat: o que aparece na mensagem, a bandeja de anexos do
// compositor (com progresso de envio), arrastar-e-soltar / colar, e a
// visualização em tela cheia.
//
// A imagem sobe ASSIM que é anexada (comprimida antes, em lib/image.ts);
// a mensagem só leva os ids. Enviar fica travado até tudo terminar de subir.
// ============================================================================

import { ArrowSquareOut, ImageSquare, WarningCircle, X } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { create } from 'zustand';
import { LIMITS, type Attachment, type ID } from '../../../shared/protocol.ts';
import { uploadImage } from '../../lib/actions.ts';
import { apiBase } from '../../lib/api.ts';
import { useBack } from '../../lib/back.ts';
import { openLightbox, toast, useStore } from '../../lib/store.ts';

export const mediaUrl = (a: Pick<Attachment, 'url'>) => `${apiBase()}${a.url}`;

// ------------------------------------------------- imagens na mensagem ---
export function MessageImages({ attachments }: { attachments: Attachment[] }) {
  if (!attachments.length) return null;
  const single = attachments.length === 1;
  return (
    <div className={`msg-images${single ? ' is-single' : ''}`}>
      {attachments.map((a) => (
        <MessageImage key={a.id} a={a} single={single} />
      ))}
    </div>
  );
}

function MessageImage({ a, single }: { a: Attachment; single: boolean }) {
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  // Uma imagem só: tamanho proporcional (até 420×320). Várias: grade de miniaturas.
  const scale = Math.min(1, 420 / a.width, 320 / a.height);
  const style = single
    ? ({ width: Math.max(80, Math.round(a.width * scale)), aspectRatio: `${a.width} / ${a.height}` } as CSSProperties)
    : undefined;
  return (
    <button
      className={`msg-image is-${state}`}
      style={style}
      onClick={() => state === 'ok' && openLightbox({ src: mediaUrl(a), name: a.name, width: a.width, height: a.height })}
      aria-label={a.name ? `Abrir imagem ${a.name}` : 'Abrir imagem'}
    >
      {state === 'error' ? (
        <span className="msg-image-fail">
          <WarningCircle size={18} weight="bold" /> imagem indisponível
        </span>
      ) : (
        <img src={mediaUrl(a)} alt={a.name} decoding="async" draggable={false} onLoad={() => setState('ok')} onError={() => setState('error')} />
      )}
    </button>
  );
}

// ------------------------------------------------------ tela cheia ------
export function Lightbox() {
  const box = useStore((s) => s.lightbox);
  useBack(Boolean(box), () => openLightbox(null));
  useEffect(() => {
    if (!box) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        openLightbox(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [box]);
  if (!box) return null;
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={box.name || 'Imagem'} onMouseDown={() => openLightbox(null)}>
      <img src={box.src} alt={box.name} onMouseDown={(e) => e.stopPropagation()} draggable={false} />
      <footer className="lightbox-bar" onMouseDown={(e) => e.stopPropagation()}>
        <span className="lightbox-name">{box.name || 'imagem'}</span>
        <span className="mono lightbox-size">
          {box.width}×{box.height}
        </span>
        <a className="lightbox-btn" href={box.src} target="_blank" rel="noreferrer noopener">
          <ArrowSquareOut size={16} weight="bold" /> Abrir original
        </a>
        <button className="lightbox-btn" onClick={() => openLightbox(null)} aria-label="Fechar">
          <X size={16} weight="bold" /> Fechar
        </button>
      </footer>
    </div>
  );
}

// ------------------------------------------------ anexos pendentes -------
export interface PendingImage {
  key: string;
  preview: string;
  name: string;
  progress: number;
  status: 'uploading' | 'ready' | 'error';
  attachment?: Attachment;
}

const usePending = create<{ byChannel: Record<ID, PendingImage[]> }>(() => ({ byChannel: {} }));
let seq = 0;

function patchPending(channelId: ID, key: string, patch: Partial<PendingImage>) {
  usePending.setState((s) => ({
    byChannel: { ...s.byChannel, [channelId]: (s.byChannel[channelId] ?? []).map((p) => (p.key === key ? { ...p, ...patch } : p)) },
  }));
}

export function addImages(channelId: ID, files: (Blob & { name?: string })[]) {
  const images = files.filter((f) => f.type.startsWith('image/'));
  if (!images.length) return;
  const current = usePending.getState().byChannel[channelId] ?? [];
  const room = LIMITS.attachmentsPerMessage - current.length;
  if (room <= 0) return toast(`No máximo ${LIMITS.attachmentsPerMessage} imagens por mensagem.`, 'error');
  if (images.length > room) toast(`Só cabem mais ${room} imagens nesta mensagem.`, 'info');
  for (const file of images.slice(0, room)) {
    const key = `img${++seq}`;
    const item: PendingImage = { key, preview: URL.createObjectURL(file), name: file.name || 'imagem', progress: 0, status: 'uploading' };
    usePending.setState((s) => ({ byChannel: { ...s.byChannel, [channelId]: [...(s.byChannel[channelId] ?? []), item] } }));
    uploadImage(file, (progress) => patchPending(channelId, key, { progress }))
      .then((attachment) => patchPending(channelId, key, { status: 'ready', progress: 1, attachment }))
      .catch((err) => {
        patchPending(channelId, key, { status: 'error' });
        toast(err.message || 'Não deu para enviar a imagem.', 'error');
      });
  }
}

export function removeImage(channelId: ID, key: string) {
  usePending.setState((s) => {
    const list = s.byChannel[channelId] ?? [];
    const gone = list.find((p) => p.key === key);
    if (gone) URL.revokeObjectURL(gone.preview);
    return { byChannel: { ...s.byChannel, [channelId]: list.filter((p) => p.key !== key) } };
  });
}

export function takeReadyImages(channelId: ID): Attachment[] {
  const list = usePending.getState().byChannel[channelId] ?? [];
  for (const p of list) URL.revokeObjectURL(p.preview);
  usePending.setState((s) => ({ byChannel: { ...s.byChannel, [channelId]: [] } }));
  return list.filter((p) => p.status === 'ready' && p.attachment).map((p) => p.attachment!);
}

export function usePendingImages(channelId: ID) {
  return usePending((s) => s.byChannel[channelId] ?? EMPTY);
}
const EMPTY: PendingImage[] = [];

/** Bandeja acima do campo de texto: miniaturas com progresso e botão de tirar. */
export function PendingTray({ channelId }: { channelId: ID }) {
  const list = usePendingImages(channelId);
  if (!list.length) return null;
  return (
    <div className="pending-tray">
      {list.map((p) => (
        <div key={p.key} className={`pending-img is-${p.status}`} style={{ '--p': p.progress } as CSSProperties}>
          <img src={p.preview} alt={p.name} draggable={false} />
          {p.status === 'uploading' && <span className="pending-progress" aria-label={`enviando ${Math.round(p.progress * 100)}%`} />}
          {p.status === 'error' && (
            <span className="pending-error" title="Não subiu">
              <WarningCircle size={18} weight="fill" />
            </span>
          )}
          <button className="pending-remove" onClick={() => removeImage(channelId, p.key)} aria-label={`Tirar ${p.name}`}>
            <X size={12} weight="bold" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function AttachButton({ onPick }: { onPick: () => void }) {
  return (
    <button className="icon-btn composer-attach" onClick={onPick} aria-label="Anexar imagem" data-tip="Anexar imagem (ou cole com Ctrl+V)" type="button">
      <ImageSquare size={20} weight="bold" />
    </button>
  );
}

// ------------------------------------------------ arrastar e soltar -----
/** Espalha no container do chat; `over` liga a camada "solte aqui". */
export function useImageDrop(channelId: ID) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const hasFiles = (e: DragEvent) => [...e.dataTransfer.types].includes('Files');
  return {
    over,
    props: {
      onDragEnter: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current++;
        setOver(true);
      },
      onDragOver: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      },
      onDragLeave: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current = 0;
        setOver(false);
        addImages(channelId, [...e.dataTransfer.files]);
      },
    },
  };
}

export function DropOverlay({ on, where }: { on: boolean; where: string }) {
  if (!on) return null;
  return (
    <div className="drop-overlay" aria-hidden="true">
      <div className="drop-card">
        <ImageSquare size={34} weight="duotone" />
        <strong>Solte para mandar</strong>
        <span>{where}</span>
      </div>
    </div>
  );
}
