import {
  Bell,
  Broadcast,
  Keyboard,
  Microphone,
  PaintBrush,
  PlugsConnected,
  SignOut,
  UserCircle,
  X,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { LIMITS } from '../../../shared/protocol.ts';
import { changePassword, signOut, updateMe } from '../../lib/actions.ts';
import { useCapabilities, useDevices } from '../../lib/hooks.ts';
import { imageToAvatar, pickImage } from '../../lib/image.ts';
import { QUALITY, useSettings, type StreamQuality } from '../../lib/settings.ts';
import { play } from '../../lib/sounds.ts';
import { setState, toast, useStore, type SettingsSection } from '../../lib/store.ts';
import { meter, unmeter } from '../../lib/voice/levels.ts';
import { useVoice } from '../../lib/voice/engine.ts';
import { Swatches } from '../modals/Modals.tsx';
import { Avatar, Button, Field, Kbd, Segmented, Slider, Switch, VuMeter } from '../ui/index.tsx';
import { AUDIO_OPTIONS, EchoDiagram } from '../voice/GoLiveModal.tsx';

const SECTIONS: { id: SettingsSection; label: string; icon: React.ReactNode; group: string }[] = [
  { id: 'account', label: 'Minha conta', icon: <UserCircle size={18} weight="bold" />, group: 'Você' },
  { id: 'voice', label: 'Voz e vídeo', icon: <Microphone size={18} weight="bold" />, group: 'App' },
  { id: 'stream', label: 'Transmissão', icon: <Broadcast size={18} weight="bold" />, group: 'App' },
  { id: 'notifications', label: 'Notificações', icon: <Bell size={18} weight="bold" />, group: 'App' },
  { id: 'appearance', label: 'Aparência', icon: <PaintBrush size={18} weight="bold" />, group: 'App' },
  { id: 'keys', label: 'Atalhos', icon: <Keyboard size={18} weight="bold" />, group: 'App' },
  { id: 'connection', label: 'Conexão', icon: <PlugsConnected size={18} weight="bold" />, group: 'App' },
];

export function SettingsScreen() {
  const section = useStore((s) => s.settingsOpen);
  useEffect(() => {
    if (!section) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !useStore.getState().modal && setState({ settingsOpen: null });
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [section]);
  if (!section) return null;
  const close = () => setState({ settingsOpen: null });

  return (
    <div className="settings" role="dialog" aria-modal="true" aria-label="Configurações">
      <nav className="settings-nav">
        <div className="settings-nav-inner">
          {['Você', 'App'].map((group) => (
            <div key={group} className="settings-group">
              <p className="label">{group}</p>
              {SECTIONS.filter((s) => s.group === group).map((s) => (
                <button key={s.id} className={`settings-link${section === s.id ? ' is-active' : ''}`} onClick={() => setState({ settingsOpen: s.id })}>
                  {s.icon}
                  {s.label}
                </button>
              ))}
            </div>
          ))}
          <div className="settings-group">
            <button className="settings-link is-danger" onClick={() => signOut()}>
              <SignOut size={18} weight="bold" />
              Sair da conta
            </button>
          </div>
          <p className="settings-version mono">elo 3.0 · {window.eloDesktop ? 'desktop' : 'web'}</p>
        </div>
      </nav>
      <div className="settings-content">
        <div className="settings-page" key={section}>
          {section === 'account' && <AccountPage />}
          {section === 'voice' && <VoicePage />}
          {section === 'stream' && <StreamPage />}
          {section === 'notifications' && <NotificationsPage />}
          {section === 'appearance' && <AppearancePage />}
          {section === 'keys' && <KeysPage />}
          {section === 'connection' && <ConnectionPage />}
        </div>
        <button className="settings-close" onClick={close} aria-label="Fechar configurações">
          <X size={20} weight="bold" />
          <Kbd>Esc</Kbd>
        </button>
      </div>
    </div>
  );
}

function Page({ title, lead, children }: { title: string; lead?: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      <h1 className="settings-title">{title}</h1>
      {lead && <p className="settings-lead">{lead}</p>}
      {children}
    </>
  );
}

function Block({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="settings-block">
      <header>
        <h2 className="label">{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

// ------------------------------------------------------------ conta ------
function AccountPage() {
  const me = useStore((s) => s.me)!;
  const [displayName, setDisplayName] = useState(me.displayName);
  const [bio, setBio] = useState(me.bio);
  const [busy, setBusy] = useState(false);
  const dirty = displayName !== me.displayName || bio !== me.bio;

  const save = async (patch: Parameters<typeof updateMe>[0]) => {
    setBusy(true);
    try {
      await updateMe(patch);
      toast('Perfil salvo.', 'ok');
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setBusy(false);
  };

  const changeAvatar = async () => {
    const file = await pickImage();
    if (!file) return;
    try {
      await save({ avatar: await imageToAvatar(file) });
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <Page title="Minha conta">
      <div className="profile-card" style={{ '--accent': me.accent } as React.CSSProperties}>
        <div className="profile-card-banner" />
        <div className="profile-card-body">
          <button className="profile-card-avatar" onClick={changeAvatar} aria-label="Trocar foto">
            <Avatar user={me} size={84} ring="var(--ink-1)" />
            <span>trocar</span>
          </button>
          <div className="grow">
            <strong>{me.displayName}</strong>
            <span className="mono">@{me.username}</span>
          </div>
          {me.avatar && (
            <Button size="sm" variant="quiet" onClick={() => save({ avatar: null })}>
              Remover foto
            </Button>
          )}
        </div>
      </div>

      <Block title="Perfil">
        <div className="form-stack">
          <Field label="Nome de exibição" htmlFor="me-name">
            <input id="me-name" className="input" value={displayName} maxLength={LIMITS.displayNameMax} onChange={(e) => setDisplayName(e.target.value)} />
          </Field>
          <Field label="Sobre você" htmlFor="me-bio" hint={`${bio.length}/${LIMITS.bioMax}`}>
            <textarea id="me-bio" className="textarea" value={bio} maxLength={LIMITS.bioMax} onChange={(e) => setBio(e.target.value)} placeholder="Main suporte, nunca carrega ninguém." />
          </Field>
          <div className="field">
            <span className="label field-label">Cor do nome</span>
            <Swatches value={me.accent} onChange={(accent) => save({ accent })} />
          </div>
          <div>
            <Button variant="primary" disabled={!dirty || !displayName.trim()} loading={busy} onClick={() => save({ displayName: displayName.trim(), bio })}>
              Salvar perfil
            </Button>
          </div>
        </div>
      </Block>

      <PasswordBlock />
    </Page>
  );
}

function PasswordBlock() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      toast('Senha trocada. As outras sessões foram desconectadas.', 'ok');
    } catch (err: any) {
      setError({ field: err.field, message: err.message });
    }
    setBusy(false);
  };
  return (
    <Block title="Senha">
      <div className="form-row">
        <Field label="Senha atual" htmlFor="pw-cur" error={error?.field === 'current' ? error.message : null}>
          <input id="pw-cur" type="password" className="input" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
        </Field>
        <Field label="Nova senha" htmlFor="pw-new" error={error && error.field !== 'current' ? error.message : null} hint={`${LIMITS.passwordMin}+ caracteres`}>
          <input id="pw-new" type="password" className="input" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
        </Field>
      </div>
      <Button variant="ghost" onClick={submit} loading={busy} disabled={!current || next.length < LIMITS.passwordMin}>
        Trocar senha
      </Button>
    </Block>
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
          description="O Elo mede o ruído do seu quarto e só abre o microfone quando você fala."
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

      <Block title="Processamento">
        <Switch label="Cancelamento de eco" description="Impede que o som do seu alto-falante volte pelo microfone. Desligue só se usar fone fechado." checked={s.echoCancellation} onChange={(v) => s.set({ echoCancellation: v })} />
        <Switch label="Redução de ruído" description="Corta ventilador, teclado e barulho constante." checked={s.noiseSuppression} onChange={(v) => s.set({ noiseSuppression: v })} />
        <Switch label="Ganho automático" description="Nivela a voz quando você se afasta ou chega perto do mic." checked={s.autoGainControl} onChange={(v) => s.set({ autoGainControl: v })} />
      </Block>

      <CameraBlock />
      {inVoice && <p className="settings-foot">Você está numa sala de voz: as mudanças já valem para quem está te ouvindo.</p>}
    </Page>
  );
}

/** Abre o mic com as configurações atuais só para o medidor (e, se pedir, te devolve o som). */
function useMicTest(listen: boolean) {
  const s = useSettings();
  useEffect(() => {
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let cancelled = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: s.inputDeviceId !== 'default' ? { exact: s.inputDeviceId } : undefined,
            echoCancellation: s.echoCancellation,
            noiseSuppression: s.noiseSuppression,
            autoGainControl: s.autoGainControl,
          },
        });
        if (cancelled) return stream.getTracks().forEach((t) => t.stop());
        ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(stream);
        const gain = ctx.createGain();
        gain.gain.value = s.inputGain;
        const dest = ctx.createMediaStreamDestination();
        src.connect(gain).connect(dest);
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
      ctx?.close().catch(() => {});
    };
  }, [listen, s.inputDeviceId, s.outputDeviceId, s.echoCancellation, s.noiseSuppression, s.autoGainControl, s.inputGain]);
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
          Quando você transmite um jogo, o Elo manda o som dele numa trilha separada da sua voz. Escolha aqui o que entra
          nessa trilha — é o padrão do botão <b>Transmitir</b>, e dá para trocar na hora de entrar ao vivo.
        </>
      }
    >
      <div className="why-echo">
        <h3>Por que a voz voltava?</h3>
        <p>
          O jeito comum de capturar o som do PC grava <b>tudo</b> que sai no seu fone — inclusive seus amigos falando na
          chamada. Aí a transmissão leva a voz deles de volta para eles, com atraso. O Elo usa a captura por aplicativo do
          Windows: pega só o processo do jogo (ou tudo, menos o próprio Elo).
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

