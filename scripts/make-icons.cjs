// Gera os ícones do app a partir dos SVGs em electron/icons/.
//
//   npm run icons
//
// Roda dentro do Electron, que já sabe rasterizar SVG: nenhuma dependência a
// mais. Saídas (em electron/icons/):
//   icon.ico  Windows: exe, instalador e janela (16 a 256 px)
//   icon.png  macOS e Linux (1024 px; o electron-builder tira os outros tamanhos)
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

async function render(win, size) {
  const call = `(${rasterize})(${JSON.stringify(svgFor(size))}, ${size})`;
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
    console.log(`ícones gerados em ${path.relative(process.cwd(), dir)}: icon.ico (${ICO_SIZES.join(', ')} px) e icon.png (${PNG_SIZE} px)`);
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
