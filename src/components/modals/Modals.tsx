import type { ChannelType } from '../../../shared/protocol.ts';
import { Copy, Hash, ListChecks, ImageSquare, SpeakerHigh, Trash, SlidersHorizontal, Tag, UsersThree, Prohibit, CrownSimple, Waveform, Sword } from '@phosphor-icons/react';
import { useEffect, useState, type FormEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ACCENTS, LIMITS, type ID, type Member, type Invite, type InvitePreview, type ServerBan } from '../../../shared/protocol.ts';
import {
  createChannel,
  createInvite,
  createServer,
  askDeleteChannel,
  deleteServer,
  joinInvite,
  kickMember,
  previewInvite,
  setNick,
  startDm,
  updateChannel,
  updateServer,
} from '../../lib/actions.ts';
import { fmtDate, plural } from '../../lib/format.ts';
import { imageToAvatar, pickImage } from '../../lib/image.ts';
import { LeavingContext, usePresence } from '../../lib/motion.ts';
import { listBans, unbanMember } from '../../lib/safety.ts';
import { nameOf, openModal, openServer, toast, useStore, type Modal as ModalState } from '../../lib/store.ts';
import { ProfileModal } from '../profile/ProfileModal.tsx';
import { CropModal } from '../profile/CropModal.tsx';
import { BanModal, DeleteAccountModal, NewRecoveryModal, RecoveryModal, ReportModal } from '../safety/SafetyModals.tsx';
import { WhatsNewModal } from '../shell/WhatsNew.tsx';
import { ChessRoom } from '../voice/ChessRoom.tsx';
import { GoLiveModal } from '../voice/GoLiveModal.tsx';
import { Avatar, Button, Field, Modal, Segmented, ServerIcon } from '../ui/index.tsx';
import { cleanInviteCode, inviteLink } from '../../../shared/invite.ts';
import { publicOrigin } from '../../lib/api.ts';
import { ChannelAccess } from './ChannelAccess.tsx';
import { MemberRoleChips, RolesEditor } from './RolesEditor.tsx';
import { ServerMateEditor } from './ServerMateEditor.tsx';
import { ServerSoundsEditor } from './ServerSoundsEditor.tsx';
import { canI, isAbove, topFor } from '../../lib/perms.ts';
import { Crown } from '@phosphor-icons/react';
import { isTouch } from '../../lib/device.ts';
import { TuningNeedle } from '../shell/TuningNeedle.tsx';
import { PollModal } from '../chat/Poll.tsx';
import { RpgSettings } from '../rpg/RpgSettings.tsx';

export function Modals() {
  const current = useStore((s) => s.modal);
  // Ao fechar, o modal continua montado mais um instante para a saída tocar.
  const { item: modal, leaving } = usePresence(current);
  if (!modal) return null;
  return (
    <LeavingContext.Provider value={leaving}>
      <ModalSwitch modal={modal} />
    </LeavingContext.Provider>
  );
}

function ModalSwitch({ modal }: { modal: ModalState }) {
  const close = () => openModal(null);
  switch (modal.kind) {
    case 'create-server':
      return <CreateServer onClose={close} />;
    case 'join-server':
      return <JoinServer onClose={close} initial={modal.code} />;
    case 'invite':
      return <InviteModal onClose={close} serverId={modal.serverId} />;
    case 'create-channel':
      return <ChannelModal onClose={close} serverId={modal.serverId} type={modal.type} />;
    case 'edit-channel':
      return <ChannelModal onClose={close} channelId={modal.channelId} />;
    case 'server-settings':
      return <ServerSettings onClose={close} serverId={modal.serverId} initialTab={modal.tab} roleId={modal.roleId} />;
    case 'go-live':
      return <GoLiveModal />;
    case 'profile':
      return <ProfileModal key={modal.userId} onClose={close} userId={modal.userId} />;
    case 'confirm':
      return <Confirm onClose={close} modal={modal} />;
    case 'poll':
      return <PollModal onClose={close} channelId={modal.channelId} question={modal.question} options={modal.options} />;
    case 'new-dm':
      return <NewDmModal onClose={close} />;
    case 'report':
      return <ReportModal onClose={close} what={modal.what} id={modal.id} />;
    case 'ban':
      return <BanModal onClose={close} serverId={modal.serverId} userId={modal.userId} />;
    case 'nick':
      return <NickModal onClose={close} serverId={modal.serverId} userId={modal.userId} />;
    case 'recovery':
      return <RecoveryModal onClose={close} code={modal.code} />;
    case 'new-recovery':
      return <NewRecoveryModal onClose={close} />;
    case 'delete-account':
      return <DeleteAccountModal onClose={close} />;
    case 'whats-new':
      return <WhatsNewModal onClose={close} versions={modal.releases} />;
    case 'chess':
      return <ChessRoom onClose={close} modal={modal} />;
    case 'crop':
      return <CropModal onClose={close} modal={modal} />;
  }
}

