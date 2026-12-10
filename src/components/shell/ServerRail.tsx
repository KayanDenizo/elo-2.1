import { Plus, SignIn } from '@phosphor-icons/react';
import { useShallow } from 'zustand/react/shallow';
import type { ID } from '../../../shared/protocol.ts';
import { useTilt } from '../../lib/hooks.ts';
import { channelsOf, dmList, goHome, isDmUnread, isUnread, openMenu, openModal, openServer, serverPingCount, useStore } from '../../lib/store.ts';
import { useVoice } from '../../lib/voice/engine.ts';
import { ServerIcon } from '../ui/index.tsx';

/** Marca da Sintonia: a janela do dial de rádio com a agulha verde-portal "sintonizada". */
export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" className="brand-mark">
      <rect x="3" y="9.5" width="26" height="13" rx="6.5" stroke="var(--paper-1)" strokeWidth="2.6" />
      <path d="M8.5 14v4M12.5 14.75v2.5M16.5 14v4M24 14.75v2.5" stroke="var(--paper-3)" strokeWidth="1.6" strokeLinecap="round" />
      <path className="brand-needle" d="M20 5.5v21" stroke="var(--brand)" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function ServerRail() {
  const order = useStore((s) => s.serverOrder);
  const isHome = useStore((s) => s.view.kind === 'home' || s.view.kind === 'dm');
  // Conversas privadas com mensagem nova: contador no botão do Início.
  const dmUnread = useStore((s) => dmList(s).filter((t) => !(s.view.kind === 'dm' && s.view.threadId === t.id) && isDmUnread(s, t)).length);

  return (
    <nav className="rail" aria-label="Servidores">
      <button className={`rail-item rail-home${isHome ? ' is-active' : ''}`} onClick={goHome} data-tip="Início" data-tip-side="right" aria-label="Início" aria-current={isHome ? 'page' : undefined}>
        <span className="rail-pip" />
        <span className="rail-home-tile">
          <BrandMark />
        </span>
        {dmUnread > 0 && (
          <span className="rail-badge mono" aria-label={`${dmUnread} conversas com mensagem nova`}>
            {dmUnread > 9 ? '9+' : dmUnread}
          </span>
        )}
      </button>
      <div className="rail-sep" />
      <div className="rail-list">
        {order.map((id) => (
          <RailServer key={id} id={id} />
        ))}
        <button className="rail-item rail-action" onClick={() => openModal({ kind: 'create-server' })} data-tip="Criar servidor" data-tip-side="right" aria-label="Criar servidor">
          <span className="rail-action-tile">
            <Plus size={20} weight="bold" />
          </span>
        </button>
        <button className="rail-item rail-action" onClick={() => openModal({ kind: 'join-server' })} data-tip="Entrar com convite" data-tip-side="right" aria-label="Entrar com convite">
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
  const pings = useStore((s) => serverPingCount(s, id));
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
      aria-label={server.name + (pings ? `, te chamaram ${pings} ${pings === 1 ? 'vez' : 'vezes'}` : unread ? ', mensagens novas' : '')}
      aria-current={active ? 'page' : undefined}
    >
      <span className="rail-pip" />
      <span className="rail-tilt">
        <ServerIcon server={server} size={48} />
        <span className="rail-glare" />
      </span>
      {pings > 0 && (
        <span className="rail-ping mono" aria-hidden="true">
          @{pings > 9 ? '9+' : pings}
        </span>
      )}
      {voiceCount > 0 && (
        <span className={`rail-voice${inVoiceHere ? ' is-mine' : ''}`} aria-label={`${voiceCount} em voz`}>
          {voiceCount}
        </span>
      )}
    </button>
  );
}
