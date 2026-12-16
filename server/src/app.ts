// ============================================================================
// Monta o servidor do Elo (sem dar listen — os testes usam isto direto).
//
//   /api/*   REST (contas, servidores, canais, mensagens, convites)
//   /ws      WebSocket (presença, digitação, voz, sinalização WebRTC)
//   /app/*   a versão web do app (web-dist/), se tiver sido buildada
//   /*       o site (site-dist/), se tiver sido buildado; sem ele, o app web
// ============================================================================

import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { getRequestListener } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { createApi } from './api.ts';
import { config } from './config.ts';
import { Store } from './db.ts';
import { Hub } from './hub.ts';
import { privacyPage, termsPage } from './legal.ts';
import { inviteGonePage, invitePage } from './invitePage.ts';
import { allow } from './auth.ts';
import { clientKey } from './http.ts';
import type { CallTimes } from './calls.ts';
import type { ChessTimes } from './chess.ts';
import type { PushOptions } from './push.ts';
import type { RpsTimes } from './rps.ts';
import type { SnakeTimes } from './snake.ts';
import { Uploads } from './uploads.ts';

export function createEloServer(
  store = new Store(config.dataDir),
  opts: { watchUpdates?: boolean; uploadsDir?: string; uploadsMaxBytes?: number; rpsTimes?: Partial<RpsTimes>; chessTimes?: Partial<ChessTimes> & { minute?: number }; snakeTimes?: Partial<SnakeTimes>; callTimes?: Partial<CallTimes>; push?: PushOptions } = {},
) {
  const hub = new Hub(store, opts);
  const uploads = new Uploads(store, opts.uploadsDir ?? config.uploadsDir, opts.uploadsMaxBytes ?? config.uploadsMaxBytes);
  const app = new Hono();

  // Página HTML: o navegador sempre confere se mudou antes de usar a guardada.
  // Sem isso, quem abria a versão web depois de uma atualização podia continuar
  // na antiga. Vale também para o index.html servido no lugar de um arquivo que
  // não existe mais. Os arquivos com hash no nome continuam com cache longo.
  app.use('*', async (c, next) => {
    await next();
    if (c.res.headers.get('content-type')?.startsWith('text/html')) c.header('cache-control', 'no-cache');
  });

  app.route('/api', createApi(store, hub, uploads));

  // Regras de uso e política de privacidade: páginas abertas, sem login.
  app.get('/termos', (c) => c.html(termsPage()));
  app.get('/privacidade', (c) => c.html(privacyPage()));

  // O link de convite (/convite/K7Q2X9MB): a página com o servidor e os botões
  // de entrar. Aberta sem login; quem não existe ou venceu ganha uma página de aviso.
  app.get('/convite/:code', (c) => {
    if (!allow(`invite-page:${clientKey(c)}`, 30, 0.5)) return c.html(inviteGonePage('Muitos convites abertos de uma vez. Espere um pouco.'), 429);
    const code = c.req.param('code').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    const inv = store.invite(code);
    const gone = !inv
      ? 'Esse convite não existe.'
      : inv.expiresAt && inv.expiresAt < Date.now()
        ? 'Esse convite expirou.'
        : inv.maxUses && inv.uses >= inv.maxUses
          ? 'Esse convite já foi usado o máximo de vezes.'
          : null;
    const s = inv && store.serverRow(inv.serverId);
    if (gone || !s) return c.html(inviteGonePage(gone ?? 'Esse convite não existe.'), 404);
    const presence = hub.snapshotFor(s.id, '').presence;
    return c.html(
      invitePage({
        code: inv!.code,
        server: { name: s.name, accent: s.accent, icon: s.icon ?? null },
        members: store.memberCount(s.id),
        online: Object.values(presence).filter((p) => p !== 'offline').length,
      }),
    );
  });

  // Imagens do chat. O nome é aleatório e nunca muda: cache eterno. nosniff +
  // CSP fechado = o navegador nunca trata isso como página ou script.
  app.use('/uploads/*', async (c, next) => {
    await next();
    if (c.res.status === 200) {
      c.header('cache-control', 'public, max-age=31536000, immutable');
      c.header('x-content-type-options', 'nosniff');
      c.header('content-security-policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
      c.header('cross-origin-resource-policy', 'cross-origin');
      // o app do PC (outra origem) baixa a música do edit do xeque-mate com fetch
      c.header('access-control-allow-origin', '*');
    }
  });
  app.use('/uploads/*', serveStatic({ root: uploads.dir, rewriteRequestPath: (p) => p.replace(/^\/uploads/, '') }));
  app.get('/uploads/*', (c) => c.text('Imagem não encontrada.', 404));

  // Versões do app (electron-updater). O latest.yml nunca vai para cache:
  // é ele que diz "tem versão nova".
  app.use('/updates/*', async (c, next) => {
    await next();
    if (c.req.path.endsWith('.yml')) {
      c.header('cache-control', 'no-store');
      c.header('content-type', 'text/yaml; charset=utf-8');
    }
  });
  app.use(
    '/updates/*',
    serveStatic({ root: config.updatesDir, rewriteRequestPath: (p) => p.replace(/^\/updates/, '') }),
  );
  app.get('/updates/*', (c) => c.text('Nenhuma versão publicada aqui.', 404));

  // A versão web do app mora em /app/ (caminhos relativos: o build usa
  // base './'). Sem a barra no fim, ./assets resolveria para /assets: redireciona.
  const hasWeb = existsSync(join(config.webDir, 'index.html'));
  const hasSite = existsSync(join(config.siteDir, 'index.html'));
  if (hasWeb) {
    app.get('/app', (c) => c.redirect('/app/', 301));
    app.use('/app/*', serveStatic({ root: config.webDir, rewriteRequestPath: (p) => p.replace(/^\/app/, '') }));
    app.get('/app/*', serveStatic({ root: config.webDir, path: 'index.html' }));
  }

  if (hasSite) {
    // O site na raiz. Os arquivos de assets/ têm hash no nome: cache longo.
    app.use('/assets/*', async (c, next) => {
      await next();
      if (c.res.status === 200) c.header('cache-control', 'public, max-age=31536000, immutable');
    });
    app.use('/*', serveStatic({ root: config.siteDir }));
    app.get('*', serveStatic({ root: config.siteDir, path: 'index.html' }));
  } else if (hasWeb) {
    // sem o site buildado: o app web também atende na raiz, como antes
    app.use('/*', serveStatic({ root: config.webDir }));
    app.get('*', serveStatic({ root: config.webDir, path: 'index.html' }));
  } else {
    app.get('/', (c) =>
      c.text('Servidor da Sintonia rodando. A versão web não foi buildada (npm run build:web) — use o app desktop.'),
    );
  }

  const server = createServer(getRequestListener(app.fetch));
  server.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url || '/', 'http://x');
    if (pathname !== '/ws') return socket.destroy();
    hub.wss.handleUpgrade(req, socket, head, (ws) => hub.wss.emit('connection', ws, req));
  });

  return { server, hub, store, hasWeb, hasSite, uploads };
}
