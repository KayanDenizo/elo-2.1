import { isAnimatedImage } from '../../shared/animated.ts';
import { LIMITS, type Crop } from '../../shared/protocol.ts';

/**
 * Lê uma imagem escolhida pela pessoa, corta (o pedaço escolhido, ou um
 * quadrado no centro) e reduz para 160×160 em WebP. De GIF, sai o primeiro
 * quadro. Fica bem abaixo do limite de 96 KB do servidor.
 */
export async function imageToAvatar(file: Blob, size = 160, crop?: Crop): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Escolha um arquivo de imagem.');
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Não consegui abrir essa imagem.');
  });
  const side = Math.min(bitmap.width, bitmap.height);
  const src = crop
    ? { x: crop.x * bitmap.width, y: crop.y * bitmap.height, w: crop.w * bitmap.width, h: crop.h * bitmap.height }
    : { x: (bitmap.width - side) / 2, y: (bitmap.height - side) / 2, w: side, h: side };
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, src.x, src.y, src.w, src.h, 0, 0, size, size);
  bitmap.close();
  for (const quality of [0.86, 0.72, 0.55]) {
    const url = canvas.toDataURL('image/webp', quality);
    if (url.length * 0.75 < LIMITS.imageBytesMax) return url;
  }
  throw new Error('Imagem pesada demais, tente outra.');
}

/** Imagem escolhida para o perfil, pronta para o recorte. */
export interface PickedImage {
  file: File;
  /** endereço local (blob:) para mostrar no recorte — anima se for GIF */
  url: string;
  width: number;
  height: number;
  animated: boolean;
}

export async function openPicked(file: File): Promise<PickedImage> {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error('Escolha uma imagem PNG, JPG, WEBP ou GIF.');
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Não consegui abrir essa imagem.');
  });
  const { width, height } = bitmap;
  bitmap.close();
  const animated = isAnimatedImage(new Uint8Array(await file.arrayBuffer()));
  return { file, url: URL.createObjectURL(file), width, height, animated };
}

/** Recorta e reduz para um tamanho fixo, em WebP (o banner parado). */
export async function cropToBlob(file: Blob, crop: Crop, width: number, height: number, maxBytes: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Não consegui abrir essa imagem.');
  });
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, crop.x * bitmap.width, crop.y * bitmap.height, crop.w * bitmap.width, crop.h * bitmap.height, 0, 0, width, height);
  bitmap.close();
  for (const quality of [0.88, 0.76, 0.6]) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', quality));
    if (blob && blob.size <= maxBytes) return blob;
  }
  throw new Error('Imagem pesada demais, tente outra.');
}

export function pickImage(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,image/gif';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

// --------------------------------------------------- imagens do chat ------
const MAX_SIDE = 2048;

export interface PreparedImage {
  blob: Blob;
  width: number;
  height: number;
  name: string;
}

/**
 * Prepara uma imagem para mandar no chat: reduz para no máximo 2048 px no
 * lado maior e recomprime em WebP (um print de 4 MB vira ~300 KB). GIF vai
 * como está, para não perder a animação. Se a original já for menor que a
 * recomprimida, manda a original.
 */
export async function prepareChatImage(file: Blob & { name?: string }): Promise<PreparedImage> {
  const type = file.type || '';
  if (!/^image\/(png|jpeg|webp|gif)$/.test(type)) throw new Error('Só dá para mandar PNG, JPEG, GIF ou WebP.');
  const name = (file.name || `imagem.${type.split('/')[1] || 'png'}`).slice(0, 120);
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Não consegui abrir essa imagem.');
  });
  const { width, height } = bitmap;
  if (type === 'image/gif') {
    bitmap.close();
    if (file.size > LIMITS.attachmentBytesMax) throw new Error('GIF grande demais (máx. 8 MB).');
    return { blob: file, width, height, name };
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const webp = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.86));
  const blob = scale === 1 && webp && file.size <= webp.size ? file : (webp ?? file);
  if (blob.size > LIMITS.attachmentBytesMax) throw new Error('Imagem grande demais, mesmo comprimida (máx. 8 MB).');
  return { blob, width: w, height: h, name };
}

/** Escolher várias imagens de uma vez (botão de anexar). */
export function pickImages(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'image/png,image/jpeg,image/webp,image/gif';
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.click();
  });
}
