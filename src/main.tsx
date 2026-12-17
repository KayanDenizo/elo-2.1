import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/martian-mono/wdth.css';
import '@fontsource-variable/eb-garamond/wght.css';
import '@fontsource-variable/eb-garamond/wght-italic.css';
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
import './styles/social.css';
import './styles/voicefx.css';
import './styles/safety.css';
import './styles/rps.css';
import './styles/theme.css';
import './styles/chess.css';
import './styles/tasks.css';
import './styles/roles.css';
import './styles/media.css';
import './styles/picker.css';
import './styles/call.css';
import './styles/reply.css';
import './styles/commands.css';
import './styles/snake.css';
import './styles/chess-room.css';
import './styles/academy.css';
import './styles/mate-edit.css';
import './styles/board.css';
import './styles/privacy.css';
import './styles/profile-card.css';
import './styles/sounds.css';
import './styles/search.css';
import './styles/voice-note.css';
import './styles/poll.css';
import './styles/rpg.css';
import './styles/curtain.css';
import './styles/phone.css';
import { startDevice } from './lib/device.ts';
import { startBack } from './lib/back.ts';
import { startTouch } from './lib/touch.ts';
import { startShortcuts } from './lib/shortcuts.ts';
import { watchShift } from './lib/shiftHeld.ts';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './components/App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { bootSession } from './lib/actions.ts';
import { startCalls } from './lib/calls.ts';
import { startFx } from './lib/fx.ts';
import { startNotifications } from './lib/notify.ts';
import { startOverlayBridge } from './lib/overlay.ts';
import { startDj } from './lib/radioDj.ts';
import { startRps } from './lib/rps.ts';
import { watchChessRole } from './lib/academy.ts';
import { startChess } from './lib/chess.ts';
import { startSnake } from './lib/snake.ts';
import { startBoard } from './lib/board.ts';
import { startSpotifySync } from './lib/spotify.ts';
import { startTheme } from './lib/theme.ts';
import { startA11y } from './lib/a11y.ts';
import { startUpdates } from './lib/updates.ts';
import { startAwake } from './lib/awake.ts';
import { startInstall } from './lib/install.ts';
import { startPush } from './lib/push.ts';
import { startInviteOpen } from './lib/inviteOpen.ts';
import { startSoundboard } from './lib/serverSounds.ts';

if (!window.eloDesktop) document.documentElement.style.setProperty('--titlebar', '0px');
document.documentElement.dataset.platform = window.eloDesktop?.platform || 'web';

// Só no modo de desenvolvimento: ganchos para medir a IA de ruído pelo DevTools.
if (import.meta.env.DEV) {
  import('./lib/voice/denoise.ts').then((m) => ((window as any).__eloDev = { denoiseOffline: m.denoiseOffline }));
}

startDevice();
startTheme();
startA11y();
startBack();
startTouch();
startInstall();
startPush();
bootSession();
startInviteOpen();
startSoundboard();
startNotifications();
startCalls();
watchShift();
startShortcuts();
startOverlayBridge();
startUpdates();
startSpotifySync();
startDj();
startFx();
startRps();
startChess();
watchChessRole();
startSnake();
startBoard();
startAwake();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
