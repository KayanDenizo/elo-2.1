import { ArrowRight, Plus, SignIn, SpeakerHigh } from '@phosphor-icons/react';
import { useShallow } from 'zustand/react/shallow';
import type { ID } from '../../../shared/protocol.ts';
import { greeting, plural } from '../../lib/format.ts';
import { useTilt } from '../../lib/hooks.ts';
import { useSettings } from '../../lib/settings.ts';
import { openModal, openServer, useStore } from '../../lib/store.ts';
import { RadioScene } from '../auth/LazyRadioScene.tsx';
import { HeadNews } from '../shell/WhatsNew.tsx';
import { BotFace } from '../voice/BotFace.tsx';
import { Avatar, ServerIcon } from '../ui/index.tsx';

export function HomeView() {
  const me = useStore((s) => s.me);
  const order = useStore((s) => s.serverOrder);
  const scene3d = useSettings((s) => s.scene3d);
  const reduceMotion = useSettings((s) => s.reduceMotion);

  return (
    <div className="home">
      <header className="home-hero">
        {scene3d && <RadioScene className="home-scene" animate={!reduceMotion} />}
        <span className="home-news">
          <HeadNews />
        </span>
        <p className="label">início</p>
        <h1 className="display">{greeting(me?.displayName ?? '')}</h1>
        <p className="home-sub">
          {order.length === 0
            ? 'Você ainda não está em nenhum servidor. Crie o do seu grupo ou entre com um convite.'
            : 'Escolha um servidor, ou veja quem está em voz agora na coluna ao lado.'}
        </p>
        <div className="home-actions">
          <TiltCard i={0} onClick={() => openModal({ kind: 'create-server' })} accent="var(--brand)">
            <Plus size={22} weight="bold" />
            <span>
              <strong>Criar servidor</strong>
              <small>Um lugar para o seu grupo, com canais de texto e voz.</small>
            </span>
            <ArrowRight size={18} weight="bold" className="tilt-arrow" />
          </TiltCard>
          <TiltCard i={1} onClick={() => openModal({ kind: 'join-server' })} accent="var(--phosphor)">
            <SignIn size={22} weight="bold" />
            <span>
              <strong>Entrar com convite</strong>
              <small>Alguém te mandou um código de 8 letras.</small>
            </span>
            <ArrowRight size={18} weight="bold" className="tilt-arrow" />
          </TiltCard>
          <TiltCard i={2} onClick={() => openModal({ kind: 'chess' })} accent="var(--idle)">
            <BotFace level="medium" size={30} />
            <span>
              <strong>Xadrez com o robô</strong>
              <small>Jogue enquanto ninguém chega, ou reveja suas partidas.</small>
            </span>
            <ArrowRight size={18} weight="bold" className="tilt-arrow" />
          </TiltCard>
        </div>
      </header>

      {order.length > 0 && (
        <section className="home-servers">
          <h2 className="label">seus servidores</h2>
          <div className="server-cards">
            {order.map((id, i) => (
              <ServerCard key={id} id={id} i={i + 2} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function TiltCard({ children, onClick, accent, i }: { children: React.ReactNode; onClick: () => void; accent: string; i: number }) {
  const tilt = useTilt<HTMLButtonElement>(8);
  return (
    <button
      ref={tilt.ref}
      onPointerMove={tilt.onPointerMove}
      onPointerLeave={tilt.onPointerLeave}
      className="tilt-card"
      style={{ '--card-accent': accent, '--i': i } as React.CSSProperties}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function ServerCard({ id, i }: { id: ID; i: number }) {
  const server = useStore((s) => s.servers[id]);
  // Seletores separados: um objeto com array dentro seria "novo" a cada leitura
  // e o React entraria em loop de renderização.
  const total = useStore((s) => Object.keys(s.members[id] ?? {}).length);
  const online = useStore((s) => Object.keys(s.members[id] ?? {}).filter((u) => (s.presence[u] ?? 'offline') !== 'offline').length);
  const inVoice = useStore(useShallow((s) => Object.values(s.voice).filter((v) => v.serverId === id).map((v) => v.userId)));
  const users = useStore((s) => s.users);
  const tilt = useTilt<HTMLButtonElement>(10);
  if (!server) return null;
  return (
    <button
      ref={tilt.ref}
      onPointerMove={tilt.onPointerMove}
      onPointerLeave={tilt.onPointerLeave}
      className="server-card"
      style={{ '--card-accent': server.accent, '--i': Math.min(i, 12) } as React.CSSProperties}
      onClick={() => openServer(id)}
    >
      <ServerIcon server={server} size={52} />
      <span className="server-card-text">
        <strong>{server.name}</strong>
        <small>
          <i className="status-dot status-online is-inline" /> {online} no ar · {plural(total, 'membro', 'membros')}
        </small>
      </span>
      {inVoice.length > 0 && (
        <span className="server-card-voice">
          <SpeakerHigh size={14} weight="fill" />
          <span className="avatar-stack">
            {inVoice.slice(0, 4).map((uid) => (
              <Avatar key={uid} user={users[uid]} size={22} ring="var(--ink-3)" />
            ))}
          </span>
        </span>
      )}
    </button>
  );
}
