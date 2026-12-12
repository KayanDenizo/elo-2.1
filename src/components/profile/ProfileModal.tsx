import { ChatCircleText, Crown, DotsThree, PencilSimple, Phone, SpeakerSimpleSlash } from '@phosphor-icons/react';
import { useShallow } from 'zustand/react/shallow';
import type { ID } from '../../../shared/protocol.ts';
import { startDm } from '../../lib/actions.ts';
import { callUser } from '../../lib/calls.ts';
import { colorRole } from '../../lib/perms.ts';
import { setBlocked, setFirstWave } from '../../lib/safety.ts';
import { settings, useSettings } from '../../lib/settings.ts';
import { callThread, openChannel, openMenu, openModal, openServer, setState, useStore } from '../../lib/store.ts';
import { useVoice, voice } from '../../lib/voice/engine.ts';
import { renderMarkdown } from '../chat/markdown.tsx';
import { MemberRoleChips } from '../modals/RolesEditor.tsx';
import { Button, IconButton, ServerIcon, UserVolumeSlider } from '../ui/index.tsx';
import { CardPopover } from './CardPopover.tsx';
import { CardLine, ProfileCard } from './ProfileCard.tsx';

export function ProfileModal({ onClose, userId }: { onClose: () => void; userId: ID }) {
  const user = useStore((s) => s.users[userId]);
  const status = useStore((s) => s.presence[userId] ?? 'offline');
  const meId = useStore((s) => s.me?.id);
  const meName = useStore((s) => s.me?.username);
  const isMe = userId === meId;
  // quem cuida do serviço (ADMIN_USERS) pode tirar o selo "Primeira turma" dos outros
  const isAdmin = useStore((s) => Boolean(s.me?.isAdmin));
  const shared = useStore(
    useShallow((s) =>
      s.serverOrder
        .filter((sid) => s.members[sid]?.[userId])
        // dono, ou o cargo com cor mais alto (id|papel)
        .map((sid) => `${sid}|${s.servers[sid]?.ownerId === userId ? 'owner' : (colorRole(s, sid, userId)?.name ?? '')}`),
    ),
  );
  const servers = useStore((s) => s.servers);
  // o servidor aberto agora, se a pessoa está nele: mostra (e deixa mexer) nos cargos dela
  const here = useStore((s) => (s.view.kind === 'server' && s.members[s.view.serverId]?.[userId] ? s.servers[s.view.serverId] : undefined));
  const nick = useStore((s) => (here ? s.members[here.id]?.[userId]?.nick : undefined));
  const name = nick || user?.displayName || '';
  // Onde a pessoa está falando agora (se estiver).
  const voiceAt = useStore((s) => Object.values(s.voice).find((v) => v.userId === userId) ?? null);
  const voiceChannel = useStore((s) => (voiceAt ? s.channels[voiceAt.channelId] : null));
  const myVoiceChannel = useVoice((s) => s.channelId);
  const inMyVoice = useVoice((s) => Object.values(s.remote).some((r) => r.userId === userId));
  const blocked = useStore((s) => s.blocked.includes(userId));
  const inCall = useStore((s) => callThread(s)?.userId === userId);
  if (!user) return null;

  const together = Boolean(voiceChannel && myVoiceChannel === voiceChannel.id);

  const actions = isMe ? (
    <Button
      variant="primary"
      icon={<PencilSimple size={16} weight="bold" />}
      onClick={() => {
        onClose();
        setState({ settingsOpen: 'account' });
      }}
    >
      Editar perfil
    </Button>
  ) : (
    <>
      {blocked ? (
        <Button variant="primary" onClick={() => setBlocked(userId, false)}>
          Desbloquear
        </Button>
      ) : (
        <Button
          variant="primary"
          icon={<ChatCircleText size={17} weight="fill" />}
          onClick={() => {
            onClose();
            startDm(userId);
          }}
        >
          Mandar mensagem
        </Button>
      )}
      {!blocked && !inCall && (
        <Button
          variant="ghost"
          icon={<Phone size={16} weight="fill" />}
          onClick={() => {
            onClose();
            void callUser(userId);
          }}
        >
          Ligar
        </Button>
      )}
      <IconButton
        label="Mais opções"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          openMenu({ x: r.left, y: r.bottom + 6, kind: 'user', id: userId, serverId: here?.id, fromCard: true });
        }}
      >
        <DotsThree size={22} weight="bold" />
      </IconButton>
    </>
  );

  return (
    <CardPopover label={`Perfil de ${name}`} onClose={onClose}>
      <ProfileCard
        user={user}
        nick={nick}
        status={status}
        bio={user.bio ? renderMarkdown(user.bio, meName) : null}
        actions={actions}
        onFirstWave={isAdmin && !isMe ? (on) => void setFirstWave(userId, on) : undefined}
      >
        {voiceChannel && (
          <div className="pcard-air">
            <p>
              {isMe ? 'Você está em ' : together ? 'Está com você em ' : 'Está falando em '}
              <strong>{voiceChannel.name}</strong>
              {voiceChannel.serverId !== here?.id && servers[voiceChannel.serverId] && <>, {servers[voiceChannel.serverId].name}</>}
            </p>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                onClose();
                openChannel(voiceChannel.id);
                if (!isMe && !together) voice.join(voiceChannel.id);
              }}
            >
              {isMe || together ? 'Ver sala' : 'Entrar junto'}
            </Button>
          </div>
        )}

        {!isMe && inMyVoice && <LocalVolume userId={userId} name={name} />}

        {here && (
          <CardLine label="Cargos">
            <MemberRoleChips serverId={here.id} userId={userId} empty="Nenhum por aqui" />
          </CardLine>
        )}

        {shared.length > 0 && (
          <CardLine label={isMe ? 'Servidores' : 'Em comum'}>
            <span className="pcard-servers">
              {shared.map((key) => {
                const [sid, role] = key.split('|') as [ID, string];
                const server = servers[sid];
                if (!server) return null;
                return (
                  <button
                    key={sid}
                    className="pcard-server"
                    title={role === 'owner' ? 'Dono do servidor' : role ? `Cargo: ${role}` : undefined}
                    onClick={() => {
                      onClose();
                      openServer(sid);
                    }}
                  >
                    <ServerIcon server={server} size={20} />
                    <span>{server.name}</span>
                    {role === 'owner' && <Crown size={13} weight="fill" aria-label="dono" />}
                  </button>
                );
              })}
            </span>
          </CardLine>
        )}
      </ProfileCard>
    </CardPopover>
  );
}

/** Volume só para mim — o mesmo controle do menu de contexto, mais à mão. */
function LocalVolume({ userId, name }: { userId: ID; name: string }) {
  const volume = useSettings((s) => s.userVolumes[userId] ?? 1);
  const muted = useSettings((s) => Boolean(s.locallyMuted[userId]));
  return (
    <CardLine label="Volume">
      <span className="pcard-volume">
        <UserVolumeSlider
          name={name}
          value={volume}
          onChange={(v) => settings().set({ userVolumes: { ...settings().userVolumes, [userId]: v } })}
        />
        <IconButton
          label={muted ? 'Voltar a ouvir' : 'Silenciar só para mim'}
          active={muted}
          onClick={() => settings().set({ locallyMuted: { ...settings().locallyMuted, [userId]: !muted } })}
        >
          <SpeakerSimpleSlash size={17} weight={muted ? 'fill' : 'bold'} />
        </IconButton>
      </span>
    </CardLine>
  );
}

export function openProfile(userId: ID) {
  openModal({ kind: 'profile', userId });
}
