// GIF grande demais para o perfil: recorta o pedaço escolhido, diminui e monta
// um GIF novo, ainda animado, em vez de congelar no primeiro quadro.
//
// Decodifica com o ImageDecoder do navegador (WebCodecs; devolve os quadros já
// compostos) e codifica aqui mesmo, sem biblioteca:
//   - uma paleta de 255 cores para o GIF todo (median cut sobre as cores em
//     15 bits), mais um índice transparente;
//   - do segundo quadro em diante, só o retângulo que mudou, e o que não mudou
//     dentro dele vira transparente — é isso que deixa o arquivo pequeno;
//   - quadro idêntico ao anterior some e soma o tempo dele no anterior.
import type { Crop } from '../../shared/protocol.ts';

const TRANSPARENT = 255;
const MAX_FRAMES = 240;
const BACKDROP = '#101311';

/** O navegador sabe abrir GIF quadro a quadro? (Chromium/Electron e Firefox novos: sim) */
export function canShrinkGif(): boolean {
  return typeof (globalThis as any).ImageDecoder === 'function' && typeof OffscreenCanvas === 'function';
}

export interface ShrunkGif {
  blob: Blob;
  width: number;
  height: number;
}

/**
 * Tenta os tamanhos em ordem (do maior para o menor); em cada um, primeiro com
 * todos os quadros e depois pulando um sim, um não. Devolve o primeiro que cabe
 * em `maxBytes`, ou null se nenhum couber (ou o navegador não souber).
 */
export async function shrinkGif(
  file: Blob,
  crop: Crop,
  sizes: { width: number; height: number }[],
  maxBytes: number,
): Promise<ShrunkGif | null> {
  if (!canShrinkGif()) return null;
  for (const { width, height } of sizes) {
    const decoded = await decode(file, crop, width, height);
    if (decoded.frames.length < 2) return null;
    for (const step of [1, 2]) {
      const bytes = encode(width, height, decoded, step);
      if (bytes.length <= maxBytes) return { blob: new Blob([bytes as BlobPart], { type: 'image/gif' }), width, height };
    }
  }
  return null;
}

// ------------------------------------------------------------ decodificar ---
interface Decoded {
  /** cada quadro em cores de 15 bits (5 por canal) */
  frames: Uint16Array[];
  /** tempo de cada quadro, em centésimos de segundo (o que o GIF guarda) */
  delays: number[];
  /** quantos pixels de cada cor, somando todos os quadros */
  histogram: Uint32Array;
}

async function decode(file: Blob, crop: Crop, width: number, height: number): Promise<Decoded> {
  const Decoder = (globalThis as any).ImageDecoder;
  const decoder = new Decoder({ data: await file.arrayBuffer(), type: file.type || 'image/gif' });
  try {
    await decoder.tracks.ready;
    await decoder.completed;
    const total = Math.min(decoder.tracks.selectedTrack.frameCount, MAX_FRAMES);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = 'high';
    const frames: Uint16Array[] = [];
    const delays: number[] = [];
    const histogram = new Uint32Array(32768);
    for (let i = 0; i < total; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      const sw = image.displayWidth;
      const sh = image.displayHeight;
      ctx.fillStyle = BACKDROP;
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(image, crop.x * sw, crop.y * sh, crop.w * sw, crop.h * sh, 0, 0, width, height);
      // os navegadores tocam quadro de menos de 2 centésimos como 10
      const cs = Math.round((image.duration ?? 0) / 10000);
      image.close();
      const rgba = ctx.getImageData(0, 0, width, height).data;
      const px = new Uint16Array(width * height);
      for (let p = 0, o = 0; p < px.length; p++, o += 4) {
        const key = ((rgba[o] >> 3) << 10) | ((rgba[o + 1] >> 3) << 5) | (rgba[o + 2] >> 3);
        px[p] = key;
        histogram[key]++;
      }
      frames.push(px);
      delays.push(cs < 2 ? 10 : Math.min(cs, 65535));
    }
    return { frames, delays, histogram };
  } finally {
    decoder.close();
  }
}

