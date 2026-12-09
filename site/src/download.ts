// Links de download. O HTML já sai com o instalador da versão do
// package.json; se o site estiver no mesmo servidor da Sintonia (ou o
// servidor deixar), o latest.yml diz a versão publicada de verdade e o
// tamanho do arquivo.

import { crew } from './crew.ts';

declare const __SITE_SERVER__: string;
declare const __SITE_INSTALLER_SIZE__: number;

const mb = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

function apply(file: string, version: string, size: number) {
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.js-installer')) a.href = `${__SITE_SERVER__}/updates/${encodeURIComponent(file)}`;
  for (const el of document.querySelectorAll('.js-file')) el.textContent = size ? `${file}, ${mb(size)}` : file;
  for (const el of document.querySelectorAll('.js-version-num')) el.textContent = version;
}

export function initDownloads(onPublished?: (version: string) => void) {
  const file = document.querySelector('.js-file')?.textContent?.trim() ?? '';
  const version = /(\d+\.\d+\.\d+)/.exec(file)?.[1] ?? '';
  if (__SITE_INSTALLER_SIZE__) apply(file, version, __SITE_INSTALLER_SIZE__);

  // O /updates do servidor não libera CORS: só dá para ler o latest.yml quando
  // o site é servido pelo próprio servidor da Sintonia.
  const sameServer = location.origin === new URL(__SITE_SERVER__).origin;
  if (sameServer) fetch('/updates/latest.yml', { cache: 'no-store' })
    .then((r) => (r.ok ? r.text() : Promise.reject()))
    .then((yml) => {
      const v = /^version:\s*['"]?([0-9][^\s'"]*)/m.exec(yml)?.[1];
      const p = /^path:\s*['"]?([^\s'"]+)/m.exec(yml)?.[1];
      const s = Number(/^\s+size:\s*(\d+)/m.exec(yml)?.[1] ?? 0);
      if (v && p) {
        apply(p, v, s);
        onPublished?.(v);
      }
    })
    .catch(() => {
      /* sem acesso ao latest.yml: fica a versão do build */
    });

  // pegadinhas do botão de baixar
  let hover = 0;
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.js-installer')) {
    a.addEventListener('pointerenter', () => {
      clearTimeout(hover);
      hover = window.setTimeout(() => crew.react('dl-hover', 'duda', 'É só clicar. Não morde.'), 1600);
    });
    a.addEventListener('pointerleave', () => clearTimeout(hover));
    a.addEventListener('click', () => {
      clearTimeout(hover);
      document.documentElement.classList.add('did-download');
      crew.react('dl-click', 'bia', 'Baixou! Te espero na sala.');
    });
  }
}
