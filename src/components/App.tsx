import { ArrowCircleUp, CheckCircle, Info, WarningCircle } from '@phosphor-icons/react';
import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { downloadUpdate, installUpdate, useUpdate } from '../lib/updates.ts';
import { UpdateNotice } from './shell/UpdateNotice.tsx';
import { NewsButton, WhatsNewGate } from './shell/WhatsNew.tsx';
import { beforeEscape, escapeChat } from '../lib/leaveChat.ts';
import { useSettings } from '../lib/settings.ts';
import { get, openChannel, channelsOf, dismissToast, setState, useStore } from '../lib/store.ts';
import { useVoice, voice } from '../lib/voice/engine.ts';
import { AuthScreen } from './auth/AuthScreen.tsx';
import { FxLayer, Portal } from './fx/Portal.tsx';
import { Lightbox } from './chat/Attachments.tsx';
import { ContextMenu } from './menus/ContextMenu.tsx';
import { Modals } from './modals/Modals.tsx';
import { TermsGate } from './safety/TermsGate.tsx';
import { SettingsScreen } from './settings/SettingsScreen.tsx';
import { AppShell } from './shell/AppShell.tsx';
import { RpsLayer } from './voice/Rps.tsx';
import { ChessLayer } from './voice/Chess.tsx';
import { CallLayer } from './dm/Call.tsx';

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
          <Lightbox />
          <SettingsScreen />
          <TermsGate />
          <WhatsNewGate />
          <RpsLayer />
          <ChessLayer />
          <CallLayer />
        </>
      )}
      {window.eloDesktop && <UpdateNotice />}
      <Toasts />
      <FxLayer />
    </>
  );
}

function TitleBar() {
  const label = useStore((s) => {
    if (!s.me) return '';
    if (s.view.kind === 'home') return 'Início';
    if (s.view.kind === 'dm') {
      const t = s.dms[s.view.threadId];
      return `Mensagens diretas  /  ${t ? (s.users[t.userId]?.displayName ?? '') : ''}`;
    }
    const server = s.servers[s.view.serverId];
    const ch = s.view.channelId ? s.channels[s.view.channelId] : null;
    return [server?.name, ch ? (ch.type !== 'voice' ? `#${ch.name}` : ch.name) : null].filter(Boolean).join('  /  ');
  });
  const connection = useStore((s) => s.connection);
  const live = useVoice((s) => s.streaming);
  const signedIn = useStore((s) => Boolean(s.token && s.me));
  return (
    <div className={`titlebar is-${window.eloDesktop?.platform}`}>
      <span className="titlebar-mark">sintonia</span>
      <span className="titlebar-where">{label}</span>
      {connection === 'reconnecting' && <span className="titlebar-flag label">reconectando…</span>}
      <span className="titlebar-right">
        <UpdatePill />
        {signedIn && <NewsButton size={16} />}
        {live && <span className="titlebar-live label">no ar</span>}
      </span>
    </div>
  );
}

/** "Atualizar para 3.2.0" → barra de download → "Reiniciar e atualizar". */
function UpdatePill() {
  const { status, latest, percent } = useUpdate(useShallow((s) => ({ status: s.status, latest: s.latest, percent: s.percent })));
  if (status === 'available') {
    return (
      <button className="update-pill" onClick={downloadUpdate} title="Baixa a versão nova e reinicia a Sintonia">
        <ArrowCircleUp size={15} weight="fill" />
        Atualizar para {latest}
      </button>
    );
  }
  if (status === 'downloading') {
    return (
      <span className="update-pill is-busy" style={{ '--p': `${percent}%` } as React.CSSProperties} role="progressbar" aria-valuenow={percent}>
        <span className="update-pill-fill" />
        Baixando… {percent}%
      </span>
    );
  }
  if (status === 'ready') {
    return (
      <button className="update-pill is-ready" onClick={installUpdate}>
        <ArrowCircleUp size={15} weight="fill" />
        Reiniciar e atualizar
      </button>
    );
  }
  return null;
}

/** Enquanto o WebSocket entrega o estado inicial: um portal se abrindo. */
function Tuning() {
  return (
    <div className="tuning">
      <Portal size={132} className="tuning-portal" />
      <p className="label">abrindo portal…</p>
    </div>
  );
}

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast is-${t.kind}${t.leaving ? ' is-leaving' : ''}`} onClick={() => dismissToast(t.id)}>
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
      } else if (e.key === 'Escape' && !mod && !e.altKey && !e.shiftKey && !e.isComposing) {
        if (escapeChat(e)) e.preventDefault();
      } else if (mod && e.key === ',') {
        e.preventDefault();
        setState({ settingsOpen: 'account' });
      } else if (e.altKey && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const s = get();
        if (s.view.kind !== 'server') return;
        const list = channelsOf(s, s.view.serverId).filter((c) => c.type !== 'voice');
        const idx = list.findIndex((c) => c.id === (s.view.kind === 'server' ? s.view.channelId : null));
        const next = list[(idx + (e.key === 'ArrowUp' ? -1 : 1) + list.length) % list.length];
        if (next) {
          e.preventDefault();
          openChannel(next.id);
        }
      }
    };
    const early = (e: KeyboardEvent) => e.key === 'Escape' && beforeEscape();
    window.addEventListener('keydown', early, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', early, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [enabled]);
}
