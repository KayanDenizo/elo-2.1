// ============================================================================
// Login do Spotify (OAuth com PKCE) para o app desktop.
//
// O Spotify só aceita redirect por HTTPS ou por loopback com IP literal
// (http://127.0.0.1:PORTA/…). Então: sobe um servidorzinho HTTP em
// 127.0.0.1 numa porta livre, abre o login no navegador do sistema e espera o
// Spotify voltar com o ?code=. A troca do code por token (com o verifier do
// PKCE) é feita pela página — aqui só pegamos o code e devolvemos.
//
// No painel do Spotify, registre o redirect SEM porta:
//     http://127.0.0.1/callback
// (o Spotify aceita qualquer porta em loopback quando registrado assim).
// ============================================================================

const http = require('node:http');
const { ipcMain, shell } = require('electron');

const TIMEOUT_MS = 3 * 60_000;

const page = (title, body) => `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${title}</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0a0c0b;color:#e4ede5;font:16px system-ui,sans-serif">
<div style="text-align:center;max-width:420px;padding:24px"><h1 style="font-size:26px;margin:0 0 8px">${title}</h1>
<p style="color:#b5beb6;margin:0">${body}</p></div></body></html>`;

let pending = null; // só um login por vez

function setupSpotifyAuth() {
  ipcMain.handle('elo:spotify-auth', async (_e, { authorizeUrl, state }) => {
    if (pending) pending.cancel();
    let url;
    try {
      url = new URL(String(authorizeUrl));
    } catch {
      return { ok: false, reason: 'bad-url' };
    }
    if (url.origin !== 'https://accounts.spotify.com') return { ok: false, reason: 'bad-url' };

    return new Promise((resolve) => {
      let done = false;
      const server = http.createServer((req, res) => {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        if (u.pathname !== '/callback') {
          res.writeHead(404).end();
          return;
        }
        const code = u.searchParams.get('code');
        const err = u.searchParams.get('error');
        const okState = u.searchParams.get('state') === state;
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        if (code && okState) {
          res.end(page('Spotify conectado', 'Pode fechar esta aba e voltar para a Sintonia.'));
          finish({ ok: true, code, redirectUri });
        } else {
          res.end(page('Não deu certo', err === 'access_denied' ? 'Você recusou o acesso. Tudo bem — dá para tentar de novo pela Sintonia.' : 'Volte para a Sintonia e tente de novo.'));
          finish({ ok: false, reason: err || 'state' });
        }
      });

      let redirectUri = '';
      const timer = setTimeout(() => finish({ ok: false, reason: 'timeout' }), TIMEOUT_MS);
      function finish(result) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        pending = null;
        setTimeout(() => server.close(), 500); // deixa a resposta HTML sair
        resolve(result);
      }
      pending = { cancel: () => finish({ ok: false, reason: 'cancelled' }) };

      server.on('error', () => finish({ ok: false, reason: 'port' }));
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        redirectUri = `http://127.0.0.1:${port}/callback`;
        url.searchParams.set('redirect_uri', redirectUri);
        shell.openExternal(url.toString());
      });
    });
  });
}

module.exports = { setupSpotifyAuth };
