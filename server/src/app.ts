// ============================================================================
// Monta o servidor do Elo (sem dar listen — os testes usam isto direto).
//
//   /api/*   REST (contas, servidores, canais, mensagens, convites)
//   /ws      WebSocket (presença, digitação, voz, sinalização WebRTC)
//   /*       a versão web do app (web-dist/), se tiver sido buildada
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

export function createEloServer(store = new Store(config.dataDir)) {
  const hub = new Hub(store);
  const app = new Hono();
  app.route('/api', createApi(store, hub));

  const hasWeb = existsSync(join(config.webDir, 'index.html'));
  if (hasWeb) {
    app.use('/*', serveStatic({ root: config.webDir }));
    app.get('*', serveStatic({ root: config.webDir, path: 'index.html' }));
  } else {
    app.get('/', (c) =>
      c.text('Servidor do Elo rodando. A versão web não foi buildada (npm run build:web) — use o app desktop.'),
    );
  }

  const server = createServer(getRequestListener(app.fetch));
  server.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url || '/', 'http://x');
    if (pathname !== '/ws') return socket.destroy();
    hub.wss.handleUpgrade(req, socket, head, (ws) => hub.wss.emit('connection', ws, req));
  });

  return { server, hub, store, hasWeb };
}
