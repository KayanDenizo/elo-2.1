// A música que a pessoa escolheu para o edit do xeque-mate. Fica só neste
// aparelho (IndexedDB), nunca vai para o servidor: a Sintonia não distribui
// música de ninguém, só toca o arquivo que a própria pessoa tem.
const DB = 'sintonia-arquivos';
const STORE = 'arquivos';
const KEY = 'musica-do-mate';
/** Um trecho de música não precisa de mais que isso. */
export const MATE_MUSIC_MAX_BYTES = 25 * 1024 * 1024;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export const saveMateMusic = (file: Blob) => run('readwrite', (s) => s.put(file, KEY)).then(() => undefined);
export const loadMateMusic = () => run<Blob | undefined>('readonly', (s) => s.get(KEY)).then((b) => b ?? null).catch(() => null);
export const removeMateMusic = () => run('readwrite', (s) => s.delete(KEY)).then(() => undefined);

/** Todos os canais num só (a média). */
function mixDown(buf: AudioBuffer): Float32Array {
  if (buf.numberOfChannels === 1) return buf.getChannelData(0);
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) out[i]! += d[i]! / buf.numberOfChannels;
  }
  return out;
}

/** Abre um arquivo de música (MP3, M4A, OGG, WAV...). null = não deu para tocar. */
export async function decodeFile(file: Blob): Promise<AudioBuffer | null> {
  try {
    return await new OfflineAudioContext(2, 1, 44_100).decodeAudioData(await file.arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * Recorta `secs` segundos de `start` em diante, num WAV (o servidor só aceita WAV).
 * `mono` junta os canais num só: os sons curtos (entrar, efeitos) ficam com metade do tamanho.
 */
export function clipWav(buf: AudioBuffer, start: number, secs = 8, mono = false): Blob {
  const rate = buf.sampleRate;
  const from = Math.max(0, Math.floor(start * rate));
  const n = Math.max(0, Math.min(buf.length - from, Math.floor(secs * rate)));
  const ch = mono ? 1 : Math.min(2, buf.numberOfChannels);
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const put = (at: number, text: string) => [...text].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  put(0, 'RIFF');
  out.setUint32(4, 36 + n * ch * 2, true);
  put(8, 'WAVE');
  put(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, ch, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * ch * 2, true);
  out.setUint16(32, ch * 2, true);
  out.setUint16(34, 16, true);
  put(36, 'data');
  out.setUint32(40, n * ch * 2, true);
  const data = mono ? [mixDown(buf)] : Array.from({ length: ch }, (_, i) => buf.getChannelData(i));
  let at = 44;
  for (let i = 0; i < n; i++) {
    for (const d of data) {
      out.setInt16(at, Math.max(-1, Math.min(1, d[from + i]!)) * 32767, true);
      at += 2;
    }
  }
  return new Blob([out.buffer], { type: 'audio/wav' });
}
