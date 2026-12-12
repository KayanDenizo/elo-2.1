// Busca de GIFs (Klipy). O app fala direto com o serviço: é regra dele que a
// busca e as imagens saiam do aparelho de cada pessoa, sem passar nem ficar no
// nosso servidor. O servidor só entrega a chave; sem chave, não tem aba de GIF.
import { create } from 'zustand';
import { isGifUrl } from '../../shared/gifs.ts';
import type { Gif } from '../../shared/protocol.ts';
import { get } from './store.ts';

const HOST = 'https://api.klipy.com/api/v1';
const PER_PAGE = 24;

/** Um GIF na janelinha: a prévia leve e o que vai na mensagem. */
export interface GifItem extends Gif {
  slug: string;
  preview: string;
}
export interface GifPage {
  items: GifItem[];
  more: boolean;
}
export interface GifTopic {
  label: string;
  query: string;
  preview: string | null;
}

/** Um número qualquer sorteado aqui: o serviço pede um "cliente", não quem a pessoa é. */
function customerId() {
  const KEY = 'elo:gif-client';
  let id = localStorage.getItem(KEY);
  if (!id) localStorage.setItem(KEY, (id = crypto.randomUUID()));
  return id;
}

async function call(path: string, params: Record<string, string | number> = {}, body?: unknown): Promise<any> {
  const key = get().gifs?.key;
  if (!key) throw new Error('A busca de GIFs está desligada.');
  const q = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  let res: Response;
  try {
    res = await fetch(`${HOST}/${encodeURIComponent(key)}/gifs/${path}${body ? '' : `?${q}`}`, {
      ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
      referrerPolicy: 'no-referrer',
      credentials: 'omit',
    });
  } catch {
    throw new Error('Sem conexão com a busca de GIFs.');
  }
  if (res.status === 429) throw new Error('Muita gente buscando GIF agora. Tente daqui a pouco.');
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.result) throw new Error('A busca de GIFs não respondeu.');
  return json.data;
}

/** O primeiro arquivo que existir, na ordem pedida. */
function pick(file: any, sizes: string[], formats: string[]) {
  for (const size of sizes) {
    for (const format of formats) {
      const f = file?.[size]?.[format];
      if (f && typeof f.url === 'string' && isGifUrl(f.url) && f.width > 0 && f.height > 0) return f as { url: string; width: number; height: number };
    }
  }
  return null;
}

function toItem(raw: any): GifItem | null {
  // .gif na mensagem: é o único que com certeza se mexe; a prévia pode ser a versão leve
  const full = pick(raw?.file, ['md', 'sm', 'hd', 'xs'], ['gif', 'webp']);
  if (!full || typeof raw.slug !== 'string') return null; // anúncio ou item sem arquivo
  const small = pick(raw.file, ['sm', 'xs', 'md'], ['webp', 'gif']) ?? full;
  return {
    slug: raw.slug,
    url: full.url,
    width: Math.round(full.width),
    height: Math.round(full.height),
    title: String(raw.title ?? '').slice(0, 120),
    preview: small.url,
  };
}

/** Busca vazia = os que estão em alta. */
export async function findGifs(query: string, page: number): Promise<GifPage> {
  const q = query.trim().slice(0, 80);
  const common = { page, per_page: PER_PAGE, customer_id: customerId(), locale: 'br', content_filter: 'medium', format_filter: 'gif,webp' };
  const data = q ? await call('search', { ...common, q }) : await call('trending', common);
  const list: unknown[] = Array.isArray(data) ? data : (data?.data ?? []);
  return {
    items: list.map(toItem).filter((x): x is GifItem => x !== null),
    more: typeof data?.has_next === 'boolean' ? data.has_next : list.length >= PER_PAGE,
  };
}

export async function gifTopics(): Promise<GifTopic[]> {
  const data = await call('categories', { locale: 'pt_BR' });
  const list: any[] = Array.isArray(data) ? data : (data?.categories ?? []);
  return list
    .map((c) => ({
      label: String(c?.category ?? c?.query ?? ''),
      query: String(c?.query ?? c?.category ?? ''),
      preview: typeof c?.preview_url === 'string' && c.preview_url.startsWith('https://') ? (c.preview_url as string) : null,
    }))
    .filter((c) => c.query)
    .slice(0, 24);
}

/** Conta para o serviço que o GIF foi usado (melhora a busca). Se falhar, tudo bem. */
export function gifSent(item: Pick<GifItem, 'slug'>, query: string) {
  if (item.slug) call(`share/${encodeURIComponent(item.slug)}`, {}, { customer_id: customerId(), q: query.trim() }).catch(() => {});
}

// --------------------------------------------------------------- favoritos --
// Ficam neste aparelho: só o endereço, como na mensagem.
const LS_FAVS = 'elo:gif-favs';
const FAVS_MAX = 200;

function loadFavs(): GifItem[] {
  try {
    const list = JSON.parse(localStorage.getItem(LS_FAVS) ?? '[]');
    return Array.isArray(list) ? list.filter((x) => x && typeof x.url === 'string' && isGifUrl(x.url) && x.width > 0 && x.height > 0) : [];
  } catch {
    return [];
  }
}

export const useGifFavs = create<{ list: GifItem[] }>(() => ({ list: loadFavs() }));

export function toggleFav(gif: Gif & Partial<GifItem>) {
  const { list } = useGifFavs.getState();
  const next = list.some((x) => x.url === gif.url)
    ? list.filter((x) => x.url !== gif.url)
    : [{ url: gif.url, width: gif.width, height: gif.height, title: gif.title, slug: gif.slug ?? '', preview: gif.preview ?? gif.url }, ...list].slice(0, FAVS_MAX);
  useGifFavs.setState({ list: next });
  localStorage.setItem(LS_FAVS, JSON.stringify(next));
}
