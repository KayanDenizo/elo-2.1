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
  /** O site (landing page, `npm run build:site`). Com ele, a raiz é o site e o app web vai para /app/. */
  siteDir: process.env.SITE_DIR || join(ROOT, 'site-dist'),
  /** Versões novas do app (latest.yml + instalador). Servidas em /updates. */
  updatesDir: process.env.UPDATES_DIR || join(ROOT, 'server', 'updates'),
  /**
   * Canal de novidades (id de um canal de texto). Quando o servidor sobe com
   * uma versão de shared/releases.ts que ainda não foi anunciada ali, posta o
   * que mudou com o perfil do dono do servidor daquele canal. Vazio = desligado.
   */
  updatesChannel: (process.env.UPDATES_CHANNEL || '').trim(),
  /** Primeira vez num canal: quantas versões (as mais novas) anunciar. */
  updatesBackfill: Math.max(1, Number(process.env.UPDATES_BACKFILL) || 4),
  /** Imagens do chat. Ficam no mesmo disco do banco (o volume da Fly). */
  uploadsDir: process.env.UPLOADS_DIR || join(process.env.DATA_DIR || join(ROOT, 'server', 'data'), 'uploads'),
  /** Teto total das imagens. O volume da Fly tem 1 GB e divide espaço com os instaladores. */
  uploadsMaxBytes: Number(process.env.UPLOADS_MAX_MB || 500) * 1024 * 1024,
  /** Quanto cada pessoa pode ocupar com imagens (conta nova pode menos, ver uploads.ts). */
  userUploadsMaxBytes: Number(process.env.UPLOADS_USER_MAX_MB || 60) * 1024 * 1024,
  /** Quem cuida das denúncias: nomes de usuário separados por vírgula. */
  adminUsers: list(process.env.ADMIN_USERS).map((u) => u.toLowerCase()),
  /** Contato que aparece nas regras de uso e na política de privacidade. */
  contactEmail: (process.env.CONTACT_EMAIL || '').trim(),
  /** Quem responde pelo serviço, nas páginas públicas. */
  operatorName: (process.env.OPERATOR_NAME || '').trim(),
  /** Endereço público, que os serviços de notificação pedem para saber quem está mandando. */
  publicUrl: (process.env.PUBLIC_URL || (process.env.FLY_APP_NAME ? `https://${process.env.FLY_APP_NAME}.fly.dev` : 'https://localhost')).trim(),
  /** A Fly escreve o IP real neste cabeçalho; fora dela qualquer um poderia forjar. */
  onFly: Boolean(process.env.FLY_APP_NAME),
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
  /**
   * Chave da busca de GIFs (partner.klipy.com). Não é segredo: o serviço exige
   * que a busca saia direto do app de cada pessoa, então ela vai para os apps.
   * Sem ela, a aba de GIFs não aparece.
   */
  klipyKey: (process.env.KLIPY_KEY || '').trim(),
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
