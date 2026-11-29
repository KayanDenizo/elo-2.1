import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// CSP só no build: em dev o Vite injeta um script inline (react-refresh).
// connect-src é aberto porque o servidor do Elo é configurável pela pessoa.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: mediastream:",
  "font-src 'self' data:",
  "connect-src 'self' http: https: ws: wss:",
  "worker-src 'self' blob:",
].join('; ');

function csp(): Plugin {
  return {
    name: 'elo-csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
  };
}

// base './' porque o Electron serve estes arquivos pelo protocolo elo://
// e o servidor Node os serve na raiz — caminhos relativos funcionam nos dois.
export default defineConfig({
  base: './',
  plugins: [react(), csp()],
  build: {
    outDir: 'web-dist',
    emptyOutDir: true,
    target: 'chrome120',
    chunkSizeWarningLimit: 900,
    // O worklet de áudio precisa ser um arquivo de verdade: o CSP (script-src
    // 'self') bloqueia módulo carregado de data: URL.
    assetsInlineLimit: (file) => (file.endsWith('.js') ? false : undefined),
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
