import { startDm } from '../../lib/actions.ts';
import { ChatCircleText, Check, Copy, Crown, Flag, PencilSimple, Prohibit, ShieldStar, SpeakerHigh, SpeakerSimpleSlash } from '@phosphor-icons/react';
import { useState, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ID, Role } from '../../../shared/protocol.ts';
import { fmtDate, PRESENCE_LABEL } from '../../lib/format.ts';
import { askBlock, setBlocked } from '../../lib/safety.ts';
import { settings, useSettings } from '../../lib/settings.ts';
import { openChannel, openModal, openServer, setState, useStore } from '../../lib/store.ts';
import { useVoice, voice } from '../../lib/voice/engine.ts';
import { renderMarkdown } from '../chat/markdown.tsx';
import { Button, IconButton, Modal, ServerIcon, UserVolumeSlider } from '../ui/index.tsx';
import { ProfileCard, ProfileSection } from './ProfileCard.tsx';

const ROLE_LABEL: Record<Role, string> = { owner: 'dono', admin: 'admin', member: 'membro' };

export function ProfileModal({ onClose, userId }: { onClose: () => void; userId: ID }) {
  const user = useStore((s) => s.users[userId]);
  const status = useStore((s) => s.presence[userId] ?? 'offline');
  const meId = useStore((s) => s.me?.id);
  const meName = useStore((s) => s.me?.username);
  const isMe = userId === meId;
  const shared = useStore(
    useShallow((s) =>
      s.serverOrder
        .filter((sid) => s.members[sid]?.[userId])
        .map((sid) => `${sid}|${s.members[sid][userId].role}`),
    ),
  );
  const servers = useStore((s) => s.servers);
  // Onde a pessoa está falando agora (se estiver).
  const voiceAt = useStore((s) => Object.values(s.voice).find((v) => v.userId === userId) ?? null);
  const voiceChannel = useStore((s) => (voiceAt ? s.channels[voiceAt.channelId] : null));
  const myVoiceChannel = useVoice((s) => s.channelId);
  const inMyVoice = useVoice((s) => Object.values(s.remote).some((r) => r.userId === userId));
  const blocked = useStore((s) => s.blocked.includes(userId));
  const [copied, setCopied] = useState(false);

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
      <IconButton label={copied ? 'Copiado' : `Copiar @${user.username}`} tipSide="bottom" onClick={copy}>
        {copied ? <Check size={17} weight="bold" /> : <Copy size={17} weight="bold" />}
      </IconButton>
    </>
  );

  return (
    <Modal title={user.displayName} onClose={onClose} width={400} className="profile">
      <ProfileCard user={user} status={status} actions={actions}>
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

        {!isMe && inMyVoice && <LocalVolume userId={userId} name={user.displayName} />}

        {user.bio && (
          <ProfileSection label="sobre">
            <div className="pcard-bio">{renderMarkdown(user.bio, meName)}</div>
          </ProfileSection>
        )}

        {shared.length > 0 && (
          <ProfileSection label={isMe ? 'seus servidores' : 'servidores em comum'}>
            <div className="pcard-servers">
              {shared.map((key) => {
                const [sid, role] = key.split('|') as [ID, Role];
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
                    {role !== 'member' && (
                      <em className={`pcard-role is-${role}`} title={ROLE_LABEL[role]}>
                        {role === 'owner' ? <Crown size={11} weight="fill" /> : <ShieldStar size={11} weight="fill" />}
                        {ROLE_LABEL[role]}
                      </em>
                    )}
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
