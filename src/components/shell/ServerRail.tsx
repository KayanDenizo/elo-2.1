import { Plus, SignIn } from '@phosphor-icons/react';
import { useShallow } from 'zustand/react/shallow';
import type { ID } from '../../../shared/protocol.ts';
import { useTilt } from '../../lib/hooks.ts';
import { channelsOf, goHome, isUnread, openMenu, openModal, openServer, useStore } from '../../lib/store.ts';
import { useVoice } from '../../lib/voice/engine.ts';
import { ServerIcon } from '../ui/index.tsx';

export function EloMark({ size = 26 }: { size?: number }) {
  // Dois elos: o âmbar passa por cima do de papel à esquerda e por baixo à direita.
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect x="13" y="10" width="16" height="12" rx="6" stroke="var(--paper-1)" strokeWidth="3" />
      <rect x="3" y="10" width="16" height="12" rx="6" stroke="var(--amber)" strokeWidth="3" />
      <path d="M23 10.1a6 6 0 0 1 4.6 4.4" stroke="var(--ink-0)" strokeWidth="5.5" />
      <path d="M23 10a6 6 0 0 1 6 6" stroke="var(--paper-1)" strokeWidth="3" />
    </svg>
  );
}

export function ServerRail() {
  const order = useStore((s) => s.serverOrder);
  const isHome = useStore((s) => s.view.kind === 'home');

  return (
    <nav className="rail" aria-label="Servidores">
      <button className={`rail-item rail-home${isHome ? ' is-active' : ''}`} onClick={goHome} data-tip="Início" data-tip-side="right">
        <span className="rail-pip" />
        <span className="rail-home-tile">
          <EloMark />
        </span>
      </button>
      <div className="rail-sep" />
      <div className="rail-list">
        {order.map((id) => (
          <RailServer key={id} id={id} />
        ))}
        <button className="rail-item rail-action" onClick={() => openModal({ kind: 'create-server' })} data-tip="Criar servidor" data-tip-side="right">
          <span className="rail-action-tile">
            <Plus size={20} weight="bold" />
          </span>
        </button>
        <button className="rail-item rail-action" onClick={() => openModal({ kind: 'join-server' })} data-tip="Entrar com convite" data-tip-side="right">
          <span className="rail-action-tile">
            <SignIn size={20} weight="bold" />
          </span>
        </button>
      </div>
    </nav>
  );
}

function RailServer({ id }: { id: ID }) {
  const server = useStore((s) => s.servers[id]);
  const active = useStore((s) => s.view.kind === 'server' && s.view.serverId === id);
  const unread = useStore(useShallow((s) => channelsOf(s, id).some((c) => isUnread(s, c))));
  const voiceCount = useStore((s) => Object.values(s.voice).filter((v) => v.serverId === id).length);
  const inVoiceHere = useVoice((s) => s.serverId === id);
  const tilt = useTilt<HTMLButtonElement>(18);
  if (!server) return null;

  return (
    <button
      ref={tilt.ref}
      onPointerMove={tilt.onPointerMove}
      onPointerLeave={tilt.onPointerLeave}
      className={`rail-item rail-server${active ? ' is-active' : ''}${unread ? ' is-unread' : ''}`}
      onClick={() => openServer(id)}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu({ x: e.clientX, y: e.clientY, kind: 'server', id });
      }}
      data-tip={server.name}
      data-tip-side="right"
      aria-label={server.name + (unread ? ', mensagens novas' : '')}
      aria-current={active ? 'page' : undefined}
    >
      <span className="rail-pip" />
      <span className="rail-tilt">
        <ServerIcon server={server} size={48} />
        <span className="rail-glare" />
      </span>
      {voiceCount > 0 && (
        <span className={`rail-voice${inVoiceHere ? ' is-mine' : ''}`} aria-label={`${voiceCount} em voz`}>
          {voiceCount}
        </span>
      )}
    </button>
  );
}
