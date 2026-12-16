import { startDm } from '../../lib/actions.ts';
import { callUser } from '../../lib/calls.ts';
import { ChatCircleText, Check, Copy, Crown, Flag, PencilSimple, Phone, Prohibit, SpeakerHigh, SpeakerSimpleSlash } from '@phosphor-icons/react';
import { useState, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ID } from '../../../shared/protocol.ts';
import { colorRole } from '../../lib/perms.ts';
import { MemberRoleChips } from '../modals/RolesEditor.tsx';
import { fmtDate, PRESENCE_LABEL } from '../../lib/format.ts';
import { askBlock, setBlocked, setFirstWave } from '../../lib/safety.ts';
import { settings, useSettings } from '../../lib/settings.ts';
import { callThread, openChannel, openModal, openServer, setState, useStore } from '../../lib/store.ts';
import { useVoice, voice } from '../../lib/voice/engine.ts';
import { renderMarkdown } from '../chat/markdown.tsx';
import { Button, IconButton, Modal, ServerIcon, UserVolumeSlider } from '../ui/index.tsx';
import { ProfileCard, ProfileSection } from './ProfileCard.tsx';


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
        // dono, ou o cargo com cor mais alto (id|nome|cor)
        .map((sid) => {
          if (s.servers[sid]?.ownerId === userId) return `${sid}|owner`;
          const r = colorRole(s, sid, userId);
          return r ? `${sid}|${r.name}|${r.color}` : `${sid}|`;
        }),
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
  const [copied, setCopied] = useState(false);

  const inCall = useStore((s) => callThread(s)?.userId === userId);
  if (!user) return null;

  const copy = () => {
    navigator.clipboard.writeText(`@${user.username}`).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  const actions = isMe ? (
    <Button
      size="sm"
      variant="ghost"
      icon={<PencilSimple size={15} weight="bold" />}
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
        <Button size="sm" variant="ghost" icon={<Prohibit size={15} weight="bold" />} onClick={() => setBlocked(userId, false)}>
          Desbloquear
        </Button>
      ) : (
        <Button
          size="sm"
          variant="primary"
          icon={<ChatCircleText size={15} weight="fill" />}
          onClick={() => {
            onClose();
            startDm(userId);
          }}
        >
          Mandar mensagem
        </Button>
      )}
      {!blocked && !inCall && (
        <IconButton
          label="Ligar"
          tipSide="bottom"
          onClick={() => {
            onClose();
            void callUser(userId);
          }}
        >
          <Phone size={17} weight="bold" />
        </IconButton>
      )}
      <IconButton label={copied ? 'Copiado' : `Copiar @${user.username}`} tipSide="bottom" onClick={copy}>
        {copied ? <Check size={17} weight="bold" /> : <Copy size={17} weight="bold" />}
      </IconButton>
    </>
  );

  return (
    <Modal title={name} onClose={onClose} width={400} className="profile">
      <ProfileCard user={user} nick={nick} status={status} actions={actions} onFirstWave={isAdmin && !isMe ? (on) => void setFirstWave(userId, on) : undefined}>
        <p className={`pcard-presence is-${status}`}>
          <i className={`status-dot status-${status} is-inline`} />
          {PRESENCE_LABEL[status]}
        </p>

        {voiceAt && voiceChannel && (
          <div className="pcard-voice">
            <SpeakerHigh size={18} weight="fill" />
            <span className="grow">
              <strong>{voiceChannel.name}</strong>
              <small>{servers[voiceChannel.serverId]?.name}</small>
            </span>
            {!isMe && myVoiceChannel !== voiceChannel.id ? (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  onClose();
                  openChannel(voiceChannel.id);
                  voice.join(voiceChannel.id);
                }}
              >
                Entrar junto
              </Button>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  onClose();
                  openChannel(voiceChannel.id);
                }}
              >
                Ver sala
              </Button>
            )}
          </div>
        )}

        {!isMe && inMyVoice && <LocalVolume userId={userId} name={name} />}

        {user.bio && (
          <ProfileSection label="sobre">
            <div className="pcard-bio">{renderMarkdown(user.bio, meName)}</div>
          </ProfileSection>
        )}

        {here && (
          <ProfileSection label={`cargos em ${here.name}`}>
            <MemberRoleChips serverId={here.id} userId={userId} empty={<p className="pcard-since">Nenhum cargo por aqui.</p>} />
          </ProfileSection>
        )}

        {shared.length > 0 && (
          <ProfileSection label={isMe ? 'seus servidores' : 'servidores em comum'}>
            <div className="pcard-servers">
              {shared.map((key) => {
                const [sid, role, color] = key.split('|') as [ID, string, string | undefined];
                const server = servers[sid];
                if (!server) return null;
                return (
                  <button
                    key={sid}
                    className="pcard-server"
                    style={{ '--accent': server.accent } as CSSProperties}
                    onClick={() => {
                      onClose();
                      openServer(sid);
                    }}
                  >
                    <ServerIcon server={server} size={22} />
                    <span>{server.name}</span>
                    {role === 'owner' ? (
                      <em className="pcard-role is-owner" title="dono">
                        <Crown size={11} weight="fill" />
                        dono
                      </em>
                    ) : role ? (
                      <em className="pcard-role is-tag" style={{ '--rc': color } as CSSProperties} title={`cargo ${role}`}>
                        {role}
                      </em>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </ProfileSection>
        )}

        {user.createdAt ? (
          <ProfileSection label="na sintonia desde">
            <p className="pcard-since">{fmtDate(user.createdAt)}</p>
          </ProfileSection>
        ) : null}

        {!isMe && (
          <div className="pcard-safety">
            {!blocked && (
              <button className="link-btn" onClick={() => askBlock(userId)}>
                <Prohibit size={14} weight="bold" /> Bloquear
              </button>
            )}
            <button className="link-btn" onClick={() => openModal({ kind: 'report', what: 'user', id: userId })}>
              <Flag size={14} weight="bold" /> Denunciar
            </button>
          </div>
        )}
      </ProfileCard>
    </Modal>
  );
}

/** Volume só para mim — o mesmo controle do menu de contexto, mais à mão. */
function LocalVolume({ userId, name }: { userId: ID; name: string }) {
  const volume = useSettings((s) => s.userVolumes[userId] ?? 1);
  const muted = useSettings((s) => Boolean(s.locallyMuted[userId]));
  return (
    <ProfileSection label="volume para você">
      <div className="pcard-volume">
        <UserVolumeSlider
          name={name}
          value={volume}
          onChange={(v) => settings().set({ userVolumes: { ...settings().userVolumes, [userId]: v } })}
        />
        <IconButton
          label={muted ? 'Voltar a ouvir' : 'Silenciar só para mim'}
          active={muted}
          danger={muted}
          onClick={() => settings().set({ locallyMuted: { ...settings().locallyMuted, [userId]: !muted } })}
        >
          <SpeakerSimpleSlash size={17} weight={muted ? 'fill' : 'bold'} />
        </IconButton>
      </div>
    </ProfileSection>
  );
}

export function openProfile(userId: ID) {
  openModal({ kind: 'profile', userId });
}
