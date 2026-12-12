// Gera os ícones do app a partir dos SVGs em electron/icons/.
//
//   npm run icons
//
// Roda dentro do Electron, que já sabe rasterizar SVG: nenhuma dependência a
// mais. Saídas (em electron/icons/):
//   icon.ico  Windows: exe, instalador e janela (16 a 256 px)
//   icon.png  macOS e Linux (1024 px; o electron-builder tira os outros tamanhos)
//
// e, em public/icons/, os da versão web instalada na tela de início do celular:
//   icon-192.png, icon-512.png   o ícone como ele é
//   maskable-512.png             fundo inteiro: o Android recorta no formato que quiser
//   apple-touch.png              fundo inteiro (180 px): o iPhone arredonda sozinho
//   badge-96.png                 só a silhueta, para a barra de cima do Android
//
// Até 32 px usa o icon-small.svg, desenhado na grade de pixels; acima, o icon.svg.

const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'electron', 'icons');
const big = fs.readFileSync(path.join(dir, 'icon.svg'), 'utf8');
const small = fs.readFileSync(path.join(dir, 'icon-small.svg'), 'utf8');

const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const PNG_SIZE = 1024;
const svgFor = (size) => (size <= 32 ? small : big);

const web = path.join(__dirname, '..', 'public', 'icons');
/** Só o símbolo, sem a placa: tudo que vem depois dela no icon.svg. */
const symbol = big.slice(big.indexOf('<!-- janela do dial -->'), big.lastIndexOf('</svg>'));
const defs = big.slice(big.indexOf('<defs>'), big.indexOf('</defs>') + 7);
/** Placa de ponta a ponta, com o símbolo no tamanho pedido (o recorte do Android come até 20% da borda). */
const full = (scale) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">${defs}<rect width="256" height="256" fill="url(#placa)"/><g transform="translate(128 128) scale(${scale}) translate(-128 -128)">${symbol}</g></svg>`;
const badge =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><defs><mask id="f"><rect width="256" height="256" fill="#fff"/><rect x="142" width="48" height="256" fill="#000"/></mask></defs>' +
  '<rect x="24" y="76" width="208" height="104" rx="52" fill="none" stroke="#fff" stroke-width="24" mask="url(#f)"/><rect x="153" y="24" width="26" height="208" rx="13" fill="#fff"/></svg>';
const WEB = [
  ['icon-192.png', big, 192],
  ['icon-512.png', big, 512],
  ['maskable-512.png', full(0.94), 512],
  ['apple-touch.png', full(1.08), 180],
  ['badge-96.png', badge, 96],
];

/** Roda na página: desenha o SVG no tamanho pedido e devolve um PNG em data URL. */
function rasterize(svg, size) {
  const sized = svg.replace(/<svg\b[^>]*>/, (tag) =>
    tag.replace(/\s(width|height)="[^"]*"/g, '').replace(/>$/, ` width="${size}" height="${size}">`),
  );
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      canvas.getContext('2d').drawImage(img, 0, 0, size, size);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('SVG inválido'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(sized);
  });
}

async function render(win, size, svg = svgFor(size)) {
  const call = `(${rasterize})(${JSON.stringify(svg)}, ${size})`;
  const url = await win.webContents.executeJavaScript(call);
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

/** Monta um .ico com as imagens em PNG (aceito pelo Windows desde o Vista). */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(0, 0); // reservado
  head.writeUInt16LE(1, 2); // tipo: ícone
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, at); // 0 quer dizer 256
    head.writeUInt8(size >= 256 ? 0 : size, at + 1);
    head.writeUInt16LE(1, at + 4); // planos
    head.writeUInt16LE(32, at + 6); // bits por pixel
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.png)]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  try {
    await win.loadURL('about:blank');
    const images = [];
    for (const size of ICO_SIZES) images.push({ size, png: await render(win, size) });
    fs.writeFileSync(path.join(dir, 'icon.ico'), ico(images));
    fs.writeFileSync(path.join(dir, 'icon.png'), await render(win, PNG_SIZE));
    fs.mkdirSync(web, { recursive: true });
    for (const [name, svg, size] of WEB) fs.writeFileSync(path.join(web, name), await render(win, size, svg));
    console.log(`ícones da versão web: ${WEB.map(([name]) => name).join(', ')}`);
    console.log(`ícones gerados em ${path.relative(process.cwd(), dir)}: icon.ico (${ICO_SIZES.join(', ')} px) e icon.png (${PNG_SIZE} px)`);
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
