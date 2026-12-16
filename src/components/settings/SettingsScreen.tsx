import {
  ArrowsOutCardinal,
  PersonArmsSpread,
  Bell,
  Broadcast,
  Camera,
  CaretLeft,
  CellTower,
  GameController,
  ImageSquare,
  Keyboard,
  Microphone,
  MusicNotes,
  PaintBrush,
  PlugsConnected,
  ShieldCheck,
  ShieldWarning,
  SignOut,
  UserCircle,
  X,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { BANNER_SIZE, LIMITS, PORTAL_COLORS, VOICE_EFFECTS, type Crop as CropBox, type Me, type VoiceEffect } from '../../../shared/protocol.ts';
import { signOut, updateMe, uploadProfileImage } from '../../lib/actions.ts';
import { apiBase } from '../../lib/api.ts';
import { useBack } from '../../lib/back.ts';
import { canKeepAwake } from '../../lib/awake.ts';
import { canShareScreen, isTouch, useDevice } from '../../lib/device.ts';
import { useCapabilities, useDevices } from '../../lib/hooks.ts';
import { cropToBlob, imageToAvatar, openPicked, pickImage, type PickedImage } from '../../lib/image.ts';
import { shrinkGif } from '../../lib/gif.ts';
import { usePresence } from '../../lib/motion.ts';
import { QUALITY, useSettings, type NoiseMode, type StreamQuality } from '../../lib/settings.ts';
import { play, playMateEdit, stopEditTrack, warmMateMusic } from '../../lib/sounds.ts';
import { MATE_MUSIC_MAX_BYTES, removeMateMusic, saveMateMusic } from '../../lib/mateMusic.ts';
import { EDIT_CLIP_S, EDIT_MS } from '../../lib/editTiming.ts';
import { openModal, setState, toast, useStore, type SettingsSection } from '../../lib/store.ts';
import { editOverlay, previewOverlay } from '../../lib/overlay.ts';
import { createDenoiser, DENOISE_SAMPLE_RATE, type Denoiser } from '../../lib/voice/denoise.ts';
import { meter, unmeter } from '../../lib/voice/levels.ts';
import { useVoice } from '../../lib/voice/engine.ts';
import { connectSpotify, disconnectSpotify, useSpotify } from '../../lib/spotify.ts';
import { checkForUpdate, downloadInstaller, downloadUpdate, installUpdate, removeOldCopy, useUpdate } from '../../lib/updates.ts';
import { renderMarkdown } from '../chat/markdown.tsx';
import { Portal } from '../fx/Portal.tsx';
import { EFFECT_INFO, TileFx, type FxPhase } from '../fx/VoiceFx.tsx';
import { Swatches } from '../modals/Modals.tsx';
import { ProfileCard } from '../profile/ProfileCard.tsx';
import { CroppedImg } from '../profile/Media.tsx';
import { ModerationPage } from '../safety/ModerationPage.tsx';
import { SecurityPage } from '../safety/SecurityPage.tsx';
import { openWhatsNew } from '../shell/WhatsNew.tsx';
import { privacyUrl, termsUrl } from '../../lib/safety.ts';
import { KeysPage } from './KeysPage.tsx';
import { PrivacyPage } from './PrivacyPage.tsx';
import { PushBlock } from './PushBlock.tsx';
import { Avatar, Button, Field, Kbd, Segmented, Slider, Switch, useFocusTrap, VuMeter } from '../ui/index.tsx';
import { AccessibilityPage } from './AccessibilityPage.tsx';
import { AUDIO_OPTIONS, EchoDiagram } from '../voice/GoLiveModal.tsx';
import { Block, Page } from './parts.tsx';
import { ThemeBlock } from './ThemeBlock.tsx';

const SECTIONS: { id: SettingsSection; label: string; icon: React.ReactNode; group: string }[] = [
  { id: 'account', label: 'Meu perfil', icon: <UserCircle size={18} weight="bold" />, group: 'Você' },
  { id: 'privacy', label: 'Privacidade', icon: <CellTower size={18} weight="bold" />, group: 'Você' },
  { id: 'security', label: 'Conta e segurança', icon: <ShieldCheck size={18} weight="bold" />, group: 'Você' },
  { id: 'moderation', label: 'Denúncias', icon: <ShieldWarning size={18} weight="bold" />, group: 'Você' },
  { id: 'voice', label: 'Voz e vídeo', icon: <Microphone size={18} weight="bold" />, group: 'App' },
  { id: 'stream', label: 'Transmissão', icon: <Broadcast size={18} weight="bold" />, group: 'App' },
  { id: 'overlay', label: 'Sobreposição no jogo', icon: <GameController size={18} weight="bold" />, group: 'App' },
  { id: 'notifications', label: 'Notificações', icon: <Bell size={18} weight="bold" />, group: 'App' },
  { id: 'appearance', label: 'Aparência', icon: <PaintBrush size={18} weight="bold" />, group: 'App' },
  { id: 'accessibility', label: 'Acessibilidade', icon: <PersonArmsSpread size={18} weight="bold" />, group: 'App' },
  { id: 'keys', label: 'Atalhos', icon: <Keyboard size={18} weight="bold" />, group: 'App' },
  { id: 'connection', label: 'Conexões e versão', icon: <PlugsConnected size={18} weight="bold" />, group: 'App' },
];

/**
 * Página com alterações não salvas pode segurar a saída: devolve true para
 * bloquear (e ela mesma avisa a pessoa, balançando a barra de salvar).
 */
let leaveGuard: (() => boolean) | null = null;
const tryLeave = (then: () => void) => {
  if (leaveGuard?.()) return false;
  then();
  return true;
};

/** O que não faz sentido neste aparelho fica fora da lista. */
const fits = (id: SettingsSection) =>
  id === 'overlay' ? Boolean(window.eloDesktop) : id === 'keys' ? !isTouch() : id === 'stream' ? canShareScreen() : true;
/** Igual à troca de página do AppShell. */
const PAGE_MS = 240;

export function SettingsScreen() {
  const open = useStore((s) => s.settingsOpen);
  const isAdmin = useStore((s) => Boolean(s.me?.isAdmin));
  const openReports = useStore((s) => s.openReports);
  const { item: section, leaving } = usePresence(open);
  // Celular: primeiro a lista, depois a página escolhida por cima dela.
  const phone = useDevice((s) => s.phone);
  const listing = useStore((s) => s.settingsList) && phone;
  const pane = usePresence(listing ? null : section, PAGE_MS);
  const viaList = useRef(false);
  if (listing) viaList.current = true;
  else if (!open) viaList.current = false;
  const toList = () => tryLeave(() => setState({ settingsList: true }));
  useBack(Boolean(open), () => close());
  useBack(Boolean(open) && phone && !listing && viaList.current, toList);
  const dialog = useRef<HTMLDivElement>(null);
  useFocusTrap(dialog, Boolean(open));
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !useStore.getState().modal && !useStore.getState().menu) tryLeave(() => setState({ settingsOpen: null }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const close = () => tryLeave(() => setState({ settingsOpen: null, settingsList: false }));
  if (!section) return null;
  const go = (id: SettingsSection) => (id !== section || listing) && tryLeave(() => setState({ settingsOpen: id, settingsList: false }));

  return (
    <div ref={dialog} className={`settings${leaving ? ' is-leaving' : ''}`} role="dialog" aria-modal="true" aria-label="Configurações">
      <nav className="settings-nav" aria-hidden={(phone && !listing) || undefined}>
        <div className="settings-nav-inner">
          {phone && (
            <header className="settings-bar is-list">
              <h1>Configurações</h1>
              <button onClick={close} aria-label="Fechar configurações">
                <X size={20} weight="bold" />
              </button>
            </header>
          )}
          {['Você', 'App'].map((group) => (
            <div key={group} className="settings-group">
              <p className="label">{group}</p>
              {SECTIONS.filter((s) => s.group === group && fits(s.id) && (s.id !== 'moderation' || isAdmin)).map((s) => (
                <button key={s.id} className={`settings-link${section === s.id && !phone ? ' is-active' : ''}`} onClick={() => go(s.id)}>
                  {s.icon}
                  <span>{s.label}</span>
                  {s.id === 'moderation' && openReports > 0 && <span className="settings-badge mono">{openReports}</span>}
                </button>
              ))}
            </div>
          ))}
          <div className="settings-group">
            <button className="settings-link is-danger" onClick={() => tryLeave(() => signOut())}>
              <SignOut size={18} weight="bold" />
              Sair da conta
            </button>
          </div>
          <p className="settings-version mono">
            sintonia {__APP_VERSION__} · {window.eloDesktop ? (window.eloDesktop.store ? 'store' : 'desktop') : 'web'}
            <span className="settings-legal">
              <button onClick={openWhatsNew}>novidades</button>
              <a href={termsUrl()} target="_blank" rel="noreferrer">
                regras
              </a>
              <a href={privacyUrl()} target="_blank" rel="noreferrer">
                privacidade
              </a>
            </span>
          </p>
        </div>
      </nav>
      {pane.item && (
      <div className={`settings-content${pane.leaving ? ' is-leaving' : ''}${viaList.current ? ' is-pushed' : ''}`} data-swipe-back={phone || undefined}>
        {phone && (
          <header className="settings-bar">
            <button onClick={viaList.current ? toList : close}>
              <CaretLeft size={20} weight="bold" />
              {viaList.current ? 'Configurações' : 'Voltar'}
            </button>
          </header>
        )}
        <div className="settings-page" key={section}>
          {section === 'account' && <AccountPage />}
          {section === 'privacy' && <PrivacyPage />}
          {section === 'security' && <SecurityPage />}
          {section === 'moderation' && isAdmin && <ModerationPage />}
          {section === 'voice' && <VoicePage />}
          {section === 'stream' && <StreamPage />}
          {section === 'overlay' && <OverlayPage />}
          {section === 'notifications' && <NotificationsPage />}
          {section === 'appearance' && <AppearancePage />}
          {section === 'accessibility' && <AccessibilityPage />}
          {section === 'keys' && <KeysPage />}
          {section === 'connection' && <ConnectionPage />}
        </div>
        <button className="settings-close" onClick={close} aria-label="Fechar configurações">
          <X size={20} weight="bold" />
          <Kbd>Esc</Kbd>
        </button>
      </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------ conta ------
type ProfileDraft = Pick<Me, 'displayName' | 'bio' | 'statusText' | 'accent' | 'avatar' | 'avatarAnim' | 'banner' | 'portalColor' | 'voiceEffect'>;
const draftOf = (me: Me): ProfileDraft => ({
  displayName: me.displayName,
  bio: me.bio,
  statusText: me.statusText ?? '',
  accent: me.accent,
  avatar: me.avatar,
  avatarAnim: me.avatarAnim ?? null,
  banner: me.banner ?? null,
  portalColor: me.portalColor ?? PORTAL_COLORS[0],
  voiceEffect: me.voiceEffect ?? 'portal',
});
const DRAFT_KEYS = ['displayName', 'bio', 'statusText', 'accent', 'avatar', 'avatarAnim', 'banner', 'portalColor', 'voiceEffect'] as const;
/** foto animada e banner são objetos: compara pelo conteúdo */
const same = (a: unknown, b: unknown) => a === b || (a != null && b != null && typeof a === 'object' && JSON.stringify(a) === JSON.stringify(b));

/**
 * Escolher o efeito de entrada/saída: cada cartão é uma salinha em miniatura
 * com você entrando (ou saindo) daquele jeito. Clicar escolhe e mostra de novo.
 */
function EffectPicker({
  user,
  value,
  color,
  onChange,
}: {
  user: Pick<Me, 'displayName' | 'accent' | 'avatar'>;
  value: VoiceEffect;
  color: string;
  onChange: (v: VoiceEffect) => void;
}) {
  const [phase, setPhase] = useState<FxPhase>('in');
  const [takes, setTakes] = useState<Record<string, number>>({});
  const replay = (e: VoiceEffect) => setTakes((t) => ({ ...t, [e]: (t[e] ?? 0) + 1 }));
  return (
    <div className="field">
      <div className="fx-picker-head">
        <span className="label field-label">Como você entra e sai da sala</span>
        <Segmented
          label="Ver entrada ou saída"
          value={phase}
          onChange={(p) => {
            setPhase(p);
            setTakes((t) => Object.fromEntries(VOICE_EFFECTS.map((e) => [e, (t[e] ?? 0) + 1])));
          }}
          options={[
            { value: 'in', label: 'Entrada' },
            { value: 'out', label: 'Saída' },
          ]}
        />
      </div>
      <div className="fx-picker" role="radiogroup" aria-label="Efeito de entrada e saída">
        {VOICE_EFFECTS.map((effect) => (
          <div key={effect} className={`fx-card${value === effect ? ' is-on' : ''}`}>
            <button
              className="fx-card-hit"
              role="radio"
              aria-checked={value === effect}
              aria-label={EFFECT_INFO[effect].name}
              onClick={() => {
                onChange(effect);
                replay(effect);
                play(phase === 'in' ? 'selfJoin' : 'selfLeave', effect);
              }}
            />
            <div className="fx-card-stage">
              <div
                key={`${phase}-${takes[effect] ?? 0}`}
                className={`tile fx-${effect} ${phase === 'in' ? 'is-arriving' : 'is-leaving'}`}
                style={{ '--accent': user.accent, '--portal-c': color } as React.CSSProperties}
              >
                <TileFx effect={effect} phase={phase} />
                <div className="tile-avatar">
                  <Avatar user={user} size={30} ring="var(--ink-1)" />
                </div>
                <div className="tile-foot">
                  <span className="tile-name">{user.displayName}</span>
                </div>
              </div>
            </div>
            <span className="fx-card-name">{EFFECT_INFO[effect].name}</span>
            <span className="fx-card-desc">{EFFECT_INFO[effect].tagline}</span>
            <button className="fx-card-replay" onClick={() => replay(effect)}>
              ver de novo
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

const PORTAL_NAMES: Record<string, string> = {
  '#8BE04E': 'Verde portal',
  '#45D4C8': 'Ciano',
  '#4C8DF6': 'Azul',
  '#8E7CF0': 'Roxo',
  '#D6409F': 'Magenta',
  '#E5484D': 'Vermelho',
  '#F2784B': 'Laranja',
  '#FFB020': 'Âmbar',
};

/** Prévia de como você chega numa sala: o mini portal abre e você sai dele. */
function PortalArrival({ user, color }: { user: Pick<Me, 'displayName' | 'accent' | 'avatar'>; color: string }) {
  const [take, setTake] = useState(0);
  return (
    <div className="portal-preview">
      <ul className="voice-users" key={`${color}-${take}`}>
        <li className="is-arriving" style={{ '--portal-c': color } as React.CSSProperties}>
          <div className="voice-user">
            <span className="voice-user-avatar">
              <Portal size={34} mini className="arrive-portal" />
              <Avatar user={user} size={22} />
            </span>
            <span className="voice-user-name">{user.displayName}</span>
          </div>
        </li>
      </ul>
      <button className="link-btn" onClick={() => setTake((n) => n + 1)}>
        ver de novo
      </button>
    </div>
  );
}

function AccountPage() {
  const me = useStore((s) => s.me)!;
  const status = useStore((s) => s.presence[s.me!.id] ?? 'online');
  const [draft, setDraft] = useState<ProfileDraft>(() => draftOf(me));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [nudge, setNudge] = useState(0);

  // Se o perfil mudar por fora (outra janela, outro PC), os campos que a pessoa
  // não mexeu acompanham; o que ela está editando fica como está.
  const prevMe = useRef(me);
  useEffect(() => {
    const before = draftOf(prevMe.current);
    const now = draftOf(me);
    prevMe.current = me;
    setDraft((d) => {
      const next = { ...d };
      for (const k of DRAFT_KEYS) if (same(d[k], before[k])) (next as any)[k] = now[k];
      return next;
    });
  }, [me]);

  const current = draftOf(me);
  const changed = DRAFT_KEYS.filter((k) => !same(draft[k], current[k]));
  const dirty = changed.length > 0;
  const valid = draft.displayName.trim().length > 0;
  const edit = (patch: Partial<ProfileDraft>) => {
    setError(null);
    setDraft((d) => ({ ...d, ...patch }));
  };

  const save = async () => {
    if (!dirty || !valid || busy) return;
    setBusy(true);
    setError(null);
    const patch: Partial<ProfileDraft> = {};
    for (const k of changed) (patch as any)[k] = typeof draft[k] === 'string' && k !== 'avatar' ? (draft[k] as string).trim() : draft[k];
    try {
      const updated = await updateMe(patch);
      setDraft(draftOf(updated));
      toast('Perfil salvo.', 'ok');
    } catch (err: any) {
      setError({ field: err.field, message: err.message });
    }
    setBusy(false);
  };
  const discard = () => {
    setDraft(current);
    setError(null);
  };

  // Segura a saída das configurações com alteração pendente: balança a barra.
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => {
    leaveGuard = () => {
      if (!dirtyRef.current) return false;
      setNudge((n) => n + 1);
      return true;
    };
    return () => {
      leaveGuard = null;
    };
  }, []);

  // Ctrl+S salva.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // A imagem escolhida fica guardada enquanto a tela está aberta, para dar
  // para voltar ao recorte ("Ajustar recorte") sem escolher o arquivo de novo.
  const session = useRef<Partial<Record<'avatar' | 'banner', { picked: PickedImage; crop: CropBox }>>>({});
  useEffect(
    () => () => {
      for (const v of Object.values(session.current)) URL.revokeObjectURL(v.picked.url);
    },
    [],
  );

  const choose = async (slot: 'avatar' | 'banner', again = false) => {
    let picked = again ? session.current[slot]?.picked : undefined;
    if (!picked) {
      const file = await pickImage();
      if (!file) return;
      try {
        picked = await openPicked(file);
      } catch (err: any) {
        return toast(err.message, 'error');
      }
    }
    const p = picked;
    openModal({
      kind: 'crop',
      shape: slot,
      image: p,
      initial: again ? session.current[slot]?.crop : undefined,
      onDone: async (crop) => {
        // GIF grande demais: recorta e diminui num GIF novo, ainda animado.
        // Só congela no primeiro quadro se nem assim couber.
        const tooBig = p.animated && p.file.size > LIMITS.profileAnimBytesMax;
        let src: { file: Blob; width: number; height: number; crop: CropBox } = { file: p.file, width: p.width, height: p.height, crop };
        let anim = p.animated;
        if (tooBig) {
          const shrunk = await shrinkGif(p.file, crop, shrinkSizes(slot, crop, p), LIMITS.profileAnimBytesMax).catch(() => null);
          if (shrunk) src = { file: shrunk.blob, width: shrunk.width, height: shrunk.height, crop: { x: 0, y: 0, w: 1, h: 1 } };
          else anim = false;
        }
        const media = async () => {
          const up = await uploadProfileImage(src.file, src.width, src.height);
          return { id: up.id, url: up.url, width: src.width, height: src.height, crop: src.crop, animated: true };
        };
        if (slot === 'avatar') {
          const avatar = await imageToAvatar(p.file, 160, crop);
          edit({ avatar, avatarAnim: anim ? await media() : null });
        } else if (anim) {
          edit({ banner: await media() });
        } else {
          const { width, height } = BANNER_SIZE;
          const up = await uploadProfileImage(await cropToBlob(p.file, crop, width, height, LIMITS.bannerBytesMax), width, height);
          edit({ banner: { id: up.id, url: up.url, width, height, crop: { x: 0, y: 0, w: 1, h: 1 }, animated: false } });
        }
        const prev = session.current[slot];
        if (prev && prev.picked !== p) URL.revokeObjectURL(prev.picked.url);
        session.current[slot] = { picked: p, crop };
        if (tooBig && !anim) toast(`Esse GIF passa de ${LIMITS.profileAnimBytesMax / 1024 / 1024} MB e não deu para diminuir, então ficou parado (o primeiro quadro).`, 'info');
      },
    });
  };

  const errFor = (field: string) => (error?.field === field ? error.message : null);

  return (
    <Page title="Meu perfil" lead="É assim que a galera te vê. A prévia muda enquanto você edita.">
      <div className="account">
        <div className="account-form">
          <Block title="Perfil">
            <div className="form-stack">
              <div className="avatar-edit">
                <Avatar user={{ ...me, ...draft }} size={56} ring="var(--ink-2)" animate />
                <div className="avatar-edit-actions">
                  <Button size="sm" variant="ghost" icon={<Camera size={15} weight="bold" />} onClick={() => choose('avatar')}>
                    {draft.avatar ? 'Trocar foto' : 'Escolher foto'}
                  </Button>
                  {draft.avatar && session.current.avatar && (
                    <Button size="sm" variant="quiet" onClick={() => choose('avatar', true)}>
                      Ajustar recorte
                    </Button>
                  )}
                  {draft.avatar && (
                    <Button size="sm" variant="quiet" onClick={() => edit({ avatar: null, avatarAnim: null })}>
                      Remover
                    </Button>
                  )}
                  <p className="field-hint">
                    PNG, JPG, WEBP ou GIF. Você escolhe o pedaço; GIF fica animado quando abrem seu perfil (até {LIMITS.profileAnimBytesMax / 1024 / 1024} MB).
                  </p>
                </div>
              </div>

              <div className="field">
                <span className="label field-label">Banner</span>
                <div className="banner-edit">
                  <button
                    type="button"
                    className={`banner-edit-tile${draft.banner ? ' has-image' : ''}`}
                    style={{ '--accent': draft.accent } as CSSProperties}
                    onClick={() => choose('banner')}
                    aria-label={draft.banner ? 'Trocar banner' : 'Escolher banner'}
                  >
                    {draft.banner ? (
                      <CroppedImg media={draft.banner} />
                    ) : (
                      <span className="banner-edit-empty">
                        <ImageSquare size={18} weight="bold" />
                        imagem ou GIF
                      </span>
                    )}
                  </button>
                  <div className="avatar-edit-actions">
                    <Button size="sm" variant="ghost" icon={<ImageSquare size={15} weight="bold" />} onClick={() => choose('banner')}>
                      {draft.banner ? 'Trocar banner' : 'Escolher banner'}
                    </Button>
                    {draft.banner && session.current.banner && (
                      <Button size="sm" variant="quiet" onClick={() => choose('banner', true)}>
                        Ajustar recorte
                      </Button>
                    )}
                    {draft.banner && (
                      <Button size="sm" variant="quiet" onClick={() => edit({ banner: null })}>
                        Remover
                      </Button>
                    )}
                  </div>
                </div>
                <p className="field-hint">Fica no topo do seu perfil, no formato 3 por 1. Sem banner, vale a sua cor.</p>
              </div>

              <Field label="Nome de exibição" htmlFor="me-name" error={errFor('displayName')}>
                <CountedInput
                  id="me-name"
                  value={draft.displayName}
                  max={LIMITS.displayNameMax}
                  onChange={(displayName) => edit({ displayName })}
                />
              </Field>

              <Field
                label="Recado"
                htmlFor="me-status"
                error={errFor('statusText')}
                hint="Aparece embaixo do seu nome na lista de membros e no seu perfil."
              >
                <CountedInput
                  id="me-status"
                  value={draft.statusText}
                  max={LIMITS.statusTextMax}
                  placeholder="Jogando CS, estudando, volto às 22h…"
                  onChange={(statusText) => edit({ statusText })}
                  clearable
                />
              </Field>

              <Field label="Sobre você" htmlFor="me-bio" error={errFor('bio')} hint={<>Aceita <code>**negrito**</code>, <code>*itálico*</code> e links.</>}>
                <div className="counted">
                  <textarea
                    id="me-bio"
                    className="textarea"
                    value={draft.bio}
                    maxLength={LIMITS.bioMax}
                    rows={3}
                    onChange={(e) => edit({ bio: e.target.value })}
                    placeholder="Main suporte, nunca carrega ninguém."
                  />
                  <Counter value={draft.bio} max={LIMITS.bioMax} />
                </div>
              </Field>

              <div className="field">
                <span className="label field-label">Sua cor</span>
                <Swatches value={draft.accent} onChange={(accent) => edit({ accent })} />
                <p className="field-hint">Pinta seu nome no chat, o fundo do perfil e o seu balãozinho de fala.</p>
              </div>

              <EffectPicker user={{ ...me, ...draft }} value={draft.voiceEffect} color={draft.portalColor} onChange={(voiceEffect) => edit({ voiceEffect })} />

              <div className={`field${draft.voiceEffect === 'portal' ? '' : ' is-muted'}`}>
                <span className="label field-label">Cor do portal</span>
                <Swatches
                  value={draft.portalColor}
                  onChange={(portalColor) => edit({ portalColor })}
                  colors={PORTAL_COLORS}
                  label="Cor do portal"
                  names={PORTAL_NAMES}
                />
                <PortalArrival user={{ ...me, ...draft }} color={draft.portalColor} />
                <p className="field-hint">É dele que você sai quando entra numa sala de voz. Todo mundo vê.</p>
              </div>
            </div>
          </Block>

        </div>

        <aside className="account-preview">
          <p className="label">prévia</p>
          <ProfileCard
            user={{ ...me, ...draft }}
            status={status}
            bio={draft.bio.trim() ? renderMarkdown(draft.bio, me.username) : null}
            onAvatarClick={() => choose('avatar')}
            onBannerClick={() => choose('banner')}
          />
        </aside>
      </div>

      <SaveBar
        show={dirty}
        nudge={nudge}
        busy={busy}
        canSave={valid}
        error={error && !error.field ? error.message : !valid ? 'O nome de exibição não pode ficar vazio.' : null}
        onSave={save}
        onDiscard={discard}
      />
    </Page>
  );
}

function Counter({ value, max }: { value: string; max: number }) {
  const left = max - value.length;
  return <span className={`counter mono${left <= 10 ? ' is-low' : ''}`}>{left}</span>;
}

function CountedInput({
  id,
  value,
  max,
  onChange,
  placeholder,
  clearable,
}: {
  id: string;
  value: string;
  max: number;
  onChange: (v: string) => void;
  placeholder?: string;
  clearable?: boolean;
}) {
  return (
    <div className="counted">
      <input id={id} className="input" value={value} maxLength={max} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {clearable && value ? (
        <button type="button" className="counted-clear" onClick={() => onChange('')} aria-label="Limpar">
          <X size={13} weight="bold" />
        </button>
      ) : (
        <Counter value={value} max={max} />
      )}
    </div>
  );
}

/** Barra que sobe quando há alteração não salva. Balança se a pessoa tenta sair. */
function SaveBar({
  show,
  nudge,
  busy,
  canSave,
  error,
  onSave,
  onDiscard,
}: {
  show: boolean;
  nudge: number;
  busy: boolean;
  canSave: boolean;
  error: string | null;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const { item, leaving } = usePresence(show ? true : null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!nudge || !ref.current) return;
    const el = ref.current;
    el.classList.remove('is-nudged');
    void el.offsetWidth; // reinicia a animação
    el.classList.add('is-nudged');
  }, [nudge]);
  if (!item) return null;
  return (
    <div ref={ref} className={`savebar${leaving ? ' is-leaving' : ''}`} role="region" aria-label="Alterações não salvas">
      <span className="savebar-text">{error ?? 'Você tem alterações não salvas.'}</span>
      <Button variant="quiet" size="sm" onClick={onDiscard} disabled={busy}>
        Desfazer
      </Button>
      <Button variant="primary" size="sm" onClick={onSave} loading={busy} disabled={!canSave}>
        Salvar
      </Button>
    </div>
  );
}

// -------------------------------------------------------- voz e vídeo ----
function VoicePage() {
  const s = useSettings();
  const devices = useDevices();
  const inVoice = useVoice((v) => Boolean(v.channelId));
  const [listening, setListening] = useState(false);
  useMicTest(listening);

  return (
    <Page title="Voz e vídeo" lead="Vale para todos os servidores. Muda na hora, mesmo no meio da conversa.">
      {canKeepAwake() && (
        <Block title="Durante a conversa">
          <Switch
            label="Manter a tela acesa"
            description="Com a tela apagada, muitos celulares cortam o microfone."
            checked={s.keepAwake}
            onChange={(v) => s.set({ keepAwake: v })}
          />
        </Block>
      )}
      <Block title="Dispositivos">
        <div className="form-row">
          <Field label="Microfone" htmlFor="dev-in">
            <select id="dev-in" className="select" value={s.inputDeviceId} onChange={(e) => s.set({ inputDeviceId: e.target.value })}>
              <option value="default">Padrão do sistema</option>
              {devices.inputs
                .filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications')
                .map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || 'Microfone'}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Saída de som" htmlFor="dev-out">
            <select id="dev-out" className="select" value={s.outputDeviceId} onChange={(e) => s.set({ outputDeviceId: e.target.value })}>
              <option value="default">Padrão do sistema</option>
              {devices.outputs
                .filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications')
                .map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || 'Alto-falante'}
                  </option>
                ))}
            </select>
          </Field>
        </div>
        <div className="form-row">
          <Field label="Volume do microfone">
            <Slider label="Volume do microfone" value={s.inputGain} min={0} max={2} onChange={(v) => s.set({ inputGain: v })} marks={[1]} />
          </Field>
          <Field label="Teste">
            <div className="mic-test">
              <VuMeter levelKey="input" segments={22} threshold={s.autoSensitivity ? undefined : s.sensitivity} />
              <Button size="sm" variant={listening ? 'primary' : 'ghost'} onClick={() => setListening((v) => !v)}>
                {listening ? 'Parar' : 'Ouvir meu mic'}
              </Button>
            </div>
          </Field>
        </div>
      </Block>

      <Block title="Sensibilidade">
        <Switch
          label="Ajustar sozinho"
          description="A Sintonia mede o ruído do seu quarto e só abre o microfone quando você fala."
          checked={s.autoSensitivity}
          onChange={(v) => s.set({ autoSensitivity: v })}
        />
        {!s.autoSensitivity && (
          <div className="sensitivity">
            <VuMeter levelKey="input" segments={30} threshold={s.sensitivity} />
            <Slider label="Limiar" value={s.sensitivity} onChange={(v) => s.set({ sensitivity: v })} format={(v) => `${Math.round(v * 60 - 60)} dB`} />
            <p className="field-hint">Fale normalmente: o medidor precisa passar da marca branca. Abaixo dela, sai silêncio.</p>
          </div>
        )}
      </Block>

      <Block title="Redução de ruído">
        <div className="audio-options noise-options" role="radiogroup" aria-label="Redução de ruído">
          {NOISE_OPTIONS.map((o) => (
            <button
              key={o.value}
              role="radio"
              aria-checked={s.noiseMode === o.value}
              className={`audio-option${s.noiseMode === o.value ? ' is-on' : ''}`}
              onClick={() => s.set({ noiseMode: o.value })}
            >
              <span className="audio-radio" />
              <span className="grow">
                <span className="audio-title">
                  {o.title}
                  {o.tag && <span className="audio-tag label">{o.tag}</span>}
                </span>
                <span className="audio-body">{o.body}</span>
              </span>
            </button>
          ))}
        </div>
        <NoiseStatus />
        <p className="field-hint">Para ouvir a diferença, use <b>Ouvir meu mic</b> lá em cima e digite no teclado enquanto fala.</p>
      </Block>

      <Block title="Processamento">
        <Switch label="Cancelamento de eco" description="Impede que as vozes da Sintonia voltem pelo seu microfone. Desligue só se usar fone fechado." checked={s.echoCancellation} onChange={(v) => s.set({ echoCancellation: v })} />
        {s.echoCancellation && (
          <Switch
            label="Barrar o som de outros programas"
            description="Uma chamada em outro app, o jogo ou a música, quando vaza do fone para o microfone. A Sintonia percebe que não é você e não abre o microfone."
            checked={s.leakGuard}
            onChange={(v) => s.set({ leakGuard: v })}
          />
        )}
        <LeakStatus />
        <Switch label="Ganho automático" description="Nivela a voz quando você se afasta ou chega perto do mic." checked={s.autoGainControl} onChange={(v) => s.set({ autoGainControl: v })} />
      </Block>

      <CameraBlock />
      {inVoice && <p className="settings-foot">Você está numa sala de voz: as mudanças já valem para quem está te ouvindo.</p>}
    </Page>
  );
}

/** O que está rodando de verdade no mic durante a call (a IA pode não carregar). */
function NoiseStatus() {
  const noise = useVoice((v) => v.noise);
  const wanted = useSettings((s) => s.noiseMode);
  if (!noise) return null;
  const text =
    noise === 'ai'
      ? 'Na call agora: IA de ruído ligada.'
      : noise === 'browser'
        ? wanted === 'ai'
          ? 'Na call agora: a IA não carregou neste PC, então está usando o filtro padrão.'
          : 'Na call agora: filtro padrão.'
        : 'Na call agora: sem redução de ruído.';
  return <p className={`noise-status is-${noise}${noise === 'browser' && wanted === 'ai' ? ' is-fallback' : ''}`}>{text}</p>;
}

/** Só fala quando há algo a dizer: está segurando, ou este navegador não consegue. */
function LeakStatus() {
  const leak = useVoice((v) => v.leak);
  if (leak === 'holding') return <p className="noise-status is-ai">Na call agora: tem som do PC entrando no seu microfone. A Sintonia está segurando.</p>;
  if (leak === 'unsupported') return <p className="noise-status is-fallback">Este navegador não consegue barrar outros programas. No aplicativo para Windows funciona.</p>;
  return null;
}

const NOISE_OPTIONS: { value: NoiseMode; title: string; body: string; tag?: string }[] = [
  {
    value: 'ai',
    title: 'Forte (IA)',
    body: 'Uma rede neural no seu aparelho separa a sua voz do resto: teclado, gente falando ao fundo, cachorro, ventilador. Nada do seu áudio é mandado para analisar.',
    tag: 'recomendado',
  },
  { value: 'standard', title: 'Padrão', body: 'O filtro do próprio navegador. Pega ruído constante (ventilador, chiado), mas deixa passar teclado e vozes.' },
  { value: 'off', title: 'Desligada', body: 'O microfone vai cru. Bom para microfone de estúdio em sala silenciosa, ou para cantar.' },
];

/** Abre o mic com as configurações atuais só para o medidor (e, se pedir, te devolve o som). */
function useMicTest(listen: boolean) {
  const s = useSettings();
  useEffect(() => {
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let denoiser: Denoiser | null = null;
    let cancelled = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: s.inputDeviceId !== 'default' ? { exact: s.inputDeviceId } : undefined,
            echoCancellation: s.echoCancellation,
            noiseSuppression: s.noiseMode === 'standard',
            autoGainControl: s.autoGainControl,
          },
        });
        if (cancelled) return stream.getTracks().forEach((t) => t.stop());
        // Mesmo caminho da chamada: o que você ouve aqui é o que a galera ouve.
        ctx = new AudioContext({ sampleRate: DENOISE_SAMPLE_RATE });
        const src = ctx.createMediaStreamSource(stream);
        const gain = ctx.createGain();
        gain.gain.value = s.inputGain;
        const dest = ctx.createMediaStreamDestination();
        if (s.noiseMode === 'ai') {
          denoiser = await createDenoiser(ctx).catch(() => null);
          if (cancelled) return;
        }
        if (denoiser) src.connect(denoiser.node).connect(gain);
        else src.connect(gain);
        gain.connect(dest);
        if (listen) {
          const sink = s.outputDeviceId === 'default' ? '' : s.outputDeviceId;
          await (ctx as any).setSinkId?.(sink).catch(() => {});
          gain.connect(ctx.destination);
        }
        meter('input', dest.stream);
      } catch {}
    })();
    return () => {
      cancelled = true;
      unmeter('input');
      stream?.getTracks().forEach((t) => t.stop());
      denoiser?.destroy();
      ctx?.close().catch(() => {});
    };
  }, [listen, s.inputDeviceId, s.outputDeviceId, s.echoCancellation, s.noiseMode, s.autoGainControl, s.inputGain]);
}

