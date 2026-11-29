import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { deleteMessage, kickMember, leaveServer, setMemberRole } from '../../lib/actions.ts';
import { settings, useSettings } from '../../lib/settings.ts';
import { get, markRead, openMenu, openModal, toast, useStore, channelsOf } from '../../lib/store.ts';
import { useVoice } from '../../lib/voice/engine.ts';
import { Slider } from '../ui/index.tsx';

export function ContextMenu() {
  const menu = useStore((s) => s.menu);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setPos({
      x: Math.min(menu.x, window.innerWidth - r.width - 8),
      y: Math.min(menu.y, window.innerHeight - r.height - 8),
    });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof PointerEvent && ref.current?.contains(e.target as Node)) return;
      openMenu(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && openMenu(null);
    window.addEventListener('pointerdown', close);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  if (!menu) return null;
  const done = () => openMenu(null);

  return (
    <div ref={ref} className="menu" role="menu" style={{ left: pos.x || menu.x, top: pos.y || menu.y }} onContextMenu={(e) => e.preventDefault()}>
      {menu.kind === 'user' && <UserMenu userId={menu.id} serverId={menu.serverId} done={done} />}
      {menu.kind === 'message' && <MessageMenu messageId={menu.id} done={done} />}
      {menu.kind === 'channel' && <ChannelMenu channelId={menu.id} done={done} />}
      {menu.kind === 'server' && <ServerMenu serverId={menu.id} done={done} />}
    </div>
  );
}

function Item({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button role="menuitem" className={`menu-item${danger ? ' is-danger' : ''}`} onClick={onClick}>
      {children}
    </button>
  );
}

function UserMenu({ userId, serverId, done }: { userId: string; serverId?: string; done: () => void }) {
  const user = useStore((s) => s.users[userId]);
  const me = useStore((s) => s.me);
  const myRole = useStore((s) => (serverId ? s.servers[serverId]?.role : undefined));
  const target = useStore((s) => (serverId ? s.members[serverId]?.[userId] : undefined));
  const volume = useSettings((s) => s.userVolumes[userId] ?? 1);
  const muted = useSettings((s) => Boolean(s.locallyMuted[userId]));
  const inMyVoice = useVoice((s) => Object.values(s.remote).some((r) => r.userId === userId));
  const isMe = me?.id === userId;
  if (!user) return null;

  const setVolume = (v: number) => settings().set({ userVolumes: { ...settings().userVolumes, [userId]: v } });
  const toggleMute = () => settings().set({ locallyMuted: { ...settings().locallyMuted, [userId]: !muted } });

  return (
    <>
      <Item onClick={() => (done(), openModal({ kind: 'profile', userId }))}>Ver perfil</Item>
      {!isMe && inMyVoice && (
        <>
          <div className="menu-sep" />
          <div className="menu-block">
            <span className="label">volume de {user.displayName}</span>
            <Slider label={`Volume de ${user.displayName}`} value={volume} onChange={setVolume} />
          </div>
          <Item onClick={toggleMute}>{muted ? 'Voltar a ouvir' : 'Silenciar só para mim'}</Item>
        </>
      )}
      <div className="menu-sep" />
      <Item
        onClick={() => {
          navigator.clipboard.writeText(user.username);
          toast('Nome de usuário copiado.', 'ok');
          done();
        }}
      >
        Copiar @{user.username}
      </Item>
      {serverId && target && !isMe && myRole === 'owner' && target.role !== 'owner' && (
        <Item
          onClick={() => {
            setMemberRole(serverId, userId, target.role === 'admin' ? 'member' : 'admin').catch((e) => toast(e.message, 'error'));
            done();
          }}
        >
          {target.role === 'admin' ? 'Tirar admin' : 'Tornar admin'}
        </Item>
      )}
      {serverId && target && !isMe && target.role !== 'owner' && (myRole === 'owner' || (myRole === 'admin' && target.role === 'member')) && (
        <Item
          danger
          onClick={() => {
            done();
            openModal({
              kind: 'confirm',
              title: `Remover ${user.displayName}?`,
              body: 'A pessoa sai do servidor. Ela pode voltar com outro convite.',
              confirm: 'Remover',
              danger: true,
              onConfirm: () => kickMember(serverId, userId),
            });
          }}
        >
          Remover do servidor
        </Item>
      )}
    </>
  );
}

function MessageMenu({ messageId, done }: { messageId: string; done: () => void }) {
  const s = get();
  const msg = Object.values(s.history)
    .flatMap((h) => h.items)
    .find((m) => m.id === messageId);
  if (!msg) return null;
  const ch = s.channels[msg.channelId];
  const canDelete = msg.authorId === s.me?.id || (ch && s.servers[ch.serverId]?.role !== 'member');
  return (
    <>
      <Item
        onClick={() => {
          navigator.clipboard.writeText(msg.content);
          toast('Texto copiado.', 'ok');
          done();
        }}
      >
        Copiar texto
      </Item>
      {canDelete && (
        <Item
          danger
          onClick={() => {
            done();
            deleteMessage(msg.id).catch((e) => toast(e.message, 'error'));
          }}
        >
          Apagar mensagem
        </Item>
      )}
    </>
  );
}

function ChannelMenu({ channelId, done }: { channelId: string; done: () => void }) {
  const ch = useStore((s) => s.channels[channelId]);
  const role = useStore((s) => (ch ? s.servers[ch.serverId]?.role : undefined));
  if (!ch) return null;
  return (
    <>
      {ch.type === 'text' && <Item onClick={() => (markRead(ch.id), done())}>Marcar como lido</Item>}
      {role !== 'member' && (
        <>
          <Item onClick={() => (done(), openModal({ kind: 'edit-channel', channelId }))}>Editar canal</Item>
          <Item onClick={() => (done(), openModal({ kind: 'create-channel', serverId: ch.serverId, type: ch.type }))}>Criar canal parecido</Item>
        </>
      )}
    </>
  );
}

function ServerMenu({ serverId, done }: { serverId: string; done: () => void }) {
  const server = useStore((s) => s.servers[serverId]);
  if (!server) return null;
  const admin = server.role !== 'member';
  return (
    <>
      <Item onClick={() => (done(), openModal({ kind: 'invite', serverId }))}>Convidar pessoas</Item>
      <Item
        onClick={() => {
          for (const c of channelsOf(get(), serverId)) markRead(c.id);
          done();
        }}
      >
        Marcar tudo como lido
      </Item>
      {admin && (
        <>
          <div className="menu-sep" />
          <Item onClick={() => (done(), openModal({ kind: 'create-channel', serverId, type: 'text' }))}>Criar canal</Item>
          <Item onClick={() => (done(), openModal({ kind: 'server-settings', serverId }))}>Configurações do servidor</Item>
          <Item onClick={() => (done(), openModal({ kind: 'server-settings', serverId, tab: 'members' }))}>Membros e papéis</Item>
        </>
      )}
      {server.role !== 'owner' && (
        <>
          <div className="menu-sep" />
          <Item
            danger
            onClick={() => {
              done();
              openModal({
                kind: 'confirm',
                title: `Sair de ${server.name}?`,
                body: 'Para voltar, você vai precisar de um convite novo.',
                confirm: 'Sair do servidor',
                danger: true,
                onConfirm: () => leaveServer(serverId),
              });
            }}
          >
            Sair do servidor
          </Item>
        </>
      )}
    </>
  );
}
