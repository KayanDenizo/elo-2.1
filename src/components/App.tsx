import { CheckCircle, Info, WarningCircle } from '@phosphor-icons/react';
import { useEffect } from 'react';
import { useSettings } from '../lib/settings.ts';
import { get, openChannel, channelsOf, setState, useStore } from '../lib/store.ts';
import { useVoice, voice } from '../lib/voice/engine.ts';
import { AuthScreen } from './auth/AuthScreen.tsx';
import { ContextMenu } from './menus/ContextMenu.tsx';
import { Modals } from './modals/Modals.tsx';
import { SettingsScreen } from './settings/SettingsScreen.tsx';
import { AppShell } from './shell/AppShell.tsx';

export function App() {
  const token = useStore((s) => s.token);
  const me = useStore((s) => s.me);
  const connection = useStore((s) => s.connection);
  const reduceMotion = useSettings((s) => s.reduceMotion);

  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', reduceMotion);
  }, [reduceMotion]);

  useGlobalShortcuts(Boolean(token && me));

  return (
    <>
      {window.eloDesktop && <TitleBar />}
      {!token ? <AuthScreen /> : !me || connection === 'connecting' ? <Tuning /> : <AppShell />}
      {token && me && (
        <>
          <Modals />
          <ContextMenu />
          <SettingsScreen />
        </>
      )}
      <Toasts />
    </>
  );
}

function TitleBar() {
  const label = useStore((s) => {
    if (!s.me) return '';
    if (s.view.kind === 'home') return 'Início';
    const server = s.servers[s.view.serverId];
    const ch = s.view.channelId ? s.channels[s.view.channelId] : null;
    return [server?.name, ch ? (ch.type === 'text' ? `#${ch.name}` : ch.name) : null].filter(Boolean).join('  /  ');
  });
  const connection = useStore((s) => s.connection);
  const live = useVoice((s) => s.streaming);
  return (
    <div className={`titlebar is-${window.eloDesktop?.platform}`}>
      <span className="titlebar-mark">elo</span>
      <span className="titlebar-where">{label}</span>
      {connection === 'reconnecting' && <span className="titlebar-flag label">reconectando…</span>}
      {live && <span className="titlebar-live label">no ar</span>}
    </div>
  );
}

/** Tela de "sintonizando" enquanto o WebSocket entrega o estado inicial. */
function Tuning() {
  return (
    <div className="tuning">
      <div className="tuning-bars" aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => (
          <i key={i} style={{ animationDelay: `${i * 90}ms` }} />
        ))}
      </div>
      <p className="label">sintonizando</p>
    </div>
  );
}

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast is-${t.kind}`}>
          {t.kind === 'error' ? (
            <WarningCircle size={18} weight="fill" color="var(--signal)" />
          ) : t.kind === 'ok' ? (
            <CheckCircle size={18} weight="fill" color="var(--phosphor)" />
          ) : (
            <Info size={18} weight="fill" color="var(--paper-3)" />
          )}
          {t.text}
        </div>
      ))}
    </div>
  );
}

function useGlobalShortcuts(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const v = useVoice.getState();
      if (mod && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        voice.setMuted(!v.muted);
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        voice.setDeafened(!v.deafened);
      } else if (mod && e.key === ',') {
        e.preventDefault();
        setState({ settingsOpen: 'account' });
      } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const s = get();
        if (s.view.kind !== 'server') return;
        const list = channelsOf(s, s.view.serverId).filter((c) => c.type === 'text');
        const idx = list.findIndex((c) => c.id === (s.view.kind === 'server' ? s.view.channelId : null));
        const next = list[(idx + (e.key === 'ArrowUp' ? -1 : 1) + list.length) % list.length];
        if (next) {
          e.preventDefault();
          openChannel(next.id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
