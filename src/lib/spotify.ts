// ============================================================================
// Spotify — login, busca e "ouvir junto".
//
// Como funciona a rádio da sala:
//   · a FILA é do Elo (servidor), igual para todo mundo na sala;
//   · sem DJ: o SOM sai do Spotify de cada pessoa (Premium), na conta dela —
//     o Elo só manda o Spotify tocar a mesma faixa, no mesmo ponto;
//   · com DJ: só o Spotify do DJ toca, NESTE PC, e o app dele manda o som pela
//     chamada (ver radioDj.ts). Os outros não tocam nada no próprio Spotify.
//
// Busca: se o servidor tiver o Client Secret, ele busca no catálogo (quem só
// põe música não precisa conectar nada). Senão, busca com a conta da pessoa.
//
// Login com PKCE: não existe segredo no app. O client id vem do servidor do
// Elo (SPOTIFY_CLIENT_ID), o app desktop abre o login no navegador e recebe
// o código por um redirect em 127.0.0.1.
//
// Tocar/pausar pela API exige Spotify Premium e o app do Spotify aberto em
// algum aparelho.
// ============================================================================

import { create } from 'zustand';
import type { ID, MusicState, Track } from '../../shared/protocol.ts';
import { api } from './api.ts';
import { settings, useSettings } from './settings.ts';
import { get as getStore, musicPosition, onServerEvent, toast, useStore } from './store.ts';
import { useVoice } from './voice/engine.ts';

const LS = 'elo:spotify';
const SCOPES = ['user-read-private', 'user-read-playback-state', 'user-modify-playback-state'];

interface Tokens {
  clientId: string;
  access: string;
  refresh: string;
  expiresAt: number;
}

export type SyncStatus = 'off' | 'syncing' | 'playing' | 'paused' | 'no-device' | 'premium' | 'not-allowed' | 'error';

interface SpotifyUi {
  tokens: Tokens | null;
  /** premium: null = ainda não sabemos (o Spotify não disse) */
  profile: { name: string; image: string | null; premium: boolean | null } | null;
  sync: SyncStatus;
  syncMessage: string | null;
  connecting: boolean;
}

function loadTokens(): Tokens | null {
  try {
    const t = JSON.parse(localStorage.getItem(LS) || 'null');
    return t?.access && t?.refresh ? t : null;
  } catch {
    return null;
  }
}

export const useSpotify = create<SpotifyUi>(() => ({
  tokens: loadTokens(),
  profile: null,
  sync: 'off',
  syncMessage: null,
  connecting: false,
}));
const set = useSpotify.setState;
const state = useSpotify.getState;

useSpotify.subscribe((s, prev) => {
  if (s.tokens === prev.tokens) return;
  if (s.tokens) localStorage.setItem(LS, JSON.stringify(s.tokens));
  else localStorage.removeItem(LS);
});

export class SpotifyError extends Error {
  readonly status: number;
  readonly reason: string;
  constructor(status: number, reason: string, message: string) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

// ------------------------------------------------------------- login ------
function randomString(bytes = 48) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function challengeOf(verifier: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(hash))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new SpotifyError(res.status, data.error || 'token', data.error_description || 'O Spotify recusou o login.');
  return {
    clientId: body.client_id,
    access: data.access_token,
    refresh: data.refresh_token || body.refresh_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 - 60_000,
  };
}

export function spotifyAvailable() {
  return Boolean(getStore().spotifyClientId);
}

export async function connectSpotify() {
  const clientId = getStore().spotifyClientId;
  if (!clientId) return toast('Este servidor ainda não tem o Spotify configurado.', 'error');
  if (!window.eloDesktop?.spotifyAuth) return toast('Conectar o Spotify funciona no app desktop do Elo.', 'error');
  if (state().connecting) return;
  set({ connecting: true });
  try {
    const verifier = randomString(64);
    const st = randomString(16);
    const url = new URL('https://accounts.spotify.com/authorize');
    url.search = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      code_challenge_method: 'S256',
      code_challenge: await challengeOf(verifier),
      state: st,
      scope: SCOPES.join(' '),
      // o redirect_uri (com a porta) é preenchido pelo app desktop
    }).toString();
    toast('Abrimos o Spotify no seu navegador. Autorize e volte aqui.', 'info');
    const r = await window.eloDesktop.spotifyAuth(url.toString(), st);
    if (!r.ok) {
      if (r.reason !== 'cancelled') toast(r.reason === 'access_denied' ? 'Você recusou o acesso ao Spotify.' : 'Não deu para conectar o Spotify.', 'error');
      return;
    }
    const tokens = await tokenRequest({
      grant_type: 'authorization_code',
      code: r.code,
      redirect_uri: r.redirectUri,
      client_id: clientId,
      code_verifier: verifier,
    });
    set({ tokens });
    await loadProfile();
    toast('Spotify conectado.', 'ok');
    resync();
  } catch (err: any) {
    toast(err.message || 'Não deu para conectar o Spotify.', 'error');
  } finally {
    set({ connecting: false });
  }
}

