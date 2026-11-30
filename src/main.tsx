import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/martian-mono/wdth.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/ui.css';
import './styles/auth.css';
import './styles/shell.css';
import './styles/chat.css';
import './styles/voice.css';
import './styles/settings.css';
import './styles/radio.css';
import './styles/fx.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './components/App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { bootSession } from './lib/actions.ts';
import { startFx } from './lib/fx.ts';
import { startNotifications } from './lib/notify.ts';
import { startDj } from './lib/radioDj.ts';
import { startSpotifySync } from './lib/spotify.ts';
import { startUpdates } from './lib/updates.ts';

if (!window.eloDesktop) document.documentElement.style.setProperty('--titlebar', '0px');
document.documentElement.dataset.platform = window.eloDesktop?.platform || 'web';

bootSession();
startNotifications();
startUpdates();
startSpotifySync();
startDj();
startFx();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
