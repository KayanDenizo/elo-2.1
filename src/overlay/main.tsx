// Entrada da janela da sobreposição no jogo. Página separada e leve: não
// carrega o app inteiro, só o avatar, o balão de fala e o que chega por IPC.
import '@fontsource-variable/archivo/wdth.css';
import '../styles/tokens.css';
import '../styles/ui.css';
import '../styles/overlay.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { startTheme } from '../lib/theme.ts';
import { OverlayApp } from './Overlay.tsx';

// mesmo tema da janela principal (e muda junto quando ela salva)
startTheme({ otherWindows: true });

createRoot(document.getElementById('overlay')!).render(
  <StrictMode>
    <OverlayApp />
  </StrictMode>,
);
