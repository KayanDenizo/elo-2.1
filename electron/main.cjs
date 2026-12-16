// ============================================================================
// ELO — processo principal do Electron.
//
// O app em si é React (src/) e fala com o servidor do Elo por HTTP/WebSocket.
// Aqui fica só o que o navegador não resolve sozinho:
//   1. servir a interface pelo protocolo elo:// (contexto seguro, sem file://);
//   2. permissões de câmera/microfone;
//   3. seletor de tela/janela com miniaturas;
//   4. captura de áudio SÓ do jogo (ou do PC menos o Elo) via helper nativo —
//      é isso que impede a voz dos outros de voltar na transmissão;
//   5. a mesma captura, só do Spotify, para quem é o DJ da rádio da sala;
//   6. a sobreposição no jogo (quem está na call, por cima do jogo).
// ============================================================================

const {
  app,
  BrowserWindow,
  desktopCapturer,
  ipcMain,
  net,
  powerMonitor,
  protocol,
  session,
  shell,
} = require('electron');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { AppAudioCapture, isSupported } = require('./app-audio.cjs');
const { IS_STORE } = require('./edition.cjs');
const { setupUpdater } = require('./updater.cjs');
const { setupSpotifyAuth } = require('./spotify-auth.cjs');
const { GameOverlay } = require('./overlay.cjs');
const { setupGlobalKeys, clearGlobalKeys } = require('./global-keys.cjs');
const { disableCaptureBorder, requestBorderless } = require('./capture-border.cjs');

const DEV_URL = process.env.ELO_DEV_URL || '';
const WEB_ROOT = path.join(__dirname, '..', 'web-dist');
/** Ícone da janela. Empacotado, o exe já tem o ícone; isto cobre o `npm run dev` e o Linux. */
const WINDOW_ICON = path.join(__dirname, 'icons', process.platform === 'win32' ? 'icon.ico' : 'icon.png');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'elo',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true },
  },
]);

// A edição da Store guarda os dados numa pasta só dela. Dentro do pacote o
// Windows redireciona o AppData, e misturar com a pasta do app instalado
// corromperia o banco do Chromium das duas.
if (process.windowsStore) app.setPath('userData', path.join(app.getPath('appData'), 'Sintonia Store'));

// Transmitir janela sem a moldura amarela do Windows 11.
disableCaptureBorder(app);

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

// Link de convite: sintonia://convite/K7Q2X9MB abre o app com o convite.
// No Windows o link chega como argumento (na primeira vez, ou na instância
// que já estava aberta, pelo second-instance); no Mac, pelo open-url.
// Na edição da Store quem registraria o sintonia:// é o pacote; ela fica sem.
const INVITE_SCHEME = 'sintonia';
if (app.isPackaged && !process.windowsStore) app.setAsDefaultProtocolClient(INVITE_SCHEME);
/** Convite esperando a página carregar. */
let pendingInvite = null;
function inviteFrom(args) {
  for (const a of args || []) {
    const m = /^sintonia:\/\/convite\/([A-Za-z0-9-]{8,9})\/?$/i.exec(String(a));
    if (m) return m[1].replace(/-/g, '').toUpperCase();
  }
  return null;
}
function openInvite(code) {
  if (!code) return;
  const win = mainWindow;
  if (!win || win.isDestroyed() || win.webContents.isLoading()) {
    pendingInvite = code;
    return;
  }
  win.webContents.send('elo:open-invite', code);
}
pendingInvite = inviteFrom(process.argv);
app.on('open-url', (event, url) => {
  event.preventDefault();
  openInvite(inviteFrom([url]));
});

/** @type {BrowserWindow | null} */
let mainWindow = null;
const appAudio = new AppAudioCapture(app);
/** Segunda captura, independente da transmissão: o Spotify de quem é o DJ. */
const radioAudio = new AppAudioCapture(app);

const PRELOAD = path.join(__dirname, 'preload.cjs');
const overlay = new GameOverlay({
  url: DEV_URL ? `${DEV_URL}/overlay.html` : 'elo://app/overlay.html',
  preload: PRELOAD,
  mainWindow: () => mainWindow,
});

/** Fonte escolhida no seletor do app, esperando o getDisplayMedia() da página. */
let pendingSource = null; // { id, name, systemLoopback }

