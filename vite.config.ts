import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json' with { type: 'json' };

// CSP só no build: em dev o Vite injeta um script inline (react-refresh).
// connect-src é aberto porque o servidor do Elo é configurável pela pessoa.
const CSP = [
  "default-src 'self'",
  // 'wasm-unsafe-eval' só libera compilar WebAssembly (a IA de ruído), não eval de JS.
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  // i.scdn.co: capas de álbum e fotos de perfil do Spotify (rádio da sala)
  // imagens do chat vêm do servidor da Sintonia (outra origem no app instalado,
  // e o endereço do servidor é configurável) + capas do Spotify
  "img-src 'self' data: blob: http: https:",
  // recados de voz vêm do servidor da Sintonia (outra origem no app instalado)
  "media-src 'self' blob: mediastream: http: https:",
  "font-src 'self' data:",
  "connect-src 'self' http: https: ws: wss:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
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
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    outDir: 'web-dist',
    emptyOutDir: true,
    // o Electron e, na versão web, também o iPhone
    target: ['chrome120', 'safari16.4', 'firefox121'],
    chunkSizeWarningLimit: 900,
    // O worklet de áudio precisa ser um arquivo de verdade: o CSP (script-src
    // 'self') bloqueia módulo carregado de data: URL.
    assetsInlineLimit: (file) => (file.endsWith('.js') ? false : undefined),
    // Duas páginas: o app e a sobreposição no jogo (janela à parte, bem mais leve).
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        overlay: fileURLToPath(new URL('./overlay.html', import.meta.url)),
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