// ----------------------------------------------------------------- paleta ---
const channel = (key: number, c: number) => (key >> (10 - 5 * c)) & 31;
const expand = (v: number) => (v << 3) | (v >> 2);

/** Median cut: até 255 cores; `map` leva cada cor de 15 bits ao índice dela. */
function buildPalette(histogram: Uint32Array, max = 255) {
  const keys: number[] = [];
  for (let k = 0; k < histogram.length; k++) if (histogram[k]) keys.push(k);
  type Box = { keys: number[]; weight: number; range: number; axis: number };
  const describe = (list: number[]): Box => {
    const lo = [31, 31, 31];
    const hi = [0, 0, 0];
    let weight = 0;
    for (const k of list) {
      weight += histogram[k];
      for (let c = 0; c < 3; c++) {
        const v = channel(k, c);
        if (v < lo[c]) lo[c] = v;
        if (v > hi[c]) hi[c] = v;
      }
    }
    const ranges = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
    const axis = ranges.indexOf(Math.max(...ranges));
    return { keys: list, weight, range: ranges[axis], axis };
  };
  const boxes: Box[] = [describe(keys)];
  while (boxes.length < max) {
    let best = -1;
    let score = 0;
    boxes.forEach((b, i) => {
      const s = b.keys.length > 1 && b.range > 0 ? b.weight * b.range : 0;
      if (s > score) {
        score = s;
        best = i;
      }
    });
    if (best < 0) break;
    const box = boxes[best];
    const sorted = [...box.keys].sort((a, b) => channel(a, box.axis) - channel(b, box.axis));
    let acc = 0;
    let cut = 1;
    for (let i = 0; i < sorted.length - 1; i++) {
      acc += histogram[sorted[i]];
      if (acc >= box.weight / 2) {
        cut = i + 1;
        break;
      }
      cut = i + 1;
    }
    boxes.splice(best, 1, describe(sorted.slice(0, cut)), describe(sorted.slice(cut)));
  }
  const colors = new Uint8Array(256 * 3);
  const map = new Uint8Array(32768);
  boxes.forEach((b, i) => {
    let r = 0;
    let g = 0;
    let bl = 0;
    for (const k of b.keys) {
      const w = histogram[k];
      r += expand(channel(k, 0)) * w;
      g += expand(channel(k, 1)) * w;
      bl += expand(channel(k, 2)) * w;
      map[k] = i;
    }
    colors[i * 3] = Math.round(r / b.weight);
    colors[i * 3 + 1] = Math.round(g / b.weight);
    colors[i * 3 + 2] = Math.round(bl / b.weight);
  });
  return { colors, map };
}

// -------------------------------------------------------------- codificar ---
class Bytes {
  buf = new Uint8Array(1 << 20);
  n = 0;
  private room(k: number) {
    if (this.n + k <= this.buf.length) return;
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.n + k));
    next.set(this.buf.subarray(0, this.n));
    this.buf = next;
  }
  byte(v: number) {
    this.room(1);
    this.buf[this.n++] = v;
  }
  bytes(a: ArrayLike<number>) {
    this.room(a.length);
    this.buf.set(a, this.n);
    this.n += a.length;
  }
  u16(v: number) {
    this.byte(v & 255);
    this.byte((v >> 8) & 255);
  }
  done() {
    return this.buf.slice(0, this.n);
  }
}

