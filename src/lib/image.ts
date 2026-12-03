import { LIMITS } from '../../shared/protocol.ts';

/**
 * Lê uma imagem escolhida pela pessoa, corta quadrado no centro e reduz para
 * 160×160 em WebP. Fica bem abaixo do limite de 96 KB do servidor.
 */
export async function imageToAvatar(file: File, size = 160): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Escolha um arquivo de imagem.');
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Não consegui abrir essa imagem.');
  });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  for (const quality of [0.86, 0.72, 0.55]) {
    const url = canvas.toDataURL('image/webp', quality);
    if (url.length * 0.75 < LIMITS.imageBytesMax) return url;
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
