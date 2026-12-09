// Configuração do electron-builder para o pacote da Microsoft Store (MSIX).
// Parte da configuração do instalador (package.json) e troca só o que muda.
//
// A identidade (store/identity.json) vem do Partner Center, em "Identidade do
// produto". Não é segredo: ela aparece dentro de qualquer pacote publicado.
// O pacote sai SEM assinatura de propósito — quem assina é a Microsoft.

const { readFileSync } = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const base = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).build;
const identity = JSON.parse(readFileSync(path.join(__dirname, 'identity.json'), 'utf8'));

const TEST = process.env.STORE_TEST === '1';
const id = TEST
  ? { identityName: 'Sintonia.Teste', publisher: 'CN=SintoniaTeste', publisherDisplayName: 'Teste', displayName: 'Sintonia Teste' }
  : identity;

module.exports = {
  ...base,
  // Vira a descrição do pacote no Windows.
  extraMetadata: { description: 'Voz, texto e transmissão de tela para o seu grupo.' },
  directories: { ...base.directories, output: 'release/store', buildResources: 'store' },
  // Só os executáveis: o plano B pelo PowerShell não existe na edição da Store.
  extraResources: [{ from: 'native/bin', to: 'native', filter: ['*.exe'] }],
  win: { ...base.win, target: [{ target: 'appx', arch: ['x64'] }] },
  nsis: undefined,
  publish: null,
  appx: {
    identityName: id.identityName,
    publisher: id.publisher,
    publisherDisplayName: id.publisherDisplayName,
    displayName: id.displayName,
    applicationId: 'Sintonia',
    backgroundColor: 'transparent',
    languages: ['pt-BR'],
    // Captura de áudio por programa existe a partir do Windows 10 2004.
    minVersion: '10.0.19041.0',
    maxVersionTested: '10.0.26100.0',
    // Sem graphicsCaptureWithoutBorder (transmitir sem a moldura amarela): com
    // ela, a validação do envio no Partner Center ficou "Running" para sempre
    // (2026-12-05). Na Store a moldura continua.
    capabilities: ['runFullTrust', 'internetClient', 'privateNetworkClientServer', 'microphone', 'webcam'],
    artifactName: TEST ? 'Sintonia-Store-TESTE-${version}.${ext}' : 'Sintonia-Store-${version}.${ext}',
  },
};
