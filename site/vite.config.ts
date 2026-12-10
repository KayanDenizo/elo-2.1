// ============================================================================
// Site da Sintonia (landing page). Projeto Vite à parte, na mesma pasta do
// app, para reaproveitar as cores (src/styles/tokens.css), as fontes e as
// notas de versão (shared/releases.ts) sem copiar nada.
//
//   npm run dev:site     → http://localhost:5174
//   npm run build:site   → site-dist/
// ============================================================================

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import pkg from '../package.json' with { type: 'json' };

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Tamanho do instalador, se o latest.yml desta versão já estiver em
// server/updates/ (o release copia ele para lá). Sem ele, o site mostra só
// o nome do arquivo até ler o latest.yml do servidor.
function installerSize(): number {
  try {
    const yml = readFileSync(here('../server/updates/latest.yml'), 'utf8');
    if (/^version:\s*['"]?([^\s'"]+)/m.exec(yml)?.[1] !== pkg.version) return 0;
    return Number(/^\s+size:\s*(\d+)/m.exec(yml)?.[1] ?? 0);
  } catch {
    return 0;
  }
}

// O site aponta sempre para a Sintonia de produção (mesmo rodando em dev):
// é de lá que saem o instalador, a versão web e as páginas de termos.
const prod = loadEnv('production', here('..'), 'VITE_');
const SERVER = (prod.VITE_DEFAULT_SERVER || 'https://sintonia-b8a44a.fly.dev').replace(/\/+$/, '');
const STORE = prod.VITE_STORE_URL || 'https://apps.microsoft.com/detail/9NWJS2B5NJKR';

// {{version}}, {{server}} e {{store}} no index.html: os links funcionam
// mesmo antes do script carregar.
function fillHtml(): Plugin {
  return {
    name: 'sintonia-site:fill-html',
    transformIndexHtml: (html) =>
      html.replaceAll('{{version}}', pkg.version).replaceAll('{{server}}', SERVER).replaceAll('{{store}}', STORE),
  };
}

// CSP só no build (em dev o Vite injeta script inline).
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // latest.yml do servidor da Sintonia (versão e tamanho do instalador)
  "connect-src 'self' https:",
  "media-src 'self' blob: mediastream:",
].join('; ');

function csp(): Plugin {
  return {
    name: 'sintonia-site:csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
  };
}

export default defineConfig({
  root: here('.'),
  base: './',
  envDir: here('..'),
  publicDir: false,
  plugins: [fillHtml(), csp()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __SITE_SERVER__: JSON.stringify(SERVER),
    __SITE_STORE__: JSON.stringify(STORE),
    __SITE_INSTALLER_SIZE__: JSON.stringify(installerSize()),
  },
  build: {
    outDir: here('../site-dist'),
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 900,
  },
  server: {
    port: 5174,
    strictPort: true,
    fs: { allow: [here('..')] },
  },
});