function CameraBlock() {
  const s = useSettings();
  const devices = useDevices();
  const [preview, setPreview] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!preview) return;
    let stream: MediaStream | null = null;
    navigator.mediaDevices
      .getUserMedia({ video: { deviceId: s.cameraDeviceId ? { exact: s.cameraDeviceId } : undefined, width: { ideal: 640 } } })
      .then((st) => {
        stream = st;
        if (video.current) video.current.srcObject = st;
      })
      .catch(() => toast('Não consegui abrir a câmera.', 'error'));
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, [preview, s.cameraDeviceId]);
  return (
    <Block title="Câmera">
      <div className="camera-row">
        <div className="camera-preview">
          {preview ? <video ref={video} autoPlay muted playsInline /> : <span className="label">câmera desligada</span>}
        </div>
        <div className="grow form-stack">
          <Field label="Câmera" htmlFor="dev-cam">
            <select id="dev-cam" className="select" value={s.cameraDeviceId} onChange={(e) => s.set({ cameraDeviceId: e.target.value })}>
              <option value="">Padrão do sistema</option>
              {devices.cameras.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || 'Câmera'}
                </option>
              ))}
            </select>
          </Field>
          <div>
            <Button variant="ghost" onClick={() => setPreview((v) => !v)}>
              {preview ? 'Desligar prévia' : 'Testar câmera'}
            </Button>
          </div>
        </div>
      </div>
    </Block>
  );
}

