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
//   página ──elo:update-install─────▶ abre o instalador, fecha o app; ele reabre
//
// A atualização roda em silêncio, então uma falha não aparece em lugar nenhum.
// Por isso:
//   · o app só fecha DEPOIS que o Windows aceitou abrir o instalador;
//   · antes de fechar, anota a versão que vai instalar. Se reabrir ainda na
//     antiga, a instalação falhou e a página oferece baixar na mão;
//   · tudo vai para updater.log, na pasta de dados do app.
//
// Só no app instalado (app.isPackaged) e só no Windows, que é onde o
// instalador NSIS suporta isso sem assinatura de código. Na edição da Microsoft
// Store quem atualiza é a Store.
// ============================================================================

const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, ipcMain, shell } = require('electron');
const { IS_STORE } = require('./edition.cjs');
const { installGuid } = require('../package.json');

const LOG_MAX_BYTES = 200 * 1024;
const dataFile = (name) => path.join(app.getPath('userData'), name);

function log(level, message) {
  try {
    const file = dataFile('updater.log');
    if (fs.existsSync(file) && fs.statSync(file).size > LOG_MAX_BYTES) fs.renameSync(file, `${file}.old`);
    const text = message instanceof Error ? message.stack || message.message : String(message);
    fs.appendFileSync(file, `${new Date().toISOString()} [${level}] v${app.getVersion()} ${text}\n`);
  } catch {
    // sem log, mas a atualização continua
  }
}

let autoUpdater = null;
function updater() {
  if (autoUpdater) return autoUpdater;
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false; // quem instala na saída é o launch() daqui
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = {
    info: (m) => log('info', m),
    warn: (m) => log('warn', m),
    error: (m) => log('error', m),
    debug: () => {},
  };
  return autoUpdater;
}

function supported() {
  return app.isPackaged && process.platform === 'win32' && !IS_STORE;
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

/** 3.10.0 > 3.9.2: comparação numérica, parte por parte (igual à da página). */
function newer(a, b) {
  const pa = String(a).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return false;
}

// ------------------------------------------- a tentativa de atualização ---
function readAttempt() {
  try {
    const a = JSON.parse(fs.readFileSync(dataFile('update-attempt.json'), 'utf8'));
    return a && typeof a.version === 'string' ? a : null;
  } catch {
    return null;
  }
}
function writeAttempt(version) {
  try {
    fs.writeFileSync(dataFile('update-attempt.json'), JSON.stringify({ version, from: app.getVersion(), at: Date.now() }));
  } catch (err) {
    log('warn', err);
  }
}
function clearAttempt() {
  try {
    fs.rmSync(dataFile('update-attempt.json'), { force: true });
  } catch (err) {
    log('warn', err);
  }
}

// -------------------------------------- cópia antiga "para todos" -----------
/**
 * Até a 3.4.0 dava para instalar "para todos os usuários". A versão nova entra
 * na conta da pessoa e a antiga fica para trás, com atalho e tudo. Removê-la
 * precisa de administrador, então só com a pessoa clicando.
 */
function findOldCopy() {
  return new Promise((resolve) => {
    const key = `HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${installGuid}`;
    const reg = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
    execFile(reg, ['query', key, '/reg:64'], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
      if (err) return resolve(null); // não existe (o normal)
      const uninstaller = /UninstallString\s+REG_SZ\s+"([^"]+\.exe)"/i.exec(stdout)?.[1];
      if (!uninstaller || !fs.existsSync(uninstaller)) return resolve(null);
      const dir = path.dirname(uninstaller).toLowerCase();
      if (path.dirname(process.execPath).toLowerCase() === dir) return resolve(null); // sou eu
      resolve({ version: /DisplayVersion\s+REG_SZ\s+(\S+)/i.exec(stdout)?.[1] ?? null, uninstaller });
    });
  });
}

/**
 * Smart App Control ligado: o Windows barra qualquer instalador sem assinatura,
 * então "baixar o instalador" não ajuda. Só olha; mudar isso é da pessoa.
 */
function smartAppControl() {
  return new Promise((resolve) => {
    const reg = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
    const key = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\CI\\Policy';
    execFile(reg, ['query', key, '/v', 'VerifiedAndReputablePolicyState'], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
      resolve(!err && /REG_DWORD\s+0x1\b/i.test(stdout));
    });
  });
}

