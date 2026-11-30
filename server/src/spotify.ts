// ============================================================================
// Catálogo do Spotify pelo servidor (fluxo Client Credentials).
//
// Quem só quer pôr música na fila não precisa conectar o próprio Spotify — e
// nem ocupar uma das 5 vagas do modo de desenvolvimento. O token aqui é do
// APP, não de uma pessoa: só lê o catálogo (buscar, ver uma faixa). Tocar
// continua sendo coisa do Spotify de cada um (ou do DJ da sala).
// ============================================================================

import type { Track } from '../../shared/protocol.ts';
import { config } from './config.ts';
import { cleanTrack } from './music.ts';

export class CatalogError extends Error {
  readonly status: 429 | 502 | 503;
  constructor(status: CatalogError['status'], message: string) {
    super(message);
    this.status = status;
  }
}

export function catalogAvailable() {
  return Boolean(config.spotifyClientId && config.spotifyClientSecret);
}

let cached: { token: string; expiresAt: number } | null = null;
let pending: Promise<string> | null = null;

async function appToken(): Promise<string> {
  if (!catalogAvailable()) throw new CatalogError(503, 'Este servidor não tem o SPOTIFY_CLIENT_SECRET configurado.');
  if (cached && Date.now() < cached.expiresAt) return cached.token;
  pending ??= (async () => {
    try {
      const basic = Buffer.from(`${config.spotifyClientId}:${config.spotifyClientSecret}`).toString('base64');
      let res: Response;
      try {
        res = await fetch('https://accounts.spotify.com/api/token', {
          method: 'POST',
          headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ grant_type: 'client_credentials' }),
          signal: AbortSignal.timeout(8000),
        });
      } catch {
        throw new CatalogError(502, 'O Spotify não respondeu.');
      }
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.access_token !== 'string') {
        const refused = res.status === 400 || res.status === 401;
        if (refused) console.error('[spotify] o Spotify recusou SPOTIFY_CLIENT_ID/SPOTIFY_CLIENT_SECRET:', data.error || res.status);
        throw new CatalogError(502, refused ? 'O Spotify recusou o Client Secret deste servidor.' : 'O Spotify não respondeu.');
      }
      cached = { token: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 - 60_000 };
      return cached.token;
    } finally {
      pending = null;
    }
  })();
  return pending;
}

async function get(path: string, retried = false): Promise<any> {
  const token = await appToken();
  let res: Response;
  try {
    res = await fetch(`https://api.spotify.com/v1${path}`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new CatalogError(502, 'O Spotify não respondeu.');
  }
  if (res.status === 401 && !retried) {
    cached = null; // token venceu antes da hora: pega outro e tenta uma vez
    return get(path, true);
  }
  if (res.status === 404 || res.status === 400) return null;
  if (res.status === 429) throw new CatalogError(429, 'O Spotify pediu um tempinho. Tente de novo em alguns segundos.');
  if (!res.ok) throw new CatalogError(502, `O Spotify respondeu ${res.status}.`);
  return res.json();
}

/** A menor capa que ainda tenha ≥ 64px — leve e nítida nas miniaturas. */
function pickImage(images: { url: string; width: number | null }[] | undefined): string | null {
  if (!images?.length) return null;
  const sorted = [...images].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  return (sorted.find((i) => (i.width ?? 0) >= 64) ?? sorted[sorted.length - 1]).url;
}

function toTrack(t: any): Track | null {
  if (!t || t.type !== 'track') return null;
  return cleanTrack({
    uri: t.uri,
    name: t.name,
    artists: (t.artists ?? []).map((a: any) => a?.name).filter(Boolean).join(', '),
    album: t.album?.name ?? '',
    image: pickImage(t.album?.images),
    durationMs: t.duration_ms,
  });
}

const market = () => encodeURIComponent(config.spotifyMarket || 'BR');

export async function searchCatalog(q: string): Promise<Track[]> {
  const query = q.trim().slice(0, 200);
  if (!query) return [];
  // Modo de desenvolvimento do Spotify: no máximo 10 resultados por busca.
  const data = await get(`/search?type=track&limit=10&market=${market()}&q=${encodeURIComponent(query)}`);
  return ((data?.tracks?.items ?? []) as unknown[]).map(toTrack).filter((t): t is Track => t !== null);
}

export async function catalogTrack(id: string): Promise<Track | null> {
  if (!/^[A-Za-z0-9]{22}$/.test(id)) return null;
  return toTrack(await get(`/tracks/${id}?market=${market()}`));
}

/** Para os testes: esquece o token guardado. */
export function resetCatalogToken() {
  cached = null;
  pending = null;
}