// ------------------------------------------------------- notificações ----
function NotificationsPage() {
  const s = useSettings();
  return (
    <Page title="Notificações">
      <Block title="Sons">
        <Switch label="Entradas e saídas na voz" description="Bipe curto quando alguém entra ou sai da sua sala." checked={s.soundJoinLeave} onChange={(v) => (s.set({ soundJoinLeave: v }), v && play('join'))} />
        <Switch label="Mensagens novas" description="Toca quando chega mensagem num canal que você não está olhando." checked={s.soundMessages} onChange={(v) => (s.set({ soundMessages: v }), v && play('message'))} />
      </Block>
      <Block title="Fora do app">
        <Switch
          label="Notificação do sistema"
          description="Quando o Elo está minimizado ou em segundo plano."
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
            <Slider label="Tamanho do texto" value={s.chatFontSize} min={13} max={19} step={1} onChange={(v) => s.set({ chatFontSize: v })} format={(v) => `${v}px`} />
          </Field>
        </div>
      </Block>
      <Block title="Movimento">
        <Switch label="Reduzir movimento" description="Corta animações e transições." checked={s.reduceMotion} onChange={(v) => s.set({ reduceMotion: v })} />
        <Switch label="Elos em 3D" description="A corrente animada da tela de entrada e do início. Desligar economiza GPU." checked={s.scene3d} onChange={(v) => s.set({ scene3d: v })} />
      </Block>
    </Page>
  );
}

// ------------------------------------------------------------ atalhos ----
function KeysPage() {
  const rows: [string, string[]][] = [
    ['Silenciar / ligar microfone', ['Ctrl', 'Shift', 'M']],
    ['Ensurdecer / voltar a ouvir', ['Ctrl', 'Shift', 'D']],
    ['Canal de texto anterior / próximo', ['Alt', '↑ ↓']],
    ['Editar sua última mensagem', ['↑']],
    ['Abrir configurações', ['Ctrl', ',']],
    ['Fechar janela ou modal', ['Esc']],
  ];
  return (
    <Page title="Atalhos" lead="Funcionam com o Elo em foco.">
      <ul className="keys">
        {rows.map(([label, keys]) => (
          <li key={label}>
            <span>{label}</span>
            <span className="keys-combo">
              {keys.map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </span>
          </li>
        ))}
      </ul>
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
    <Page title="Conexão">
      <Block title="Servidor do Elo">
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
    </Page>
  );
}