/** Abre um programa solto do app. Resolve quando o Windows aceitou abrir; rejeita se não deixou. */
function launch(file, args) {
  return new Promise((resolve, reject) => {
    log('info', `abrindo ${file} ${args.join(' ')}`);
    // Fora da pasta do app: ela vai ser trocada, e o "cwd" de um processo prende a pasta.
    const child = spawn(file, args, { detached: true, stdio: 'ignore', cwd: os.tmpdir() });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

function setupUpdater(getWindow) {
  const send = (payload) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send('elo:update-event', payload);
  };

  // O app reabriu: deu certo, ou continuamos na versão de antes?
  let failed = null;
  if (supported()) {
    const attempt = readAttempt();
    if (attempt && newer(attempt.version, app.getVersion())) {
      failed = { version: attempt.version };
      log('error', `a atualização para ${attempt.version} não instalou`);
    } else if (attempt) {
      log('info', `atualizado de ${attempt.from}`);
      clearAttempt();
    }
  }

  /** O instalador já baixado e conferido (sha512 do latest.yml). */
  let downloaded = null; // { file, version }
  let launched = false;

  let wired = false;
  const wire = () => {
    if (wired) return;
    wired = true;
    const u = updater();
    u.on('download-progress', (p) => send({ kind: 'progress', percent: Math.round(p.percent || 0) }));
    u.on('update-downloaded', (info) => {
      downloaded = { file: info.downloadedFile, version: info.version };
      send({ kind: 'downloaded', version: info.version });
    });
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

  // Não usa o quitAndInstall do electron-updater porque ele fecha o app sem
  // esperar: se o Windows barrasse o instalador, a pessoa ficava sem app e
  // sem explicação.
  ipcMain.handle('elo:update-install', async () => {
    if (!supported() || !downloaded || launched) return false;
    launched = true;
    writeAttempt(downloaded.version);
    try {
      await launch(downloaded.file, ['--updated', '/S', '--force-run']);
    } catch (err) {
      // O Windows (ou o antivírus) não deixou nem abrir: o app continua aberto.
      log('error', err);
      launched = false;
      clearAttempt();
      failed = { version: downloaded.version };
      send({ kind: 'install-failed', version: downloaded.version });
      return false;
    }
    app.quit();
    // Se algo segurar o fechamento, sai assim mesmo: o instalador está esperando.
    setTimeout(() => app.exit(0), 4000);
    return true;
  });

  // Baixou e a pessoa fechou o app sem reiniciar? Instala na saída.
  app.on('quit', (_e, code) => {
    if (code !== 0 || !downloaded || launched) return;
    launched = true;
    writeAttempt(downloaded.version);
    launch(downloaded.file, ['--updated', '/S']).catch((err) => log('error', err));
  });

  // --------------------------------------------- quando não dá certo -------
  ipcMain.handle('elo:update-status', async () => {
    if (!supported()) return { failed: null, oldCopy: null, smartAppControl: false };
    const [old, sac] = await Promise.all([findOldCopy(), smartAppControl()]);
    return { failed, oldCopy: old ? { version: old.version } : null, smartAppControl: sac };
  });

  ipcMain.handle('elo:update-dismiss', () => {
    failed = null;
    clearAttempt();
    return true;
  });

  /** Baixa o instalador pelo navegador, do mesmo endereço da atualização. */
  ipcMain.handle('elo:update-manual', async (_e, serverUrl, version) => {
    const url = feedUrl(serverUrl);
    if (!url || !/^\d+\.\d+\.\d+$/.test(String(version))) return false;
    try {
      await shell.openExternal(`${url}/Sintonia-Setup-${version}.exe`);
      return true;
    } catch (err) {
      log('error', err);
      return false;
    }
  });

  ipcMain.handle('elo:old-copy-remove', async () => {
    if (!supported()) return false;
    const old = await findOldCopy();
    if (!old) return false;
    try {
      // O próprio desinstalador pede a permissão de administrador.
      await launch(old.uninstaller, ['/allusers']);
      return true;
    } catch (err) {
      log('error', err);
      return false;
    }
  });
}

module.exports = { setupUpdater };