function encode(width: number, height: number, { frames, delays, histogram }: Decoded, step: number): Uint8Array {
  const { colors, map } = buildPalette(histogram);
  const out = new Bytes();
  out.bytes([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]); // GIF89a
  out.u16(width);
  out.u16(height);
  out.bytes([0xf7, 0, 0]); // paleta global de 256 cores
  out.bytes(colors);
  // repete para sempre
  out.bytes([0x21, 0xff, 0x0b, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 0x03, 0x01, 0, 0, 0]);

  let prev: Uint8Array | null = null;
  let pending: { x: number; y: number; w: number; h: number; px: Uint8Array; delay: number; clear: boolean } | null = null;
  const flush = () => {
    if (!pending) return;
    const { x, y, w, h, px, delay, clear } = pending;
    // controle do quadro: deixa o anterior na tela; transparente = o que não mudou
    out.bytes([0x21, 0xf9, 0x04, (1 << 2) | (clear ? 1 : 0)]);
    out.u16(delay);
    out.bytes([TRANSPARENT, 0]);
    out.byte(0x2c);
    out.u16(x);
    out.u16(y);
    out.u16(w);
    out.u16(h);
    out.byte(0);
    lzw(out, px);
  };

  for (let f = 0; f < frames.length; f += step) {
    let delay = 0;
    for (let k = f; k < Math.min(f + step, frames.length); k++) delay += delays[k];
    delay = Math.min(delay, 65535);
    const src = frames[f];
    const idx = new Uint8Array(src.length);
    for (let i = 0; i < src.length; i++) idx[i] = map[src[i]];

    if (!prev) {
      pending = { x: 0, y: 0, w: width, h: height, px: idx, delay, clear: false };
      prev = idx;
      continue;
    }
    // o retângulo que mudou
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        if (idx[i] !== prev[i]) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) {
      // igual ao anterior: só fica mais tempo na tela
      pending!.delay = Math.min(pending!.delay + delay, 65535);
      continue;
    }
    flush();
    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    const px = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = (minY + y) * width + minX;
      for (let x = 0; x < w; x++) {
        const v = idx[row + x];
        px[y * w + x] = v === prev[row + x] ? TRANSPARENT : v;
      }
    }
    pending = { x: minX, y: minY, w, h, px, delay, clear: true };
    prev = idx;
  }
  flush();
  out.byte(0x3b);
  return out.done();
}

// LZW do GIF (código inicial de 9 bits, até 12; tabela cheia = recomeça).
// O dicionário é um vetor de (prefixo << 8 | byte), com uma "época" no lugar
// de apagar tudo a cada recomeço.
let stamp: Int32Array | null = null;
let codes: Int16Array | null = null;
let epoch = 0;

function lzw(out: Bytes, px: Uint8Array) {
  if (!stamp || !codes) {
    stamp = new Int32Array(4096 * 256);
    codes = new Int16Array(4096 * 256);
  }
  const st = stamp;
  const cd = codes;
  const CLEAR = 256;
  const EOI = 257;
  let size = 9;
  let next = 258;
  epoch++;
  const block = new Uint8Array(255);
  let blen = 0;
  let acc = 0;
  let bits = 0;
  const byte = (b: number) => {
    block[blen++] = b;
    if (blen === 255) {
      out.byte(255);
      out.bytes(block);
      blen = 0;
    }
  };
  const emit = (code: number) => {
    acc |= code << bits;
    bits += size;
    while (bits >= 8) {
      byte(acc & 255);
      acc >>>= 8;
      bits -= 8;
    }
  };
  out.byte(8);
  emit(CLEAR);
  let cur = px[0];
  for (let i = 1; i < px.length; i++) {
    const k = px[i];
    const key = (cur << 8) | k;
    if (st[key] === epoch) {
      cur = cd[key];
      continue;
    }
    emit(cur);
    if (next === 4096) {
      emit(CLEAR);
      next = 258;
      size = 9;
      epoch++;
    } else {
      if (next >= 1 << size) size++;
      st[key] = epoch;
      cd[key] = next++;
    }
    cur = k;
  }
  emit(cur);
  emit(EOI);
  if (bits > 0) byte(acc & 255);
  if (blen) {
    out.byte(blen);
    out.bytes(block.subarray(0, blen));
  }
  out.byte(0);
}