// ---------------------------------------------------- nova conversa ----
/** Escolher com quem conversar no privado: qualquer pessoa dos seus servidores. */
function NewDmModal({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const meId = useStore((s) => s.me?.id);
  const people = useStore(
    useShallow((s) => {
      const ids = new Set<ID>();
      for (const sid of s.serverOrder) for (const uid of Object.keys(s.members[sid] ?? {})) ids.add(uid);
      ids.delete(s.me?.id ?? '');
      return [...ids].map((id) => s.users[id]).filter(Boolean);
    }),
  );
  const presence = useStore((s) => s.presence);
  const q = query.trim().toLowerCase().replace(/^@/, '');
  const list = people
    .filter((u) => !q || u.displayName.toLowerCase().includes(q) || u.username.includes(q))
    .sort((a, b) => {
      const on = (id: ID) => ((presence[id] ?? 'offline') === 'offline' ? 1 : 0);
      return on(a.id) - on(b.id) || a.displayName.localeCompare(b.displayName, 'pt-BR');
    });
  const go = (userId: ID) => {
    onClose();
    startDm(userId);
  };
  return (
    <Modal title="Nova conversa" onClose={onClose} width={440}>
      <input
        className="input"
        placeholder="Buscar pelo nome ou @usuário"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && list[0] && go(list[0].id)}
        aria-label="Buscar pessoa"
        autoFocus={!isTouch()}
      />
      <ul className="dm-pick">
        {list.length === 0 && (
          <li className="dm-pick-empty">{people.length ? 'Ninguém com esse nome.' : 'Entre num servidor para ter com quem conversar.'}</li>
        )}
        {list.slice(0, 50).map((u) => (
          <li key={u.id}>
            <button onClick={() => go(u.id)} disabled={u.id === meId}>
              <Avatar user={u} size={34} status={presence[u.id] ?? 'offline'} ring="var(--ink-2)" />
              <span className="grow">
                <strong>{u.displayName}</strong>
                <small className="mono">@{u.username}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

// ----------------------------------------------------- criar servidor ----
const TEMPLATES = [
  { value: 'blank', label: 'Do zero', detail: '#geral e uma sala de voz' },
  { value: 'games', label: 'Jogatina', detail: '#geral, #clipes, Partida, Partida 2, AFK' },
  { value: 'study', label: 'Estudos', detail: '#geral, #materiais, Foco, Pausa' },
] as const;

function CreateServer({ onClose }: { onClose: () => void }) {
  const me = useStore((s) => s.me);
  const [name, setName] = useState(me ? `Servidor de ${me.displayName.split(' ')[0]}` : '');
  const [icon, setIcon] = useState<string | null>(null);
  const [template, setTemplate] = useState<'blank' | 'games' | 'study'>('games');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await createServer({ name: name.trim(), icon, template });
      onClose();
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Criar servidor"
      onClose={onClose}
      width={500}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={submit} loading={busy} disabled={!name.trim()}>
            Criar
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="form-stack">
        <div className="icon-picker-row">
          <IconPicker value={icon} onChange={setIcon} fallback={{ name: name || '?', accent: ACCENTS[0] }} />
          <div className="grow">
            <Field label="Nome" htmlFor="srv-name" error={error}>
              <input id="srv-name" className="input" value={name} maxLength={LIMITS.serverNameMax} onChange={(e) => setName(e.target.value)} />
            </Field>
          </div>
        </div>
        <div className="field">
          <span className="label field-label">Começar com</span>
          <div className="template-list" role="radiogroup">
            {TEMPLATES.map((t) => (
              <button
                key={t.value}
                type="button"
                role="radio"
                aria-checked={template === t.value}
                className={`template${template === t.value ? ' is-on' : ''}`}
                onClick={() => setTemplate(t.value)}
              >
                <strong>{t.label}</strong>
                <small>{t.detail}</small>
              </button>
            ))}
          </div>
        </div>
      </form>
    </Modal>
  );
}

function IconPicker({
  value,
  onChange,
  fallback,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  fallback: { name: string; accent: string };
}) {
  const pick = async () => {
    const file = await pickImage();
    if (!file) return;
    try {
      onChange(await imageToAvatar(file, 192));
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };
  return (
    <div className="icon-picker">
      <button type="button" className="icon-picker-btn" onClick={pick} aria-label="Escolher ícone">
        <ServerIcon server={{ ...fallback, icon: value }} size={72} />
        <span className="icon-picker-overlay">
          <ImageSquare size={20} weight="bold" />
        </span>
      </button>
      {value && (
        <button type="button" className="link-btn icon-picker-clear" onClick={() => onChange(null)}>
          remover
        </button>
      )}
    </div>
  );
}

// ----------------------------------------------------- entrar por convite
function JoinServer({ onClose, initial }: { onClose: () => void; initial?: string }) {
  const [code, setCode] = useState(initial ?? '');
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const clean = cleanInviteCode(code);

  useEffect(() => {
    setPreview(null);
    setError(null);
    if (clean.length !== 8) return;
    let alive = true;
    previewInvite(clean)
      .then((p) => alive && setPreview(p))
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [clean]);

  const join = async () => {
    if (preview?.alreadyMember) {
      openServer(preview.server.id);
      return onClose();
    }
    setBusy(true);
    try {
      await joinInvite(clean);
      toast(preview ? `Você entrou em ${preview.server.name}.` : 'Pronto, você entrou.', 'ok');
      onClose();
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Entrar com convite"
      onClose={onClose}
      width={460}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={join} loading={busy} disabled={!preview}>
            {preview?.alreadyMember ? 'Você já está nele · abrir' : 'Entrar'}
          </Button>
        </>
      }
    >
      <input
        className="input code-input mono"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && preview && join()}
        placeholder="K7Q2X9MB"
        spellCheck={false}
        aria-label="Código do convite"
        autoFocus
      />
      {error && <p className="field-error">{error}</p>}
      {preview && (
        <div className="invite-preview">
          <ServerIcon server={preview.server} size={52} />
          <div>
            <strong>{preview.server.name}</strong>
            <small>{plural(preview.server.memberCount, 'membro', 'membros')}</small>
          </div>
        </div>
      )}
      {!preview && !error && <p className="field-hint">Cole o link ou o código do convite que te mandaram.</p>}
    </Modal>
  );
}

// ------------------------------------------------------------ convite ----
function InviteModal({ onClose, serverId }: { onClose: () => void; serverId: ID }) {
  const server = useStore((s) => s.servers[serverId]);
  const [expiry, setExpiry] = useState<'24' | '168' | 'never'>('168');
  const [invite, setInvite] = useState<Invite | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    setInvite(null);
    createInvite(serverId, null, expiry === 'never' ? null : Number(expiry))
      .then((i) => alive && setInvite(i))
      .catch((err) => toast(err.message, 'error'));
    return () => {
      alive = false;
    };
  }, [serverId, expiry]);

  const pretty = invite ? `${invite.code.slice(0, 4)}-${invite.code.slice(4)}` : '····-····';
  const link = invite ? inviteLink(publicOrigin(), invite.code) : '';
  const shown = link.replace(/^https?:\/\//, '');

  const copy = async () => {
    if (!invite) return;
    await navigator.clipboard.writeText(link).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <Modal title={`Chamar a galera para ${server?.name ?? ''}`} onClose={onClose} width={500}>
      <span className="label field-label">Link do convite</span>
      <div className="invite-code is-link">
        <input
          className="mono"
          readOnly
          value={invite ? shown : 'gerando…'}
          aria-label="Link do convite"
          onFocus={(e) => e.currentTarget.select()}
          spellCheck={false}
        />
        <Button variant="primary" onClick={copy} icon={<Copy size={16} weight="bold" />} disabled={!invite}>
          {copied ? 'Copiado' : 'Copiar'}
        </Button>
      </div>
      <p className="field-hint">
        Manda no WhatsApp, no chat, onde for. Quem clicar vê o servidor e entra com um clique, pelo app ou pelo navegador. Se preferir, o código é{' '}
        <b className="mono">{pretty}</b>.
      </p>
      <div className="field">
        <span className="label field-label">Vale por</span>
        <Segmented
          label="Validade"
          value={expiry}
          onChange={setExpiry}
          options={[
            { value: '24', label: '1 dia' },
            { value: '168', label: '7 dias' },
            { value: 'never', label: 'Sem prazo' },
          ]}
        />
      </div>
    </Modal>
  );
}

// -------------------------------------------------------------- canal ----
function ChannelModal({ onClose, serverId, type, channelId }: { onClose: () => void; serverId?: ID; type?: ChannelType; channelId?: ID }) {
  const existing = useStore((s) => (channelId ? s.channels[channelId] : null));
  const [kind, setKind] = useState<ChannelType>(existing?.type ?? type ?? 'text');
  const [name, setName] = useState(existing?.name ?? '');
  const [topic, setTopic] = useState(existing?.topic ?? '');
  const [roles, setRoles] = useState<ID[] | null>(existing?.roles ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preview = kind !== 'voice' ? name.toLowerCase().trim().replace(/\s+/g, '-') : name;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (existing) {
        const moved = JSON.stringify(roles) !== JSON.stringify(existing.roles ?? null);
        await updateChannel(existing.id, { name, topic, ...(moved ? { roles } : {}) });
      } else await createChannel(serverId!, name, kind, topic, roles);
      onClose();
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };

  const remove = () => askDeleteChannel(existing!);

  return (
    <Modal
      title={existing ? 'Editar canal' : 'Criar canal'}
      sub={!existing ? undefined : kind === 'text' ? 'canal de texto' : kind === 'tasks' ? 'lista de tarefas' : 'canal de voz'}
      onClose={onClose}
      width={460}
      footer={
        <>
          {existing && (
            <Button variant="quiet" className="foot-left is-danger" onClick={remove} icon={<Trash size={16} weight="bold" />}>
              Apagar
            </Button>
          )}
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={() => submit()} loading={busy} disabled={!name.trim()}>
            {existing ? 'Salvar' : 'Criar'}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="form-stack">
        {!existing && (
          <div className="channel-kinds" role="radiogroup">
            <button type="button" role="radio" aria-checked={kind === 'text'} className={`template${kind === 'text' ? ' is-on' : ''}`} onClick={() => setKind('text')}>
              <Hash size={20} weight="bold" />
              <strong>Texto</strong>
              <small>Mensagens, links, zoeira.</small>
            </button>
            <button type="button" role="radio" aria-checked={kind === 'voice'} className={`template${kind === 'voice' ? ' is-on' : ''}`} onClick={() => setKind('voice')}>
              <SpeakerHigh size={20} weight="bold" />
              <strong>Voz</strong>
              <small>Conversa, câmera e transmissão.</small>
            </button>
            <button type="button" role="radio" aria-checked={kind === 'tasks'} className={`template${kind === 'tasks' ? ' is-on' : ''}`} onClick={() => setKind('tasks')}>
              <ListChecks size={20} weight="bold" />
              <strong>Lista de tarefas</strong>
              <small>Marca e risca o que já foi feito.</small>
            </button>
          </div>
        )}
        <Field label="Nome" htmlFor="ch-name" error={error} hint={kind !== 'voice' && name ? `Vai ficar #${preview}` : undefined}>
          <input id="ch-name" className="input" value={name} maxLength={LIMITS.channelNameMax} onChange={(e) => setName(e.target.value)} autoFocus={!isTouch()} />
        </Field>
        {kind !== 'voice' && (
          <Field label="Assunto (opcional)" htmlFor="ch-topic">
            <input id="ch-topic" className="input" value={topic} maxLength={LIMITS.topicMax} onChange={(e) => setTopic(e.target.value)} placeholder="Do que se fala aqui" />
          </Field>
        )}
        <ChannelAccess serverId={existing?.serverId ?? serverId!} value={roles} onChange={setRoles} />
      </form>
    </Modal>
  );
}

// ------------------------------------------------ configurações servidor -
type SettingsTab = 'overview' | 'roles' | 'members' | 'bans' | 'sounds' | 'mate' | 'rpg';

function ServerSettings({ onClose, serverId, initialTab, roleId }: { onClose: () => void; serverId: ID; initialTab?: SettingsTab; roleId?: ID }) {
  const server = useStore((s) => s.servers[serverId]);
  const can = useStore(
    useShallow((s) => ({
      overview: canI(s, serverId, 'manageServer'),
      roles: canI(s, serverId, 'manageRoles'),
      members: canI(s, serverId, 'manageRoles') || canI(s, serverId, 'kick') || canI(s, serverId, 'ban'),
      bans: canI(s, serverId, 'ban'),
      sounds: canI(s, serverId, 'manageSounds'),
      mate: canI(s, serverId, 'manageServer'),
      rpg: canI(s, serverId, 'manageServer') || canI(s, serverId, 'rpgMaster'),
    })),
  );
  const tabs = (
    [
      { value: 'overview', label: 'Visão geral', icon: <SlidersHorizontal size={17} /> },
      { value: 'roles', label: 'Cargos', icon: <Tag size={17} /> },
      { value: 'members', label: 'Membros', icon: <UsersThree size={17} /> },
      { value: 'bans', label: 'Banidos', icon: <Prohibit size={17} /> },
      { value: 'sounds', label: 'Sons', icon: <Waveform size={17} /> },
      { value: 'mate', label: 'Xeque-mate', icon: <CrownSimple size={17} /> },
      { value: 'rpg', label: 'Modo RPG', icon: <Sword size={17} /> },
    ] as { value: SettingsTab; label: string; icon: React.ReactNode }[]
  ).filter((t) => can[t.value]);
  const [picked, setTab] = useState<SettingsTab>(initialTab ?? 'overview');
  const tab = tabs.some((t) => t.value === picked) ? picked : (tabs[0]?.value ?? 'overview');
  const [name, setName] = useState(server?.name ?? '');
  const [accent, setAccent] = useState(server?.accent ?? ACCENTS[0]);
  const [icon, setIcon] = useState<string | null>(server?.icon ?? null);
  const [busy, setBusy] = useState(false);
  const owner = useStore((s) => s.servers[serverId]?.ownerId === s.me?.id);
  if (!server) return null;
  const dirty = name !== server.name || accent !== server.accent || icon !== server.icon;

  const save = async () => {
    setBusy(true);
    try {
      await updateServer(serverId, { name: name.trim(), accent, icon });
      toast('Servidor atualizado.', 'ok');
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setBusy(false);
  };

  return (
    <Modal
      title={server.name}
      sub="configurações do servidor"
      onClose={onClose}
      width={960}
      className={`is-server${tab === 'roles' ? ' is-roles' : ''}`}
      footer={
        tab === 'overview' && can.overview ? (
          <>
            {owner && (
              <Button
                variant="quiet"
                className="foot-left is-danger"
                icon={<Trash size={16} weight="bold" />}
                onClick={() =>
                  openModal({
                    kind: 'confirm',
                    title: `Apagar ${server.name}?`,
                    body: 'Canais, mensagens e convites somem para todo mundo. Não tem como desfazer.',
                    confirm: 'Apagar servidor',
                    danger: true,
                    onConfirm: () => deleteServer(serverId),
                  })
                }
              >
                Apagar servidor
              </Button>
            )}
            <Button variant="quiet" onClick={onClose}>
              Fechar
            </Button>
            <Button variant="primary" onClick={save} loading={busy} disabled={!dirty || !name.trim()}>
              Salvar
            </Button>
          </>
        ) : undefined
      }
    >
      {/* tamanho fixo: as seções ficam numa coluna e só o lado direito troca */}
      <nav className="ss-nav has-dial" role="tablist" aria-label="Seção">
        <TuningNeedle selector=".settings-link.is-active" />
        {tabs.map((t) => (
          <button
            key={t.value}
            role="tab"
            aria-selected={tab === t.value}
            title={t.label}
            className={`settings-link${tab === t.value ? ' is-active' : ''}`}
            onClick={() => setTab(t.value)}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      <section className={`ss-pane${tab === 'roles' ? ' is-flush' : ''}`} key={tab} role="tabpanel">
      {tab === 'roles' ? (
        <RolesEditor serverId={serverId} initialRole={roleId} />
      ) : tab === 'overview' ? (
        <div className="form-stack">
          <div className="icon-picker-row">
            <IconPicker value={icon} onChange={setIcon} fallback={{ name, accent }} />
            <div className="grow">
              <Field label="Nome" htmlFor="ss-name">
                <input id="ss-name" className="input" value={name} maxLength={LIMITS.serverNameMax} onChange={(e) => setName(e.target.value)} />
              </Field>
            </div>
          </div>
          <div className="field">
            <span className="label field-label">Cor</span>
            <Swatches value={accent} onChange={setAccent} />
          </div>
        </div>
      ) : tab === 'mate' ? (
        <ServerMateEditor serverId={serverId} />
      ) : tab === 'rpg' ? (
        <RpgSettings serverId={serverId} />
      ) : tab === 'sounds' ? (
        <ServerSoundsEditor serverId={serverId} />
      ) : tab === 'members' ? (
        <MemberAdmin serverId={serverId} />
      ) : (
        <BanList serverId={serverId} />
      )}
      </section>
    </Modal>
  );
}

export function Swatches({
  value,
  onChange,
  colors = ACCENTS,
  label = 'Cor',
  names,
}: {
  value: string;
  onChange: (v: string) => void;
  colors?: readonly string[];
  label?: string;
  names?: Record<string, string>;
}) {
  return (
    <div className="swatches" role="radiogroup" aria-label={label}>
      {colors.map((c) => (
        <button
          key={c}
          role="radio"
          aria-checked={value === c}
          aria-label={names?.[c] ?? c}
          title={names?.[c]}
          className={`swatch${value === c ? ' is-on' : ''}`}
          style={{ '--c': c } as React.CSSProperties}
          onClick={() => onChange(c)}
        />
      ))}
    </div>
  );
}

function MemberAdmin({ serverId }: { serverId: ID }) {
  const members = useStore(useShallow((s) => Object.values(s.members[serverId] ?? {})));
  const users = useStore((s) => s.users);
  const nameFor = (m: Member) => m.nick || users[m.userId]?.displayName || '';
  const ownerId = useStore((s) => s.servers[serverId]?.ownerId);
  const tops = useStore(useShallow((s) => members.map((m) => topFor(s, serverId, m.userId))));
  const top = new Map(members.map((m, i) => [m.userId, tops[i]]));
  return (
    <ul className="member-admin">
      {[...members]
        .sort((a, b) => (top.get(b.userId) ?? 0) - (top.get(a.userId) ?? 0) || nameFor(a).localeCompare(nameFor(b), 'pt-BR'))
        .map((m) => (
          <MemberAdminRow key={m.userId} serverId={serverId} userId={m.userId} owner={m.userId === ownerId} />
        ))}
    </ul>
  );
}

function MemberAdminRow({ serverId, userId, owner }: { serverId: ID; userId: ID; owner: boolean }) {
  const u = useStore((s) => s.users[userId]);
  const name = useStore((s) => nameOf(s, userId, serverId));
  const meId = useStore((s) => s.me?.id);
  const canNick = useStore((s) => s.me?.id === userId || (canI(s, serverId, 'manageNicks') && isAbove(s, serverId, userId)));
  const above = useStore((s) => isAbove(s, serverId, userId));
  const canKick = useStore((s) => canI(s, serverId, 'kick')) && above && userId !== meId;
  const canBan = useStore((s) => canI(s, serverId, 'ban')) && above && userId !== meId;
  return (
    <li>
      <Avatar user={u} size={34} />
      <span className="grow member-admin-who">
        <strong>
          {name}
          {owner && <Crown size={13} weight="fill" className="role-icon is-owner" aria-label="dono" />}
        </strong>
        <MemberRoleChips serverId={serverId} userId={userId} empty={<small className="mono">@{u?.username}</small>} />
      </span>
      {canNick && (
        <Button size="sm" variant="quiet" onClick={() => openModal({ kind: 'nick', serverId, userId })}>
          Apelido
        </Button>
      )}
      {canKick && (
        <Button
          size="sm"
          variant="quiet"
          className="is-danger"
          onClick={() =>
            openModal({
              kind: 'confirm',
              title: `Remover ${name}?`,
              body: 'A pessoa sai do servidor. Ela pode voltar se receber outro convite.',
              confirm: 'Remover',
              danger: true,
              onConfirm: () => kickMember(serverId, userId),
            })
          }
        >
          Remover
        </Button>
      )}
      {canBan && (
        <Button size="sm" variant="quiet" className="is-danger" onClick={() => openModal({ kind: 'ban', serverId, userId })}>
          Banir
        </Button>
      )}
    </li>
  );
}

/** Apelido de alguém (ou o meu) só neste servidor. O resto da Sintonia não muda. */
function NickModal({ serverId, userId, onClose }: { serverId: ID; userId: ID; onClose: () => void }) {
  const user = useStore((s) => s.users[userId]);
  const server = useStore((s) => s.servers[serverId]);
  const isMe = useStore((s) => s.me?.id === userId);
  const current = useStore((s) => s.members[serverId]?.[userId]?.nick ?? '');
  const [nick, setValue] = useState(current);
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const save = async (value: string) => {
    if (value.trim() === current) return onClose();
    setBusy(true);
    try {
      await setNick(serverId, userId, value.trim());
      onClose();
    } catch (err: any) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };
  return (
    <Modal
      title={isMe ? 'Seu apelido' : `Apelido de ${user.displayName}`}
      sub={`só em ${server?.name ?? 'este servidor'}`}
      onClose={onClose}
      width={420}
      footer={
        <>
          {current ? (
            <Button variant="quiet" onClick={() => save('')} disabled={busy}>
              Tirar apelido
            </Button>
          ) : (
            <Button variant="quiet" onClick={onClose}>
              Cancelar
            </Button>
          )}
          <Button variant="primary" onClick={() => save(nick)} loading={busy}>
            Salvar
          </Button>
        </>
      }
    >
      <form
        className="nick-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save(nick);
        }}
      >
        {/* como vai aparecer no chat e na lista, enquanto digita */}
        <div className="nick-tag" style={{ '--accent': user.accent } as React.CSSProperties}>
          <Avatar user={user} size={40} ring="var(--ink-3)" />
          <span>
            <strong>{nick.trim() || user.displayName}</strong>
            <small>{nick.trim() ? `${user.displayName} · @${user.username}` : `@${user.username}`}</small>
          </span>
        </div>
        <input className="input" value={nick} maxLength={LIMITS.nickMax} placeholder={user.displayName} onChange={(e) => setValue(e.target.value)} aria-label="Apelido" autoFocus />
        <p className="field-hint">Todo mundo do servidor vê. Em branco, volta para o nome do perfil.</p>
      </form>
    </Modal>
  );
}

function BanList({ serverId }: { serverId: ID }) {
  const [bans, setBans] = useState<ServerBan[] | null>(null);
  useEffect(() => {
    let alive = true;
    listBans(serverId)
      .then((b) => alive && setBans(b))
      .catch((err) => toast(err.message, 'error'));
    return () => {
      alive = false;
    };
  }, [serverId]);
  if (!bans) return <p className="field-hint">carregando…</p>;
  if (!bans.length) return <p className="field-hint">Ninguém foi banido. Para banir, use a aba Membros{isTouch() ? ', ou segure o dedo em cima da pessoa' : ' ou o botão direito na pessoa'}.</p>;
  return (
    <ul className="member-admin">
      {bans.map((b) => (
        <li key={b.user.id}>
          <Avatar user={b.user} size={34} />
          <span className="grow">
            <strong>{b.user.displayName}</strong>
            <small>
              <span className="mono">@{b.user.username}</span> · {fmtDate(b.createdAt)}
              {b.reason ? ` · ${b.reason}` : ''}
            </small>
          </span>
          <Button
            size="sm"
            variant="quiet"
            onClick={() =>
              unbanMember(serverId, b.user.id)
                .then(setBans)
                .catch((err) => toast(err.message, 'error'))
            }
          >
            Desfazer
          </Button>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------- confirmar ----
function Confirm({ onClose, modal }: { onClose: () => void; modal: Extract<ModalState, { kind: 'confirm' }> }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await modal.onConfirm();
      onClose();
    } catch (err: any) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };
  return (
    <Modal
      title={modal.title}
      onClose={onClose}
      width={420}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant={modal.danger ? 'danger' : 'primary'} onClick={go} loading={busy}>
            {modal.confirm}
          </Button>
        </>
      }
    >
      <p className="confirm-body">{modal.body}</p>
    </Modal>
  );
}

