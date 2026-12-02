// Entrada da janela da sobreposição no jogo. Página separada e leve: não
// carrega o app inteiro, só o avatar, o balão de fala e o que chega por IPC.
import '@fontsource-variable/archivo/wdth.css';
import '../styles/tokens.css';
import '../styles/ui.css';
import '../styles/overlay.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { OverlayApp } from './Overlay.tsx';

createRoot(document.getElementById('overlay')!).render(
  <StrictMode>
    <OverlayApp />
  </StrictMode>,
);
