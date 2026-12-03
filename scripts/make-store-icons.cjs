// Gera as imagens do pacote da Microsoft Store a partir do electron/icons/icon.svg.
//
//   npm run icons:store
//
// Saída em store/appx/ (o electron-builder pega tudo que estiver lá). O nome do
// arquivo diz o uso: ".scale-200" é a versão para telas com zoom e
// ".targetsize-32_altform-unplated" é o ícone da barra de tarefas, sem quadro.

const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const icons = path.join(__dirname, '..', 'electron', 'icons');
const out = path.join(__dirname, '..', 'store', 'appx');
const big = fs.readFileSync(path.join(icons, 'icon.svg'), 'utf8');
const small = fs.readFileSync(path.join(icons, 'icon-small.svg'), 'utf8');

/** [arquivo, largura, altura, lado do ícone no meio] em escala 100%. */
const TILES = [
  ['StoreLogo', 50, 50, 50],
  ['Square44x44Logo', 44, 44, 44],
  ['SmallTile', 71, 71, 56],
  ['Square150x150Logo', 150, 150, 92],
  ['LargeTile', 310, 310, 180],
  ['Wide310x150Logo', 310, 150, 92],
  ['SplashScreen', 620, 300, 160],
];
const SCALES = [100, 125, 150, 200, 400];
const TARGET_SIZES = [16, 20, 24, 32, 40, 48, 64, 256];

/** Roda na página: desenha o SVG no centro de uma imagem transparente. */
function draw(svg, width, height, icon) {
  const sized = svg.replace(/<svg\b[^>]*>/, (tag) =>
    tag.replace(/\s(width|height)="[^"]*"/g, '').replace(/>$/, ` width="${icon}" height="${icon}">`),
  );
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, Math.round((width - icon) / 2), Math.round((height - icon) / 2), icon, icon);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('SVG inválido'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(sized);
  });
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  const save = async (name, width, height, icon) => {
    const svg = icon <= 32 ? small : big;
    const url = await win.webContents.executeJavaScript(`(${draw})(${JSON.stringify(svg)}, ${width}, ${height}, ${icon})`);
    fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
  };
  try {
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    await win.loadURL('about:blank');
    let n = 0;
    for (const [name, w, h, icon] of TILES) {
      for (const scale of SCALES) {
        const k = scale / 100;
        await save(`${name}.scale-${scale}`, Math.round(w * k), Math.round(h * k), Math.round(icon * k));
        n++;
      }
    }
    for (const size of TARGET_SIZES) {
      await save(`Square44x44Logo.targetsize-${size}`, size, size, size);
      await save(`Square44x44Logo.targetsize-${size}_altform-unplated`, size, size, size);
      n += 2;
    }
    // Ícone da página na Store (enviado à parte no Partner Center).
    await save('../logo-300', 300, 300, 300);
    console.log(`${n} imagens em store/appx e store/logo-300.png`);
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