export function disconnectSpotify() {
  set({ tokens: null, profile: null, sync: 'off', syncMessage: null });
  lastApplied = '';
  controlling = false;
  djDeviceId = null;
}

async function accessToken(): Promise<string> {
  const t = state().tokens;
  if (!t) throw new SpotifyError(401, 'no-token', 'Conecte o Spotify primeiro.');
  if (Date.now() < t.expiresAt) return t.access;
  try {
    const next = await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: t.clientId });
    set({ tokens: next });
    return next.access;
  } catch (err) {
    if (err instanceof SpotifyError && err.status === 400) {
      // refresh revogado: precisa logar de novo
      disconnectSpotify();
      toast('O Spotify pediu para conectar de novo.', 'error');
    }
    throw err;
  }
}

// --------------------------------------------------------------- API ------
async function call<T = any>(method: string, path: string, body?: unknown, retried = false): Promise<T> {
  const token = await accessToken();
  const res = await fetch(`https://api.spotify.com/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && !retried) {
    const t = state().tokens;
    if (t) set({ tokens: { ...t, expiresAt: 0 } });
    return call(method, path, body, true);
  }
  if (res.status === 204 || res.status === 202) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = data?.error?.reason || data?.error?.message || String(res.status);
    throw new SpotifyError(res.status, reason, data?.error?.message || `Spotify respondeu ${res.status}.`);
  }
  return data as T;
}

async function loadProfile() {
  try {
    const me = await call<{ display_name: string | null; id: string; images?: { url: string }[]; product?: string }>('GET', '/me');
    set({
      profile: {
        name: me.display_name || me.id,
        image: me.images?.[0]?.url ?? null,
        premium: typeof me.product === 'string' ? me.product === 'premium' : null,
      },
    });
  } catch (err) {
    if (err instanceof SpotifyError && err.status === 403) {
      set({ sync: 'not-allowed', syncMessage: 'Sua conta do Spotify ainda não foi liberada no app da Sintonia (lista de usuários do painel do Spotify).' });
    }
  }
}

/** Dá para buscar: pelo servidor (ninguém precisa conectar) ou pela conta da pessoa. */
export function useCanSearch() {
  const viaServer = useStore((s) => s.spotifySearch);
  const connected = useSpotify((s) => Boolean(s.tokens));
  return viaServer || connected;
}

export async function searchTracks(q: string): Promise<Track[]> {
  const query = q.trim();
  if (!query) return [];
  if (getStore().spotifySearch) {
    const r = await api<{ tracks: Track[] }>('GET', `/music/search?q=${encodeURIComponent(query)}`);
    return r.tracks;
  }
  // Spotify (modo de desenvolvimento): no máximo 10 resultados por busca.
  const data = await call<any>('GET', `/search?type=track&limit=10&q=${encodeURIComponent(query)}`);
  return (data?.tracks?.items ?? [])
    .filter((t: any) => t && t.uri && t.type === 'track')
    .map(
      (t: any): Track => ({
        uri: t.uri,
        name: t.name,
        artists: (t.artists ?? []).map((a: any) => a.name).join(', '),
        album: t.album?.name ?? '',
        image: pickImage(t.album?.images),
        durationMs: t.duration_ms,
      }),
    );
}

function pickImage(images: { url: string; width: number | null }[] | undefined): string | null {
  if (!images?.length) return null;
  // a menor que ainda tenha ≥ 64px — leve e nítida nas miniaturas
  const sorted = [...images].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  return (sorted.find((i) => (i.width ?? 0) >= 64) ?? sorted[sorted.length - 1]).url;
}

/** Link "open.spotify.com/track/…" ou "spotify:track:…" → uri, para colar na busca. */
export function trackUriFromText(text: string): string | null {
  const m = /(?:open\.spotify\.com\/(?:intl-[a-z]+\/)?track\/|spotify:track:)([A-Za-z0-9]{22})/.exec(text);
  return m ? `spotify:track:${m[1]}` : null;
}

export async function trackByUri(uri: string): Promise<Track | null> {
  const id = uri.split(':').pop();
  if (getStore().spotifySearch) {
    const r = await api<{ track: Track }>('GET', `/music/tracks/${id}`).catch(() => null);
    return r?.track ?? null;
  }
  const t = await call<any>('GET', `/tracks/${id}`).catch(() => null);
  if (!t?.uri) return null;
  return {
    uri: t.uri,
    name: t.name,
    artists: (t.artists ?? []).map((a: any) => a.name).join(', '),
    album: t.album?.name ?? '',
    image: pickImage(t.album?.images),
    durationMs: t.duration_ms,
  };
}

// -------------------------------------------------------- ouvir junto -----
// O que já mandamos o Spotify fazer — só manda de novo quando a rádio mudar
// de verdade (outra faixa, play/pause, alguém pulou para outro ponto).
let lastApplied = '';
let controlling = false;
let deviceId: string | null = null;
/** O Spotify DESTE PC — onde o DJ toca (é dele que a captura pega o som). */
let djDeviceId: string | null = null;
let applying: Promise<void> = Promise.resolve();

/** Quem é o DJ da sala em que estou (null = ninguém). */
export function currentDj(): ID | null {
  const channelId = useVoice.getState().channelId;
  return (channelId && getStore().music[channelId]?.dj) || null;
}

function desired(): { key: string; m: MusicState; asDj: boolean } | null {
  const channelId = useVoice.getState().channelId;
  if (!channelId || !state().tokens) return null;
  const m = getStore().music[channelId];
  const dj = m?.dj ?? null;
  const asDj = Boolean(dj && dj === getStore().me?.id);
  // Outra pessoa é o DJ: o som vem pela chamada, meu Spotify fica quieto.
  if (dj && !asDj) return null;
  if (!asDj && !settings().spotifyListen) return null;
  if (!m || m.index < 0 || !m.queue[m.index]) return null;
  return { key: `${asDj ? 'dj' : 'me'}|${m.queue[m.index].qid}|${m.playing}|${m.at}|${m.positionMs}`, m, asDj };
}

let hostname: Promise<string> | null = null;

/** Acha o Spotify deste computador na lista de aparelhos da conta. */
async function pickThisPc(): Promise<string> {
  hostname ??= window.eloDesktop?.capabilities().then((c) => (c.hostname || '').toLowerCase()) ?? Promise.resolve('');
  const host = await hostname.catch(() => '');
  const { devices } = await call<{ devices: { id: string; name: string; type: string; is_active: boolean; is_restricted: boolean }[] }>(
    'GET',
    '/me/player/devices',
  );
  const pcs = devices.filter((d) => !d.is_restricted && d.type === 'Computer');
  const pick = pcs.find((d) => host && d.name.toLowerCase() === host) ?? pcs.find((d) => d.is_active) ?? pcs[0];
  if (!pick) throw new SpotifyError(404, 'NO_PC', 'Abra o app do Spotify neste PC para ser o DJ.');
  return pick.id;
}

async function play(uri: string, positionMs: number, asDj = false) {
  const body = { uris: [uri], position_ms: Math.round(positionMs) };
  if (asDj) {
    // O DJ toca SEMPRE no PC (o celular não teria como mandar o som para a sala).
    djDeviceId ??= await pickThisPc();
    try {
      await call('PUT', `/me/player/play?device_id=${djDeviceId}`, body);
    } catch (err) {
      if (!(err instanceof SpotifyError) || err.status !== 404) throw err;
      djDeviceId = await pickThisPc(); // o Spotify reiniciou e mudou de id
      await call('PUT', `/me/player/play?device_id=${djDeviceId}`, body);
    }
    return;
  }
  try {
    await call('PUT', `/me/player/play${deviceId ? `?device_id=${deviceId}` : ''}`, body);
  } catch (err) {
    if (!(err instanceof SpotifyError) || err.status !== 404) throw err;
    // Nenhum aparelho "ativo": escolhe um (de preferência este PC) e tenta de novo.
    const { devices } = await call<{ devices: { id: string; type: string; is_active: boolean; is_restricted: boolean }[] }>('GET', '/me/player/devices');
    const usable = devices.filter((d) => !d.is_restricted);
    const pick = usable.find((d) => d.is_active) ?? usable.find((d) => d.type === 'Computer') ?? usable[0];
    if (!pick) throw new SpotifyError(404, 'NO_DEVICE', 'Abra o Spotify (no PC ou no celular) para ouvir junto.');
    deviceId = pick.id;
    await call('PUT', `/me/player/play?device_id=${deviceId}`, body);
  }
}

function explain(err: unknown): { sync: SyncStatus; message: string } {
  if (err instanceof SpotifyError) {
    if (err.reason === 'NO_PC') return { sync: 'no-device', message: err.message };
    if (err.reason === 'NO_DEVICE' || err.status === 404) return { sync: 'no-device', message: 'Abra o Spotify (no PC ou no celular) para ouvir junto.' };
    if (err.reason === 'PREMIUM_REQUIRED') return { sync: 'premium', message: 'Tocar junto precisa do Spotify Premium. Você ainda pode montar a fila.' };
    if (err.status === 403) return { sync: 'not-allowed', message: 'O Spotify não liberou sua conta neste app (peça para incluir seu e-mail na lista de usuários).' };
    if (err.status === 429) return { sync: 'error', message: 'O Spotify pediu um tempinho. Tentando de novo já já.' };
  }
  return { sync: 'error', message: (err as Error)?.message || 'O Spotify não respondeu.' };
}

/** Alinha o Spotify da pessoa com a rádio da sala em que ela está. */
export function resync(force = false) {
  applying = applying.then(async () => {
    const want = desired();
    if (!want) {
      // Saiu da sala ou desligou o "ouvir junto": pausa o que a gente começou.
      if (controlling) {
        controlling = false;
        lastApplied = '';
        if (state().tokens) await call('PUT', '/me/player/pause').catch(() => {});
      }
      set({ sync: 'off', syncMessage: null });
      return;
    }
    if (!force && want.key === lastApplied) return;
    const { m } = want;
    const current = m.queue[m.index];
    set({ sync: 'syncing', syncMessage: null });
    try {
      if (m.playing) {
        // a posição é calculada AGORA (pode ter passado tempo na fila de comandos)
        await play(current.uri, musicPosition(m, getStore().clockOffset), want.asDj);
        set({ sync: 'playing' });
      } else {
        if (controlling) await call('PUT', '/me/player/pause').catch(() => {});
        set({ sync: 'paused' });
      }
      controlling = true;
      lastApplied = want.key;
    } catch (err) {
      const e = explain(err);
      set({ sync: e.sync, syncMessage: e.message });
      lastApplied = want.key; // não fica martelando; tenta de novo na próxima mudança ou no "tentar de novo"
    }
  });
  return applying;
}

/** Liga os gatilhos: mudou a rádio, entrou/saiu da sala, ligou/desligou o "ouvir junto". */
export function startSpotifySync() {
  if (state().tokens) loadProfile();

  // "Bia pôs X na fila" — só para quem está na sala daquela rádio.
  onServerEvent((e) => {
    if (e.t !== 'music.state' || e.state.channelId !== useVoice.getState().channelId) return;
    const text = describeMusicChange(e.by, e.did, e.state);
    if (text) toast(text, 'info');
  });

  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => resync(), 120);
  };
  useStore.subscribe((s, prev) => {
    if (s.music !== prev.music || s.connection !== prev.connection) soon();
  });
  useVoice.subscribe((s, prev) => {
    if (s.channelId !== prev.channelId) soon();
  });
  useSettings.subscribe((s, prev) => {
    if (s.spotifyListen !== prev.spotifyListen) soon();
  });
  useSpotify.subscribe((s, prev) => {
    if (Boolean(s.tokens) !== Boolean(prev.tokens)) soon();
  });

  // De vez em quando confere se o Spotify ainda está na faixa certa (a pessoa
  // pode ter mexido nele). Só corrige diferença grande.
  setInterval(async () => {
    const want = desired();
    if (!want || !want.m.playing || state().sync !== 'playing') return;
    try {
      const now = await call<any>('GET', '/me/player');
      const cur = want.m.queue[want.m.index];
      const expected = musicPosition(want.m, getStore().clockOffset);
      const drift = Math.abs((now?.progress_ms ?? 0) - expected);
      // O DJ mandou tocar no celular por engano: volta para o PC (é dele que sai o som da sala).
      const wrongDevice = want.asDj && djDeviceId && now?.device?.id && now.device.id !== djDeviceId;
      if (!now || now.item?.uri !== cur.uri || !now.is_playing || drift > 5000 || wrongDevice) resync(true);
    } catch {}
  }, 30_000);
}

/** Quem pôs a música — para o "Bia pôs X" aparecer só para quem está na sala. */
export function describeMusicChange(by: ID | undefined, did: string | undefined, m: MusicState): string | null {
  if (!by || by === getStore().me?.id) return null;
  const who = getStore().users[by]?.displayName ?? 'Alguém';
  const last = m.queue[m.queue.length - 1];
  const upNext = m.queue[m.index + 1];
  if (did === 'add' && last) return `${who} pôs "${last.name}" na fila`;
  if (did === 'add-next' && upNext) return `${who} pôs "${upNext.name}" para tocar a seguir`;
  if (did === 'next') return `${who} pulou a música`;
  if (did === 'clear') return `${who} limpou a fila`;
  if (did === 'dj-on') return `${who} virou o DJ — a música vem pela chamada`;
  if (did === 'dj-off') return `${who} parou de ser o DJ`;
  return null;
}
