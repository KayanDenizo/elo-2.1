import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IceConfig } from '../../shared/protocol.ts';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, '..', '..');

function list(value: string | undefined): string[] {
  return (value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  dataDir: process.env.DATA_DIR || join(ROOT, 'server', 'data'),
  webDir: process.env.WEB_DIR || join(ROOT, 'web-dist'),
  /** Versões novas do app (latest.yml + instalador). Servidas em /updates. */
  updatesDir: process.env.UPDATES_DIR || join(ROOT, 'server', 'updates'),
  /**
   * Client ID do app do Spotify (developer.spotify.com). É público — vai para
   * os apps, que fazem o login com PKCE. Sem ele, a rádio fica desligada.
   */
  spotifyClientId: (process.env.SPOTIFY_CLIENT_ID || '').trim(),
  /**
   * Client Secret do mesmo app. Fica SÓ no servidor: com ele a Sintonia busca
   * no catálogo do Spotify para quem não conectou a conta (o token é do app,
   * não de uma pessoa — não ocupa vaga do modo de desenvolvimento).
   */
  spotifyClientSecret: (process.env.SPOTIFY_CLIENT_SECRET || '').trim(),
  /** País do catálogo nas buscas (músicas que tocam aqui). */
  spotifyMarket: (process.env.SPOTIFY_MARKET || 'BR').trim().toUpperCase(),
  /** Quanto tempo uma sessão vale sem uso (dias). */
  sessionDays: Number(process.env.SESSION_DAYS || 60),
  /** Fecha o cadastro (só convidados com conta já criada entram). */
  registrationOpen: process.env.REGISTRATION !== 'closed',
  stun: list(process.env.STUN_URLS).length
    ? list(process.env.STUN_URLS)
    : ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'],
  turn: {
    urls: list(process.env.TURN_URLS),
    username: process.env.TURN_USERNAME || '',
    credential: process.env.TURN_CREDENTIAL || '',
  },
};

/**
 * As credenciais TURN ficam no servidor e são entregues a quem está logado.
 * Antes elas viviam hardcoded no index.html de cada cópia do app.
 */
export function iceConfig(): IceConfig {
  const servers: IceConfig['iceServers'] = [{ urls: config.stun }];
  if (config.turn.urls.length && config.turn.username && config.turn.credential) {
    servers.push({
      urls: config.turn.urls,
      username: config.turn.username,
      credential: config.turn.credential,
    });
  }
  return { iceServers: servers };
}