function createWindow() {
  const isWin = process.platform === 'win32';
  const win = new BrowserWindow({
    width: 1340,
    height: 840,
    // encolhe até o tamanho de um celular: dá para deixar num canto, ao lado do jogo
    minWidth: 380,
    minHeight: 520,
    show: false,
    backgroundColor: '#0A0C0B',
    title: 'Sintonia',
    icon: WINDOW_ICON,
    autoHideMenuBar: true,
    titleBarStyle: isWin || process.platform === 'darwin' ? 'hidden' : 'default',
    titleBarOverlay: isWin ? { color: '#0A0C0B', symbolColor: '#B5BEB6', height: 34 } : undefined,
    trafficLightPosition: { x: 14, y: 11 },
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: PRELOAD,
      additionalArguments: IS_STORE ? ['--sintonia-store'] : [],
      backgroundThrottling: false, // a chamada continua fluida com a janela minimizada
    },
  });

  overlay.resume();
  win.once('ready-to-show', () => win.show());

  // Links externos abrem no navegador; a janela do Elo nunca navega para fora.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    const allowed = DEV_URL ? url.startsWith(DEV_URL) : url.startsWith('elo://');
    if (!allowed) event.preventDefault();
  });

  win.on('focus', () => {
    win.flashFrame(false);
    overlay.onMainFocus();
  });
  win.on('blur', () => overlay.onMainFocus());
  // A janela da sobreposição (escondida) contaria como "janela aberta" e
  // seguraria o app vivo depois de fechar a principal.
  win.on('close', () => overlay.destroy());
  win.on('closed', () => {
    clearGlobalKeys();
    overlay.destroy();
    if (mainWindow === win) mainWindow = null;
  });

  win.loadURL(DEV_URL || 'elo://app/index.html');
  win.webContents.on('did-finish-load', () => {
    if (!pendingInvite) return;
    win.webContents.send('elo:open-invite', pendingInvite);
    pendingInvite = null;
  });

  // Autoteste visual: ELO_CAPTURE=arquivo.png tira um print depois de carregar.
  if (process.env.ELO_CAPTURE) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        const image = await win.webContents.capturePage();
        require('node:fs').writeFileSync(process.env.ELO_CAPTURE, image.toPNG());
        if (process.env.ELO_CAPTURE_QUIT) app.quit();
      }, Number(process.env.ELO_CAPTURE_DELAY || 2500));
    });
  }

  return win;
}