// --------------------------------------------------------- transmissão ---
function StreamPage() {
  const s = useSettings();
  const caps = useCapabilities();
  return (
    <Page
      title="Transmissão"
      lead={
        <>
          Quando você transmite um jogo, a Sintonia manda o som dele numa trilha separada da sua voz. Escolha aqui o que entra
          nessa trilha — é o padrão do botão <b>Transmitir</b>, e dá para trocar na hora de entrar ao vivo.
        </>
      }
    >
      <div className="why-echo">
        <h3>Por que a voz voltava?</h3>
        <p>
          O jeito comum de capturar o som do PC grava <b>tudo</b> que sai no seu fone — inclusive seus amigos falando na
          chamada. Aí a transmissão leva a voz deles de volta para eles, com atraso. A Sintonia usa a captura por aplicativo do
          Windows: pega só o processo do jogo (ou tudo, menos a própria Sintonia).
        </p>
      </div>

      <Block
        title="Som da transmissão"
        aside={
          caps.desktop ? (
            <span className={`cap-chip${caps.appAudio ? ' is-ok' : ''}`}>{caps.appAudio ? 'captura por app disponível' : 'captura por app indisponível'}</span>
          ) : (
            <span className="cap-chip">versão web</span>
          )
        }
      >
        <div className="stream-settings">
          <div className="audio-options" role="radiogroup" aria-label="Som padrão da transmissão">
            {AUDIO_OPTIONS.map((o) => {
              const disabled = (o.value === 'app' || o.value === 'system') && !caps.appAudio;
              return (
                <button
                  key={o.value}
                  role="radio"
                  aria-checked={s.streamAudioMode === o.value}
                  disabled={disabled}
                  className={`audio-option${s.streamAudioMode === o.value ? ' is-on' : ''}${o.warn ? ' is-warn' : ''}`}
                  onClick={() => s.set({ streamAudioMode: o.value })}
                >
                  <span className="audio-radio" />
                  <span className="grow">
                    <span className="audio-title">
                      {o.title}
                      {o.tag && <span className="audio-tag label">{o.tag}</span>}
                    </span>
                    <span className="audio-body">{o.body}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <EchoDiagram mode={s.streamAudioMode} />
        </div>
        {!caps.desktop && <p className="field-hint">No navegador, transmita uma aba com "compartilhar áudio da aba" — o resultado é o mesmo: sem eco.</p>}
      </Block>

      <Block title="Volume do jogo na transmissão">
        <Slider label="Volume do jogo na transmissão" value={s.streamGameVolume} min={0} max={1.5} onChange={(v) => s.set({ streamGameVolume: v })} marks={[1]} />
        <p className="field-hint">Se o jogo estiver abafando sua voz para quem assiste, baixe aqui. Não muda o volume que você escuta.</p>
      </Block>

      <Block title="Qualidade padrão">
        <Segmented
          label="Qualidade padrão"
          value={s.streamQuality}
          onChange={(q: StreamQuality) => s.set({ streamQuality: q })}
          options={(Object.keys(QUALITY) as StreamQuality[]).map((q) => ({ value: q, label: QUALITY[q].label }))}
        />
        <p className="field-hint">
          1080p a 60 usa uns {Math.round(QUALITY['1080p60'].bitrate / 1_000_000)} Mbps de upload <b>por pessoa assistindo</b> (a malha manda uma cópia para cada um).
        </p>
      </Block>

      <Block title="Quando eu assisto">
        <Field label="Volume padrão das transmissões">
          <Slider label="Volume padrão das transmissões" value={s.watchVolume} onChange={(v) => s.set({ watchVolume: v })} />
        </Field>
      </Block>
    </Page>
  );
}

// ------------------------------------------------------- sobreposição ----
const CORNERS: { value: 'tl' | 'tr' | 'bl' | 'br'; label: string }[] = [
  { value: 'tl', label: 'Cima, esquerda' },
  { value: 'tr', label: 'Cima, direita' },
  { value: 'bl', label: 'Baixo, esquerda' },
  { value: 'br', label: 'Baixo, direita' },
];

/** Tamanho da sobreposição numa tela Full HD, em fração da tela (a caixinha do desenho). */
const OV_W = 320 / 1920;
const OV_H = 302 / 1080;
const OV_MARGIN = 18 / 1920;

/**
 * O desenho da tela, com a caixinha da sobreposição para arrastar. Serve sem jogo
 * aberto, e também para quem joga com o mouse preso no meio da tela. Soltou perto
 * de um canto, ela encaixa no canto; em outro lugar, fica onde soltou (presa à
 * borda mais próxima, como quando arrasta na tela de verdade).
 */
function OverlayMap() {
  const s = useSettings();
  const box = useRef<HTMLDivElement>(null);
  // onde o mouse pegou a caixinha fica num ref: um arrasto rápido não espera o React redesenhar
  const grab = useRef<{ dx: number; dy: number } | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const from = (): { x: number; y: number } => {
    const p = s.overlayPos;
    if (p) return { x: p.right ? p.x - OV_W : p.x, y: p.bottom ? p.y - OV_H : p.y };
    const c = s.overlayCorner;
    return { x: c.endsWith('r') ? 1 - OV_W - OV_MARGIN : OV_MARGIN, y: c.startsWith('b') ? 1 - OV_H - OV_MARGIN * 1.8 : OV_MARGIN * 1.8 };
  };
  const at = drag ?? from();
  const clamp = (n: number, max: number) => Math.min(Math.max(n, 0), max);
  const place = (e: React.PointerEvent, d: { dx: number; dy: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width - d.dx, 1 - OV_W), y: clamp((e.clientY - r.top) / r.height - d.dy, 1 - OV_H) };
  };
  const drop = (p: { x: number; y: number }) => {
    const snap = 0.05;
    const left = p.x < snap;
    const right = p.x > 1 - OV_W - snap;
    const top = p.y < snap;
    const bottom = p.y > 1 - OV_H - snap;
    if ((left || right) && (top || bottom)) {
      s.set({ overlayCorner: `${bottom ? 'b' : 't'}${right ? 'r' : 'l'}` as 'tl' | 'tr' | 'bl' | 'br', overlayPos: null });
      return;
    }
    const toRight = p.x + OV_W / 2 > 0.5;
    const toBottom = p.y + OV_H / 2 > 0.5;
    s.set({ overlayPos: { x: toRight ? p.x + OV_W : p.x, y: toBottom ? p.y + OV_H : p.y, right: toRight, bottom: toBottom } });
  };
  return (
    <div className="overlay-map" ref={box} aria-hidden="true">
      <span
        className={`overlay-map-box${drag ? ' is-dragging' : ''}`}
        style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%`, width: `${OV_W * 100}%`, height: `${OV_H * 100}%` }}
        onPointerDown={(e) => {
          if (e.button !== 0 || !s.overlay) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const r = box.current!.getBoundingClientRect();
          const cur = from();
          grab.current = { dx: (e.clientX - r.left) / r.width - cur.x, dy: (e.clientY - r.top) / r.height - cur.y };
          setDrag(cur);
          previewOverlay();
        }}
        onPointerMove={(e) => grab.current && setDrag(place(e, grab.current))}
        onPointerUp={(e) => {
          const g = grab.current;
          if (!g) return;
          grab.current = null;
          drop(place(e, g));
          setDrag(null);
        }}
        onPointerCancel={() => ((grab.current = null), setDrag(null))}
      >
        <i />
        <i />
        <i />
      </span>
    </div>
  );
}

function OverlayPage() {
  const s = useSettings();
  return (
    <Page
      title="Sobreposição no jogo"
      lead="Quem está na call aparece num canto da tela por cima do jogo, com o balãozinho em quem estiver falando. Não pega clique, não rouba foco e não aparece na sua transmissão."
    >
      <Block title="Mostrar">
        <Switch label="Sobreposição ligada" description="Só aparece quando você está numa sala de voz." checked={s.overlay} onChange={(v) => s.set({ overlay: v })} />
        <div className={`form-stack${s.overlay ? '' : ' is-disabled'}`}>
          <Field label="Quando">
            <Segmented
              label="Quando mostrar"
              value={s.overlayWhen}
              onChange={(overlayWhen) => s.set({ overlayWhen })}
              options={[
                { value: 'fullscreen', label: 'Com jogo em tela cheia' },
                { value: 'unfocused', label: 'Sempre fora da Sintonia' },
              ]}
            />
          </Field>
          <Field label="Lugar na tela">
            <div className="overlay-place">
              <OverlayMap />
              <div className="overlay-place-move">
                <div className="corner-pick" role="radiogroup" aria-label="Canto da tela">
                  {CORNERS.map((c) => {
                    const on = !s.overlayPos && s.overlayCorner === c.value;
                    return (
                      <button
                        key={c.value}
                        role="radio"
                        aria-checked={on}
                        aria-label={c.label}
                        data-tip={c.label}
                        className={`corner-cell corner-${c.value}${on ? ' is-on' : ''}`}
                        // Escolher um canto desfaz o lugar arrastado.
                        onClick={() => (s.set({ overlayCorner: c.value, overlayPos: null }), previewOverlay())}
                      >
                        <i />
                      </button>
                    );
                  })}
                </div>
                <p className="field-hint">
                  Arraste a caixinha no desenho da tela, ou escolha um canto. Ela aparece por uns segundos no lugar novo.
                </p>
                <p className="field-hint">
                  Dentro do jogo: <Kbd>Shift</Kbd> + <Kbd>"</Kbd> liga o modo de mover. Arraste com o mouse ou use as <Kbd>setas</Kbd> (com <Kbd>Ctrl</Kbd> anda mais) e
                  aperte <Kbd>Enter</Kbd> para fixar.
                </p>
                <Button variant="ghost" size="sm" icon={<ArrowsOutCardinal size={16} weight="bold" />} onClick={() => editOverlay()} disabled={!s.overlay}>
                  Mover na tela de verdade
                </Button>
              </div>
            </div>
          </Field>
          <Switch label="Só quem está falando" description="Quem está calado some; aparece de volta quando abrir a boca." checked={s.overlayOnlySpeaking} onChange={(v) => s.set({ overlayOnlySpeaking: v })} />
          <Switch label="Mensagens do chat da sala" description="Mensagem nova aparece por uns segundos embaixo da lista." checked={s.overlayChat} onChange={(v) => s.set({ overlayChat: v })} />
          <div>
            <Button variant="ghost" onClick={() => previewOverlay()} disabled={!s.overlay}>
              Ver prévia por 8 segundos
            </Button>
          </div>
        </div>
      </Block>
      <div className="why-echo">
        <h3>Não apareceu no jogo?</h3>
        <p>
          Deixe o jogo em <b>tela cheia sem bordas</b> (às vezes chamado de "janela sem bordas" ou "borderless"). No modo{' '}
          <b>tela cheia exclusiva</b>, o jogo desenha por cima de tudo e nenhuma janela consegue aparecer na frente. A
          maioria dos jogos novos já usa sem bordas por padrão.
        </p>
      </div>
    </Page>
  );
}

// ------------------------------------------------------- notificações ----
const mmss = (v: number) => `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`;

/**
 * A trilha do edit do xeque-mate: a da Sintonia ou um trecho de uma música
 * da pessoa. O arquivo fica só neste aparelho (lib/mateMusic.ts).
 */
function MateMusicBlock() {
  const s = useSettings();
  const file = useRef<HTMLInputElement>(null);
  const [length, setLength] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  // "Do servidor": o do servidor aberto agora
  const serverMusic = useStore((st) => (st.view.kind === 'server' ? st.servers[st.view.serverId]?.mate?.music?.url : undefined));
  const serverUrl = serverMusic ? `${apiBase()}${serverMusic}` : null;
  useEffect(() => {
    let off = false;
    if (s.mateMusic === 'minha') warmMateMusic().then((buf) => !off && setLength(buf?.duration ?? null));
    return () => {
      off = true;
    };
  }, [s.mateMusic, s.mateMusicAt]);
  useEffect(() => () => stopEditTrack(), []);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > MATE_MUSIC_MAX_BYTES) return toast(`Esse arquivo passa de ${MATE_MUSIC_MAX_BYTES / 1024 / 1024} MB. Escolha uma música menor.`, 'error');
    setBusy(true);
    try {
      await saveMateMusic(f);
      s.set({ mateMusic: 'minha', mateMusicName: f.name, mateMusicAt: Date.now(), mateMusicStart: 0 });
      const buf = await warmMateMusic();
      if (!buf) {
        s.set({ mateMusic: 'auto', mateMusicName: null, mateMusicAt: 0 });
        await removeMateMusic();
        toast('Não consegui tocar esse arquivo. Tente um MP3, M4A, OGG ou WAV.', 'error');
      }
    } catch {
      toast('Não deu para guardar a música neste aparelho.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const listen = () => {
    if (playing) {
      stopEditTrack();
      return setPlaying(false);
    }
    playMateEdit(serverUrl);
    setPlaying(true);
    setTimeout(() => setPlaying(false), EDIT_MS);
  };
  const mine = s.mateMusic === 'minha';
  return (
    <Block title="Música do xeque-mate">
      <p className="field-hint">
        No xeque-mate, a tela vira um edit. Ele toca a música que o dono do servidor escolheu (ou a trilha da Sintonia, se ele não escolheu nenhuma). Você também pode pôr {EDIT_CLIP_S} segundos de uma música sua: ela fica só neste
        aparelho e só você ouve.
      </p>
      <Segmented
        label="Trilha do edit"
        value={s.mateMusic}
        onChange={(v) => {
          stopEditTrack();
          setPlaying(false);
          if (v === 'minha' && !s.mateMusicAt) return file.current?.click();
          s.set({ mateMusic: v });
        }}
        options={[
          { value: 'auto', label: 'Do servidor' },
          { value: 'sintonia', label: 'Da Sintonia' },
          { value: 'minha', label: 'Uma música minha' },
        ]}
      />
      <input ref={file} type="file" accept="audio/*" hidden onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ''))} />
      {mine && s.mateMusicName && (
        <>
          <p className="field-hint">
            Tocando: <strong>{s.mateMusicName}</strong>
          </p>
          {length !== null && length > EDIT_CLIP_S + 1 && (
            <Slider label="Começa em" value={Math.min(s.mateMusicStart, length - EDIT_CLIP_S)} min={0} max={Math.floor(length - EDIT_CLIP_S)} step={0.5} format={mmss} onChange={(v) => s.set({ mateMusicStart: v })} />
          )}
        </>
      )}
      <div className="row-gap">
        <Button variant="ghost" onClick={listen}>
          {playing ? 'Parar' : 'Ouvir'}
        </Button>
        {mine && (
          <Button variant="ghost" loading={busy} onClick={() => file.current?.click()}>
            {s.mateMusicName ? 'Trocar a música' : 'Escolher a música'}
          </Button>
        )}
      </div>
    </Block>
  );
}

function NotificationsPage() {
  const s = useSettings();
  return (
    <Page title="Notificações">
      <Block title="Sons">
        <Switch label="Entradas e saídas na voz" description="Bipe curto quando alguém entra ou sai da sua sala." checked={s.soundJoinLeave} onChange={(v) => (s.set({ soundJoinLeave: v }), v && play('join'))} />
        <Switch label="Mensagens novas" description="Toca quando chega mensagem num canal que você não está olhando." checked={s.soundMessages} onChange={(v) => (s.set({ soundMessages: v }), v && play('message'))} />
        <Switch label="Ligações" description="Toca quando alguém te liga no privado. Em Não perturbe, não toca." checked={s.soundCalls} onChange={(v) => s.set({ soundCalls: v })} />
      </Block>
      <Block title="Sons dos servidores">
        <Switch
          label="Sons escolhidos pelo servidor"
          description="Entrar, sair, mutar e desmutar com os sons que cada servidor escolheu. Desligado, você ouve sempre os da Sintonia."
          checked={s.serverSounds}
          onChange={(v) => s.set({ serverSounds: v })}
        />
        <Switch label="Efeitos sonoros" description="Ouvir os efeitos que as pessoas tocam na sala." checked={s.soundboard} onChange={(v) => s.set({ soundboard: v })} />
        <div className={`form-stack${s.soundboard ? '' : ' is-disabled'}`}>
          <Slider label="Volume dos efeitos" value={s.soundboardVolume} onChange={(v) => s.set({ soundboardVolume: v })} />
        </div>
      </Block>
      <MateMusicBlock />
      <PushBlock />
      <Block title={isTouch() ? 'Com outro app na frente' : 'Fora do app'}>
        <Switch
          label="Notificação do sistema"
          description={isTouch() ? 'Enquanto a Sintonia continua aberta por trás, como numa conversa de voz.' : 'Quando a Sintonia está minimizada ou em segundo plano.'}
          checked={s.desktopNotifications}
          onChange={(v) => {
            s.set({ desktopNotifications: v });
            if (v && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
          }}
        />
        {window.eloDesktop && <Switch label="Piscar na barra de tarefas" checked={s.flashTaskbar} onChange={(v) => s.set({ flashTaskbar: v })} />}
      </Block>
    </Page>
  );
}

// ---------------------------------------------------------- aparência ----
function AppearancePage() {
  const s = useSettings();
  return (
    <Page title="Aparência">
      <ThemeBlock />
      <Block title="Mensagens">
        <div className="form-stack">
          <Segmented
            label="Densidade"
            value={s.density}
            onChange={(density) => s.set({ density })}
            options={[
              { value: 'cozy', label: 'Confortável' },
              { value: 'compact', label: 'Compacta' },
            ]}
          />
          <Field label="Tamanho do texto">
            <Slider label="Tamanho do texto" value={s.chatFontSize} min={13} max={22} step={1} onChange={(v) => s.set({ chatFontSize: v })} format={(v) => `${v}px`} />
          </Field>
        </div>
      </Block>
      <Block title="Movimento">
        <Switch label="Reduzir movimento" description="Corta animações e transições." checked={s.reduceMotion} onChange={(v) => s.set({ reduceMotion: v })} />
        <Switch label="Cena 3D" description="O rádio animado da tela de entrada e do início. Desligar economiza GPU." checked={s.scene3d} onChange={(v) => s.set({ scene3d: v })} />
      </Block>
    </Page>
  );
}

// ------------------------------------------------------------ conexão ----
function ConnectionPage() {
  const serverUrl = useStore((s) => s.serverUrl);
  const connection = useStore((s) => s.connection);
  const ice = useStore((s) => s.ice);
  const hasTurn = ice.iceServers.some((s) => [s.urls].flat().some((u) => String(u).startsWith('turn')));
  return (
    <Page title="Conexões e versão">
      <Block title="Servidor da Sintonia">
        <dl className="conn-list">
          <div>
            <dt className="label">endereço</dt>
            <dd className="mono">{serverUrl}</dd>
          </div>
          <div>
            <dt className="label">estado</dt>
            <dd>{connection === 'ready' ? 'conectado' : connection === 'reconnecting' ? 'reconectando…' : connection}</dd>
          </div>
          <div>
            <dt className="label">relay (TURN)</dt>
            <dd>{hasTurn ? 'configurado no servidor' : 'não configurado — em algumas redes a voz pode não conectar'}</dd>
          </div>
        </dl>
        <p className="field-hint">Para trocar de servidor, saia da conta e use "trocar" na tela de entrada.</p>
      </Block>
      <SpotifyBlock />
      <UpdatesBlock />
      <Block title="Programas de terceiros">
        <p className="field-hint">
          A Academia de xadrez usa o <strong>Stockfish 19</strong> (versão leve para navegador, Stockfish.js), licença GNU GPL versão 3. Ele roda à parte, só no seu aparelho. Código-fonte:{' '}
          <a href="https://github.com/official-stockfish/Stockfish" target="_blank" rel="noreferrer">
            github.com/official-stockfish/Stockfish
          </a>{' '}
          e{' '}
          <a href="https://github.com/nmrugg/stockfish.js" target="_blank" rel="noreferrer">
            github.com/nmrugg/stockfish.js
          </a>
          .
        </p>
      </Block>
    </Page>
  );
}

function SpotifyBlock() {
  const configured = useStore((s) => Boolean(s.spotifyClientId));
  const { connected, profile, connecting } = useSpotify(
    useShallow((s) => ({ connected: Boolean(s.tokens), profile: s.profile, connecting: s.connecting })),
  );
  const listen = useSettings((s) => s.spotifyListen);
  const set = useSettings((s) => s.set);
  return (
    <Block
      title="Spotify"
      aside={<span className={`cap-chip${connected ? ' is-ok' : ''}`}>{connected ? 'conectado' : configured ? 'desconectado' : 'indisponível'}</span>}
    >
      {!configured ? (
        <p className="field-hint">
          Este servidor ainda não tem a rádio ligada. Quem cuida dele precisa definir <code>SPOTIFY_CLIENT_ID</code> (veja o <code>DEPLOY.md</code>).
        </p>
      ) : connected ? (
        <>
          <div className="spotify-row">
            <span className="spotify-badge">
              <MusicNotes size={18} weight="fill" />
            </span>
            <span className="grow">
              <strong>{profile?.name ?? 'Conta do Spotify'}</strong>
              <small>A rádio das salas toca no seu Spotify, sincronizada com a galera.</small>
            </span>
            <Button size="sm" variant="quiet" className="is-danger" onClick={disconnectSpotify}>
              Desconectar
            </Button>
          </div>
          <Switch
            label="Ouvir junto ao entrar numa sala"
            description="Quando a sala tiver música, a Sintonia manda o seu Spotify tocar a mesma faixa, no mesmo ponto. Precisa de Premium e do Spotify aberto em algum aparelho."
            checked={listen}
            onChange={(v) => set({ spotifyListen: v })}
          />
        </>
      ) : (
        <div className="spotify-row">
          <span className="spotify-badge is-off">
            <MusicNotes size={18} weight="fill" />
          </span>
          <span className="grow">
            <strong>Rádio da sala</strong>
            <small>Conecte para buscar músicas, montar a fila e ouvir junto na call.</small>
          </span>
          {window.eloDesktop ? (
            <Button size="sm" variant="primary" loading={connecting} onClick={connectSpotify}>
              Conectar
            </Button>
          ) : (
            <small className="field-hint">só no app desktop</small>
          )}
        </div>
      )}
    </Block>
  );
}

function UpdatesBlock() {
  const { status, current, latest, percent, error, failed, oldCopy } = useUpdate(
    useShallow((s) => ({
      status: s.status,
      current: s.current,
      latest: s.latest,
      percent: s.percent,
      error: s.error,
      failed: s.failed,
      oldCopy: s.oldCopy,
    })),
  );
  const text =
    status === 'unsupported'
      ? window.eloDesktop
        ? window.eloDesktop.store
          ? 'A Microsoft Store atualiza a Sintonia sozinha.'
          : 'Atualização automática só funciona no app instalado (no Windows).'
        : 'A versão web se atualiza sozinha quando o servidor atualiza.'
      : status === 'checking'
        ? 'Procurando…'
        : status === 'available'
          ? `A versão ${latest} está disponível.`
          : status === 'downloading'
            ? `Baixando a versão ${latest}… ${percent}%`
            : status === 'ready'
              ? `A versão ${latest} está pronta. Reinicie para instalar.`
              : status === 'latest'
                ? 'Você está na versão mais nova.'
                : status === 'error'
                  ? error
                  : 'A Sintonia procura versões novas no servidor sozinha.';
  return (
    <Block title="Atualizações" aside={<span className="cap-chip mono">v{current}</span>}>
      <p className="field-hint">{text}</p>
      {window.eloDesktop?.store && (
        <div className="row-gap">
          <Button variant="ghost" onClick={() => window.eloDesktop?.openStoreUpdates?.()}>
            Ver atualizações na Store
          </Button>
        </div>
      )}
      {status !== 'unsupported' && (
        <div className="row-gap">
          {status === 'available' ? (
            <Button variant="primary" onClick={downloadUpdate}>
              Baixar e instalar
            </Button>
          ) : status === 'ready' ? (
            <Button variant="primary" onClick={installUpdate}>
              Reiniciar e atualizar
            </Button>
          ) : (
            <Button variant="ghost" loading={status === 'checking' || status === 'downloading'} onClick={() => checkForUpdate(true)}>
              Procurar atualização
            </Button>
          )}
          {failed && (
            <Button variant="ghost" onClick={downloadInstaller}>
              Baixar o instalador
            </Button>
          )}
        </div>
      )}
      {oldCopy && (
        <>
          <p className="field-hint">
            Ficou uma cópia antiga{oldCopy.version ? ` (${oldCopy.version})` : ''} instalada para todos os usuários deste PC.
          </p>
          <div className="row-gap">
            <Button variant="ghost" onClick={removeOldCopy}>
              Remover a cópia antiga
            </Button>
          </div>
        </>
      )}
    </Block>
  );
}

/**
 * Tamanhos para diminuir um GIF grande (do maior para o menor), sem passar do
 * tamanho do pedaço escolhido. Banner sempre 3 por 1 exato; foto, quadrada.
 */
function shrinkSizes(slot: 'avatar' | 'banner', crop: CropBox, p: PickedImage) {
  const srcW = Math.floor(crop.w * p.width);
  const sizes = (slot === 'banner' ? [720, 600, 480, 360] : [320, 240, 160])
    .map((w) => (slot === 'banner' ? Math.floor(Math.min(w, srcW) / 3) * 3 : Math.min(w, srcW)))
    .filter((w, i, all) => w >= 48 && all.indexOf(w) === i);
  return sizes.map((width) => ({ width, height: slot === 'banner' ? width / 3 : width }));
}
