// ============================================================================
// Atualização automática.
//
// As versões novas ficam no PRÓPRIO servidor do Elo, em /updates/ (o
// latest.yml + o instalador que o `npm run release:win` gera). Cada cópia do
// app procura atualização no servidor em que a pessoa está logada — então
// quem publica a versão nova é quem cuida do servidor, e todo mundo recebe.
//
//   página ──elo:update-check(url)──▶ aqui ──▶ GET <url>/updates/latest.yml
//   página ──elo:update-download────▶ aqui ──▶ baixa o instalador (com progresso)
//   página ──elo:update-install─────▶ fecha, instala em silêncio e reabre
//
// Só no app instalado (app.isPackaged) e só no Windows, que é onde o
// instalador NSIS suporta isso sem assinatura de código.
// ============================================================================

const { app, ipcMain } = require('electron');

let autoUpdater = null;
function updater() {
  if (autoUpdater) return autoUpdater;
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true; // baixou e a pessoa fechou o app? instala na saída
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = null;
  return autoUpdater;
}

function supported() {
  return app.isPackaged && process.platform === 'win32';
}

/**
 * O endereço vem da página (é o servidor em que a pessoa entrou). Só aceita
 * HTTPS — ou a rede local, para testar —, porque um instalador baixado por
 * HTTP aberto poderia ser trocado no caminho.
 */
function feedUrl(serverUrl) {
  let u;
  try {
    u = new URL(String(serverUrl));
  } catch {
    return null;
  }
  const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return null;
  return `${u.origin}/updates`;
}

function setupUpdater(getWindow) {
  const send = (payload) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send('elo:update-event', payload);
  };

  let wired = false;
  const wire = () => {
    if (wired) return;
    wired = true;
    const u = updater();
    u.on('download-progress', (p) => send({ kind: 'progress', percent: Math.round(p.percent || 0) }));
    u.on('update-downloaded', (info) => send({ kind: 'downloaded', version: info.version }));
    u.on('error', (err) => send({ kind: 'error', message: String((err && err.message) || err) }));
  };

  ipcMain.handle('elo:update-check', async (_e, serverUrl) => {
    if (!supported()) return { ok: false, reason: 'unsupported', current: app.getVersion() };
    const url = feedUrl(serverUrl);
    if (!url) return { ok: false, reason: 'insecure', current: app.getVersion() };
    wire();
    const u = updater();
    try {
      u.setFeedURL({ provider: 'generic', url });
      const result = await u.checkForUpdates();
      const latest = result && result.updateInfo ? result.updateInfo.version : null;
      return {
        ok: true,
        current: app.getVersion(),
        latest,
        available: Boolean(result && result.isUpdateAvailable),
        notes: result && result.updateInfo ? String(result.updateInfo.releaseNotes || '') : '',
      };
    } catch (err) {
      // 404 no latest.yml = o servidor ainda não publicou nenhuma versão.
      const msg = String((err && err.message) || err);
      return { ok: false, reason: /404|ENOENT|Cannot find/i.test(msg) ? 'none' : msg, current: app.getVersion() };
    }
  });

  ipcMain.handle('elo:update-download', async () => {
    if (!supported()) return false;
    try {
      await updater().downloadUpdate();
      return true;
    } catch (err) {
      send({ kind: 'error', message: String((err && err.message) || err) });
      return false;
    }
  });

  ipcMain.handle('elo:update-install', () => {
    if (!supported()) return false;
    // isSilent: sem as telas do instalador · isForceRunAfter: reabre o Elo depois.
    setImmediate(() => updater().quitAndInstall(true, true));
    return true;
  });
}

module.exports = { setupUpdater };
