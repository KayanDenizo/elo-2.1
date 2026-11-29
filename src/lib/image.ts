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
