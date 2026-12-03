// Duas edições do mesmo app: a instalada pelo Sintonia-Setup.exe e a da
// Microsoft Store (pacote MSIX, assinado e atualizado pela Microsoft).
const { app } = require('electron');

/** `ELO_STORE=1 npm run dev` mostra a edição da Store sem empacotar. */
const IS_STORE = Boolean(process.windowsStore) || (!app.isPackaged && process.env.ELO_STORE === '1');

module.exports = { IS_STORE };
