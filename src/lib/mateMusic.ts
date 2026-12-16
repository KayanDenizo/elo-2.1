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