function serveInterface() {
  protocol.handle('elo', (request) => {
    const { pathname } = new URL(request.url);
    const rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(WEB_ROOT, rel));
    if (!file.startsWith(WEB_ROOT)) return new Response('proibido', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

function setupPermissions() {
  const s = session.defaultSession;
  const allowed = new Set([
    'media',
    'display-capture',
    'notifications',
    'clipboard-sanitized-write',
    'fullscreen',
    'speaker-selection',
  ]);
  s.setPermissionRequestHandler((_wc, permission, callback) => callback(allowed.has(permission)));
  s.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));

  // getDisplayMedia() da página cai aqui. A pessoa já escolheu a fonte no
  // seletor do Elo (elo:select-source), então só devolvemos ela, pelo id.
  // Não listar as janelas de novo: o Windows deixa de fora da lista quem demora
  // a responder, e jogo (Minecraft Java) às vezes engasga bem nessa hora. A
  // transmissão falhava calada.
  s.setDisplayMediaRequestHandler(
    (request, callback) => {
      try {
        const wanted = pendingSource;
        pendingSource = null;
        if (!wanted) return callback({});
        const loopback = wanted.systemLoopback && request.audioRequested && process.platform === 'win32';
        callback({ video: { id: wanted.id, name: wanted.name || 'Transmissão' }, audio: loopback ? 'loopback' : undefined });
      } catch (err) {
        console.error('[elo] display media', err);
        callback({});
      }
    },
    { useSystemPicker: false },
  );
}

function setupIpc() {
  ipcMain.handle('elo:capabilities', () => ({
    platform: process.platform,
    appAudio: isSupported(app),
    version: app.getVersion(),
    updates: app.isPackaged && process.platform === 'win32' && !IS_STORE,
    // O Spotify do PC aparece na lista de aparelhos com o nome do computador.
    hostname: os.hostname(),
  }));

  // a página só conta ao servidor "está por aqui" ou "saiu", para decidir se avisa no celular
  ipcMain.handle('elo:idle-seconds', () => powerMonitor.getSystemIdleTime());

  setupUpdater(() => mainWindow);
  overlay.attach();
  setupSpotifyAuth();

  ipcMain.handle('elo:get-sources', async () => {
    const own = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getMediaSourceId() : '';
    const sources = await desktopCapturer.getSources({
      types: ['window', 'screen'],
      thumbnailSize: { width: 480, height: 270 },
      fetchWindowIcons: true,
    });
    return sources
      .filter((src) => src.id !== own)
      .map((src) => ({
        id: src.id,
        name: src.name,
        kind: src.id.startsWith('screen:') ? 'screen' : 'window',
        thumbnail: src.thumbnail && !src.thumbnail.isEmpty() ? src.thumbnail.toDataURL() : null,
        icon: src.appIcon && !src.appIcon.isEmpty() ? src.appIcon.toDataURL() : null,
      }));
  });

  ipcMain.handle('elo:select-source', async (_e, { id, systemLoopback, name }) => {
    pendingSource = { id: String(id), name: String(name || '').slice(0, 200), systemLoopback: Boolean(systemLoopback) };
    // Só janela usa a captura do Windows que desenha a moldura amarela. Espera
    // um pouco a autorização para a primeira transmissão já sair sem ela.
    if (String(id).startsWith('window:')) {
      await Promise.race([requestBorderless(app), new Promise((r) => setTimeout(r, 1500))]);
    }
    return true;
  });

  ipcMain.handle('elo:app-audio-start', async (event, { sourceId, mode }) => {
    if (!isSupported(app)) return { ok: false, reason: 'unsupported' };
    // "app": só o processo dono da janela escolhida (o jogo).
    // "system": tudo que toca no PC, menos o próprio Elo e os filhos dele
    //           (é no processo de áudio filho que as vozes da chamada tocam).
    let target;
    const match = /^window:(\d+):/.exec(String(sourceId || ''));
    if (mode === 'app' && match) target = { hwnd: Number(match[1]), mode: 'include' };
    else target = { pid: process.pid, mode: 'exclude' };

    const sender = event.sender;
    try {
      const info = await appAudio.start(
        target,
        (chunk) => {
          if (!sender.isDestroyed()) sender.send('elo:app-audio-chunk', chunk);
        },
        (end) => {
          if (!sender.isDestroyed()) sender.send('elo:app-audio-ended', end);
        },
      );
      return { ok: true, ...info, mode: target.mode };
    } catch (err) {
      return { ok: false, reason: String(err && err.message ? err.message : err) };
    }
  });

  ipcMain.handle('elo:app-audio-stop', () => {
    appAudio.stop();
    return true;
  });

  // DJ: só o som do app do Spotify (e dos processos filhos dele).
  ipcMain.handle('elo:radio-audio-start', async (event) => {
    if (!isSupported(app)) return { ok: false, reason: 'unsupported' };
    const sender = event.sender;
    try {
      const info = await radioAudio.start(
        { processName: 'Spotify.exe', mode: 'include' },
        (chunk) => {
          if (!sender.isDestroyed()) sender.send('elo:radio-audio-chunk', chunk);
        },
        (end) => {
          if (!sender.isDestroyed()) sender.send('elo:radio-audio-ended', end);
        },
      );
      return { ok: true, ...info, mode: 'include' };
    } catch (err) {
      return { ok: false, reason: String(err && err.message ? err.message : err) };
    }
  });

  ipcMain.handle('elo:radio-audio-stop', () => {
    radioAudio.stop();
    return true;
  });

  ipcMain.handle('elo:store-updates', () => {
    if (IS_STORE) shell.openExternal('ms-windows-store://downloadsandupdates').catch(() => {});
  });

  // clicaram numa notificação: traz a janela para a frente, mesmo minimizada
  ipcMain.on('elo:show', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  ipcMain.on('elo:flash', () => {
    if (mainWindow && !mainWindow.isFocused()) mainWindow.flashFrame(true);
  });

  // Tema escolhido em Aparência: os botões nativos da janela (minimizar,
  // maximizar, fechar) e o fundo acompanham a barra de título.
  ipcMain.on('elo:theme-colors', (_e, colors) => {
    if (!mainWindow || !colors) return;
    const hex = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : null);
    const bar = hex(colors.bar);
    const symbol = hex(colors.symbol);
    if (!bar) return;
    mainWindow.setBackgroundColor(bar);
    if (process.platform === 'win32' && symbol) {
      try {
        mainWindow.setTitleBarOverlay({ color: bar, symbolColor: symbol, height: 34 });
      } catch {}
    }
  });
}

app.whenReady().then(() => {
  // Na Store quem dá a identidade (notificações, barra de tarefas) é o pacote.
  if (process.platform === 'win32' && !process.windowsStore) app.setAppUserModelId('dev.kayan.sintonia');
  serveInterface();
  setupPermissions();
  setupIpc();
  setupGlobalKeys(() => mainWindow);
  mainWindow = createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
  });
});

app.on('second-instance', (_event, argv) => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
  openInvite(inviteFrom(argv));
});

app.on('before-quit', () => {
  overlay.destroy();
  appAudio.stop();
  radioAudio.stop();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
