// ============================================================================
// Imagens do chat (canais e conversas privadas).
//
//   app ──POST /api/uploads (bytes crus)──▶ aqui ──▶ <DATA_DIR>/uploads/<aleatório>.<ext>
//   app ──mensagem com attachments:[id]──▶ api.ts prende a imagem à mensagem
//
// O tipo é decidido pelos primeiros bytes do arquivo, nunca pelo que o app
// diz: só PNG, JPEG, GIF e WebP passam (SVG não — pode carregar script).
// O nome no disco é aleatório (128 bits): quem não recebeu o link não acha.
// O disco da Fly é pequeno, então há um teto total (UPLOADS_MAX_MB) e uma
// faxina periódica: imagem solta há mais de 1 h, ou de mensagem apagada, sai.
// ============================================================================

import { randomBytes } from 'node:crypto';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Attachment } from '../../shared/protocol.ts';
import type { Store } from './db.ts';
import { newId } from './ids.ts';
import { config } from './config.ts';

export interface ImageKind {
  mime: string;
  ext: string;
}

/** Reconhece a imagem pelos "números mágicos" do começo do arquivo. */
export function detectImage(b: Uint8Array): ImageKind | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { mime: 'image/png', ext: 'png' };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return { mime: 'image/gif', ext: 'gif' };
  const riff = b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46;
  const webp = b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  if (riff && webp) return { mime: 'image/webp', ext: 'webp' };
  return null;
}

/** Recado de voz gravado pelo app: WebM/Opus (Chrome, Edge, Android), Ogg ou MP4/AAC (iPhone). */
export function detectAudio(b: Uint8Array): ImageKind | null {
  if (b.length < 12) return null;
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { mime: 'audio/webm', ext: 'webm' };
  if (b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53) return { mime: 'audio/ogg', ext: 'ogg' };
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return { mime: 'audio/mp4', ext: 'm4a' };
  return null;
}

/**
 * Quantos segundos tem um WAV PCM (o trecho de música que o app monta para o
 * edit do xeque-mate). null = não é um WAV que dá para tocar.
 */
export function wavSeconds(b: Uint8Array): number | null {
  const text = (at: number) => String.fromCharCode(...b.subarray(at, at + 4));
  if (b.length < 44 || text(0) !== 'RIFF' || text(8) !== 'WAVE') return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let byteRate = 0;
  for (let at = 12; at + 8 <= b.length; ) {
    const id = text(at);
    const size = view.getUint32(at + 4, true);
    if (id === 'fmt ' && at + 20 <= b.length) {
      if (view.getUint16(at + 8, true) !== 1) return null; // só PCM
      byteRate = view.getUint32(at + 16, true);
    }
    if (id === 'data') return byteRate > 0 ? Math.min(size, b.length - at - 8) / byteRate : null;
    at += 8 + size + (size % 2);
  }
  return null;
}

const ORPHAN_MS = 60 * 60_000;
/** Conta com menos de um dia ocupa pouco: criar conta em série não enche o disco. */
const NEW_ACCOUNT_MS = 24 * 60 * 60_000;
const NEW_ACCOUNT_BYTES = 12 * 1024 * 1024;

export class Uploads {
  readonly dir: string;
  readonly maxBytes: number;
  private store: Store;
  private used: number;

  constructor(store: Store, dir: string, maxBytes: number) {
    this.store = store;
    this.dir = dir;
    this.maxBytes = maxBytes;
    mkdirSync(dir, { recursive: true });
    this.used = store.attachmentBytes();
    setInterval(() => this.gc(), 20 * 60_000).unref();
  }

  /** Cabe mais esta imagem no disco reservado para o chat? */
  fits(bytes: number) {
    return this.used + bytes <= this.maxBytes;
  }

  /** Quanto a pessoa ainda pode enviar (o que ela apaga volta para ela). */
  userLimit(createdAt: number) {
    return Date.now() - createdAt < NEW_ACCOUNT_MS ? Math.min(NEW_ACCOUNT_BYTES, config.userUploadsMaxBytes) : config.userUploadsMaxBytes;
  }

  fitsUser(user: { id: string; created_at: number }, bytes: number) {
    return this.store.attachmentBytesOf(user.id) + bytes <= this.userLimit(user.created_at);
  }

  /** Apaga do disco e do banco as imagens de alguém (conta sendo apagada). */
  deleteOf(userId: string) {
    for (const a of this.store.attachmentsOf(userId)) this.drop(a);
  }

  private drop(a: { id: string; file: string; size: number }) {
    try {
      unlinkSync(join(this.dir, a.file));
    } catch {}
    this.store.deleteAttachment(a.id);
    this.used = Math.max(0, this.used - a.size);
  }

  save(uploaderId: string, bytes: Uint8Array, kind: ImageKind, meta: { width: number; height: number; name: string; seconds?: number; peaks?: string }): Attachment {
    const file = `${randomBytes(16).toString('hex')}.${kind.ext}`;
    writeFileSync(join(this.dir, file), bytes);
    this.used += bytes.length;
    return this.store.createAttachment({
      id: newId(),
      uploader_id: uploaderId,
      file,
      mime: kind.mime,
      size: bytes.length,
      width: meta.width,
      height: meta.height,
      name: meta.name,
      seconds: meta.seconds ?? null,
      peaks: meta.peaks ?? null,
    });
  }

  /** Apaga imagens soltas há mais de 1 h e as de mensagens que não existem mais. */
  gc(orphanMs = ORPHAN_MS): number {
    const dead = this.store.garbageAttachments(orphanMs);
    for (const a of dead) this.drop(a);
    return dead.length;
  }
}
