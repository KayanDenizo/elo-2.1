import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Check, LockSimple } from '@phosphor-icons/react';
import { useShallow } from 'zustand/react/shallow';
import { byHierarchy, decodeRoleMentions } from '../../../shared/perms.ts';
import { canEditRole, canI, isAbove, roleMemberIds } from '../../lib/perms.ts';
import { askDeleteChannel, channelToTasks, deleteMessage, kickMember, leaveServer, setMemberHasRole, startDm, togglePin } from '../../lib/actions.ts';
import { askBlock, setBlocked } from '../../lib/safety.ts';
import { challenge, myRpsGame, rpsSeats } from '../../lib/rps.ts';
import { challengeChess, myChessGame } from '../../lib/chess.ts';
import { settings, useSettings } from '../../lib/settings.ts';
import { usePresence } from '../../lib/motion.ts';
import { callUser } from '../../lib/calls.ts';
import { callThread, get, markRead, nameOf, openMenu, openModal, setState, toast, useStore, channelsOf } from '../../lib/store.ts';
import { startReply } from '../chat/Reply.tsx';
import { useVoice } from '../../lib/voice/engine.ts';
import { Avatar, UserVolumeSlider } from '../ui/index.tsx';

export function ContextMenu() {
  const current = useStore((s) => s.menu);
  const { item: menu, leaving } = usePresence(current, 120);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number; flipX: boolean; flipY: boolean } | null>(null);

  // Mede antes de pintar: o menu nunca aparece cortado na borda da janela.
  useLayoutEffect(() => {
    if (!current || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const flipX = current.x + r.width > window.innerWidth - 8;
    const flipY = current.y + r.height > window.innerHeight - 8;
    setPos({
      x: flipX ? Math.max(8, current.x - r.width) : current.x,
      y: flipY ? Math.max(8, window.innerHeight - r.height - 8) : current.y,
      flipX,
      flipY,
    });
  }, [current]);

  useEffect(() => {
    if (!current) return;
    const close = (e: Event) => {
      if (e instanceof PointerEvent) {
        const t = e.target as Element;
        if (ref.current?.contains(t)) return;
        // O botão que abriu o menu cuida de fechá-lo (senão ele reabre no clique).
        if (current.anchored && t.closest?.('[data-menu-toggle]')) return;
      }
      openMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        openMenu(null);
        return;
      }
      // Setas navegam entre os itens.
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const items = [...(ref.current?.querySelectorAll<HTMLElement>('.menu-item') ?? [])];
      if (!items.length) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[i < 0 ? (e.key === 'ArrowDown' ? 0 : items.length - 1) : next].focus();
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [current]);

  if (!menu) return null;
  const done = () => openMenu(null);
  const origin = `${pos?.flipY ? 'bottom' : 'top'} ${pos?.flipX ? 'right' : 'left'}`;

  return (
    <div
      ref={ref}
      key={`${menu.kind}:${menu.id}:${menu.x}:${menu.y}`}
      className={`menu${leaving ? ' is-leaving' : ''}${pos ? '' : ' is-measuring'}`}
      role="menu"
      style={{ left: pos?.x ?? menu.x, top: pos?.y ?? menu.y, transformOrigin: origin }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {menu.kind === 'user' && <UserMenu userId={menu.id} serverId={menu.serverId} done={done} />}
      {menu.kind === 'message' && <MessageMenu messageId={menu.id} done={done} />}
      {menu.kind === 'channel' && <ChannelMenu channelId={menu.id} done={done} />}
      {menu.kind === 'server' && <ServerMenu serverId={menu.id} done={done} />}
      {menu.kind === 'role' && menu.serverId && <RoleMenu roleId={menu.id} serverId={menu.serverId} done={done} />}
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
  const name = useStore((s) => nameOf(s, userId, serverId));
  const target = useStore((s) => (serverId ? s.members[serverId]?.[userId] : undefined));
  const above = useStore((s) => (serverId ? isAbove(s, serverId, userId) : false));
  const canKick = useStore((s) => (serverId ? canI(s, serverId, 'kick') : false)) && above;
  const canBan = useStore((s) => (serverId ? canI(s, serverId, 'ban') : false)) && above;
  const canNick = useStore((s) => (serverId ? s.me?.id === userId || (canI(s, serverId, 'manageNicks') && isAbove(s, serverId, userId)) : false));
  const volume = useSettings((s) => s.userVolumes[userId] ?? 1);
  const muted = useSettings((s) => Boolean(s.locallyMuted[userId]));
  const inMyVoice = useVoice((s) => Object.values(s.remote).some((r) => r.userId === userId));
  const blocked = useStore((s) => s.blocked.includes(userId));
  // Está na minha sala, o app dela tem o jogo e eu não estou no meio de uma partida.
  const free = useStore((s) => !myRpsGame(s, true) && !myChessGame(s, true));
  const canDuel = useStore((s) => free && rpsSeats(s).some((v) => v.userId === userId && v.rps));
  const canChess = useStore((s) => free && rpsSeats(s).some((v) => v.userId === userId && v.chess));
  const isMe = me?.id === userId;
  // já estou em ligação com ela
  const inCall = useStore((s) => callThread(s)?.userId === userId);
  if (!user) return null;
  const canRemove = Boolean(serverId && target && !isMe) && (canKick || canBan);

  const setVolume = (v: number) => settings().set({ userVolumes: { ...settings().userVolumes, [userId]: v } });
  const toggleMute = () => settings().set({ locallyMuted: { ...settings().locallyMuted, [userId]: !muted } });

  return (
    <>
      <Item onClick={() => (done(), openModal({ kind: 'profile', userId }))}>Ver perfil</Item>
      {!isMe && !blocked && <Item onClick={() => (done(), startDm(userId))}>Mandar mensagem</Item>}
      {!isMe && !blocked && !inCall && <Item onClick={() => (done(), callUser(userId))}>Ligar</Item>}
      {!isMe && !blocked && canDuel && <Item onClick={() => (done(), challenge(userId))}>Chamar para pedra, papel e tesoura</Item>}
      {!isMe && !blocked && canChess && <Item onClick={() => (done(), challengeChess(userId))}>Chamar para o xadrez</Item>}
      {!isMe && inMyVoice && (
        <>
          <div className="menu-sep" />
          <div className="menu-block">
            <span className="label">volume de {name}</span>
            <UserVolumeSlider name={name} value={volume} onChange={setVolume} />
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
      {serverId && target && canNick && (
        <Item onClick={() => (done(), openModal({ kind: 'nick', serverId, userId }))}>{isMe ? 'Mudar meu apelido' : 'Mudar apelido'}</Item>
      )}
      {serverId && target && <RoleToggles serverId={serverId} userId={userId} />}
      {!isMe && (
        <>
          <div className="menu-sep" />
          <Item onClick={() => (done(), blocked ? setBlocked(userId, false) : askBlock(userId))}>{blocked ? 'Desbloquear' : 'Bloquear'}</Item>
          <Item danger onClick={() => (done(), openModal({ kind: 'report', what: 'user', id: userId }))}>
            Denunciar
          </Item>
        </>
      )}
      {canRemove && <div className="menu-sep" />}
      {canKick && serverId && (
        <Item
          danger
          onClick={() => {
            done();
            openModal({
              kind: 'confirm',
              title: `Remover ${name}?`,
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
      {canBan && serverId && (
        <Item danger onClick={() => (done(), openModal({ kind: 'ban', serverId, userId }))}>
          Banir do servidor
        </Item>
      )}
    </>
  );
}

/** Os cargos que eu posso dar, marcando e desmarcando ali mesmo (o menu não fecha). */
function RoleToggles({ serverId, userId }: { serverId: string; userId: string }) {
  const roles = useStore(
    useShallow((s) => {
      if (!s.me || (s.me.id !== userId && !isAbove(s, serverId, userId))) return [];
      return byHierarchy(s.servers[serverId]?.roles ?? []).filter((r) => canEditRole(s, serverId, r));
    }),
  );
  const has = useStore((s) => s.members[serverId]?.[userId]?.roles);
  const [busy, setBusy] = useState<string | null>(null);
  if (!roles.length) return null;
  return (
    <>
      <div className="menu-sep" />
      <div className="menu-block">
        <span className="label">cargos</span>
        <div className="menu-roles">
          {roles.map((r) => {
            const on = Boolean(has?.includes(r.id));
            return (
              <button
                key={r.id}
                role="menuitemcheckbox"
                aria-checked={on}
                className={`menu-role${on ? ' is-on' : ''}`}
                style={r.color ? ({ '--rc': r.color } as CSSProperties) : undefined}
                disabled={busy === r.id}
                onClick={() => {
                  setBusy(r.id);
                  setMemberHasRole(serverId, userId, r.id, !on)
                    .catch((e) => toast(e.message, 'error'))
                    .finally(() => setBusy(null));
                }}
              >
                <span className="menu-role-box">{on && <Check size={11} weight="bold" />}</span>
                <span className="menu-role-name">{r.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

/** Clicou num @cargo: quem tem ele. */
function RoleMenu({ roleId, serverId, done }: { roleId: string; serverId: string; done: () => void }) {
  const role = useStore((s) => s.servers[serverId]?.roles?.find((r) => r.id === roleId));
  const ids = useStore(useShallow((s) => roleMemberIds(s, serverId, roleId)));
  const users = useStore(useShallow((s) => ids.map((id) => s.users[id])));
  const presence = useStore((s) => s.presence);
  const editable = useStore((s) => (role ? canEditRole(s, serverId, role) : false));
  if (!role) return <div className="menu-block">Esse cargo não existe mais.</div>;
  const sorted = users
    .filter(Boolean)
    .sort((a, b) => Number((presence[b.id] ?? 'offline') !== 'offline') - Number((presence[a.id] ?? 'offline') !== 'offline'));
  return (
    <div className="role-peek" style={role.color ? ({ '--rc': role.color } as CSSProperties) : undefined}>
      <header className="role-peek-head">
        <span className="role-dot" />
        <b>{role.name}</b>
        <span className="mono">{ids.length}</span>
        {!role.mentionable && <LockSimple size={12} weight="bold" aria-label="fechado para marcação" />}
      </header>
      {sorted.length === 0 ? (
        <p className="role-peek-empty">Ninguém tem esse cargo ainda.</p>
      ) : (
        <ul className="role-peek-list">
          {sorted.slice(0, 12).map((u) => (
            <li key={u.id}>
              <button className="menu-item" onClick={() => (done(), openModal({ kind: 'profile', userId: u.id }))}>
                <Avatar user={u} size={20} status={presence[u.id] ?? 'offline'} />
                {nameOf(get(), u.id, serverId)}
              </button>
            </li>
          ))}
          {sorted.length > 12 && <li className="role-peek-more mono">e mais {sorted.length - 12}</li>}
        </ul>
      )}
      {editable && (
        <>
          <div className="menu-sep" />
          <Item onClick={() => (done(), openModal({ kind: 'server-settings', serverId, tab: 'roles', roleId }))}>Editar cargo</Item>
        </>
      )}
    </div>
  );
}

function MessageMenu({ messageId, done }: { messageId: string; done: () => void }) {
  const s = get();
  const msg = Object.values(s.history)
    .flatMap((h) => h.items)
    .find((m) => m.id === messageId);
  if (!msg) return null;
  const ch = s.channels[msg.channelId];
  const mine = msg.authorId === s.me?.id;
  const canReply = !msg.pending && !msg.call && (ch ? canI(s, ch.serverId, 'send') : !s.blocked.includes(s.dms[msg.channelId]?.userId ?? ''));
  const canDelete = !msg.pending && (mine || (ch && canI(s, ch.serverId, 'manageMessages')));
  return (
    <>
      {canReply && <Item onClick={() => (done(), startReply(msg))}>Responder</Item>}
      <Item
        onClick={() => {
          navigator.clipboard.writeText(decodeRoleMentions(msg.content, (ch && s.servers[ch.serverId]?.roles) || []));
          toast('Texto copiado.', 'ok');
          done();
        }}
      >
        {msg.gif ? 'Copiar link do GIF' : 'Copiar texto'}
      </Item>
      {mine && !msg.pending && !msg.gif && !msg.call && !msg.roll && (
        <Item
          onClick={() => {
            done();
            setState({ editing: msg.id });
          }}
        >
          Editar mensagem
        </Item>
      )}
      <Item
        onClick={() => {
          done();
          openModal({ kind: 'profile', userId: msg.authorId });
        }}
      >
        Ver perfil do autor
      </Item>
      {(canDelete || !mine) && <div className="menu-sep" />}
      {!mine && (
        <Item danger onClick={() => (done(), openModal({ kind: 'report', what: 'message', id: msg.id }))}>
          Denunciar mensagem
        </Item>
      )}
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
  const manage = useStore((s) => (ch ? canI(s, ch.serverId, 'manageChannels') : false));
  const pinned = useStore((s) => s.pins.includes(channelId));
  if (!ch) return null;
  return (
    <>
      <Item onClick={() => (done(), togglePin(ch.id))}>{pinned ? 'Desafixar' : 'Fixar no topo'}</Item>
      <Item onClick={() => (markRead(ch.id), done())}>{ch.type === 'voice' ? 'Marcar chat como lido' : 'Marcar como lido'}</Item>
      {manage && (
        <>
          <Item onClick={() => (done(), openModal({ kind: 'edit-channel', channelId }))}>Editar canal</Item>
          <Item onClick={() => (done(), openModal({ kind: 'create-channel', serverId: ch.serverId, type: ch.type }))}>Criar canal parecido</Item>
          {ch.type === 'text' && (
            <Item onClick={() => (done(), channelToTasks(ch.id).catch((err) => toast(err.message, 'error')))}>Transformar em lista de tarefas</Item>
          )}
          <div className="menu-sep" />
          <Item danger onClick={() => (done(), askDeleteChannel(ch))}>
            Apagar canal
          </Item>
        </>
      )}
    </>
  );
}

function ServerMenu({ serverId, done }: { serverId: string; done: () => void }) {
  const server = useStore((s) => s.servers[serverId]);
  const owner = useStore((s) => s.servers[serverId]?.ownerId === s.me?.id);
  const can = useStore(
    useShallow((s) => ({
      invite: canI(s, serverId, 'invite'),
      channels: canI(s, serverId, 'manageChannels'),
      server: canI(s, serverId, 'manageServer'),
      roles: canI(s, serverId, 'manageRoles'),
      members: canI(s, serverId, 'kick') || canI(s, serverId, 'ban'),
    })),
  );
  if (!server) return null;
  const admin = can.channels || can.server || can.roles || can.members;
  return (
    <>
      {can.invite && <Item onClick={() => (done(), openModal({ kind: 'invite', serverId }))}>Convidar pessoas</Item>}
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
          {can.channels && <Item onClick={() => (done(), openModal({ kind: 'create-channel', serverId, type: 'text' }))}>Criar canal</Item>}
          <Item onClick={() => (done(), openModal({ kind: 'server-settings', serverId }))}>Configurações do servidor</Item>
          {can.roles && <Item onClick={() => (done(), openModal({ kind: 'server-settings', serverId, tab: 'roles' }))}>Cargos</Item>}
          {can.members && <Item onClick={() => (done(), openModal({ kind: 'server-settings', serverId, tab: 'members' }))}>Membros</Item>}
        </>
      )}
      {!owner && (
        <>
          <div className="menu-sep" />
          <Item danger onClick={() => (done(), openModal({ kind: 'report', what: 'server', id: serverId }))}>
            Denunciar servidor
          </Item>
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
