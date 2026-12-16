import { AppWindow, ArrowClockwise, Check, Monitor, Prohibit, SpeakerHigh, SpeakerSimpleSlash, Waveform, X } from '@phosphor-icons/react';
import { useCallback, useEffect, useState } from 'react';
import { useCapabilities } from '../../lib/hooks.ts';
import { QUALITY, useSettings, type StreamAudioMode, type StreamQuality } from '../../lib/settings.ts';
import { get, openModal } from '../../lib/store.ts';
import { voice } from '../../lib/voice/engine.ts';
import { Button, Modal, Segmented } from '../ui/index.tsx';

interface AudioOption {
  value: StreamAudioMode;
  title: string;
  body: string;
  tag?: string;
  warn?: boolean;
}

export const AUDIO_OPTIONS: AudioOption[] = [
  {
    value: 'app',
    title: 'Só o app escolhido',
    body: 'Vai só o som do jogo. As vozes da chamada ficam de fora — ninguém escuta a própria voz de volta.',
    tag: 'recomendado',
  },
  {
    value: 'system',
    title: 'PC inteiro, menos a chamada',
    body: 'Tudo que toca no seu PC (Spotify, navegador, jogo), exceto o que sai da Sintonia.',
  },
  {
    value: 'loopback',
    title: 'PC inteiro, com a chamada',
    body: 'O jeito antigo. Quem assiste escuta a própria voz voltando com atraso.',
    warn: true,
  },
  { value: 'none', title: 'Sem som', body: 'Só a imagem.' },
];

export function GoLiveModal() {
  const caps = useCapabilities();
  const close = () => openModal(null);
  const m = get().modal;
  const swap = Boolean(m?.kind === 'go-live' && m.swap);
  return caps.desktop ? <DesktopGoLive onClose={close} appAudio={caps.appAudio} swap={swap} /> : <BrowserGoLive onClose={close} swap={swap} />;
}

function DesktopGoLive({ onClose, appAudio, swap }: { onClose: () => void; appAudio: boolean; swap: boolean }) {
  const s = useSettings();
  const [tab, setTab] = useState<'window' | 'screen'>('window');
  const [sources, setSources] = useState<EloSource[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [audio, setAudio] = useState<StreamAudioMode>(appAudio ? s.streamAudioMode : s.streamAudioMode === 'none' ? 'none' : 'loopback');
  const [quality, setQuality] = useState<StreamQuality>(s.streamQuality);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const list = await window.eloDesktop!.getSources();
    setSources(list);
  }, []);

  useEffect(() => {
    refresh();
    const iv = setInterval(refresh, 4000);
    return () => clearInterval(iv);
  }, [refresh]);

  const visible = (sources ?? []).filter((src) => src.kind === tab);
  const source = sources?.find((src) => src.id === picked) ?? null;

  // "Só o app" não faz sentido para uma tela inteira: cai para "PC menos a chamada".
  const audioFor = (src: EloSource | null): StreamAudioMode => (audio === 'app' && src?.kind === 'screen' ? 'system' : audio);
  const effectiveAudio = audioFor(source);

  const start = async (src: EloSource | null) => {
    if (!src || busy) return;
    setBusy(true);
    s.set({ streamAudioMode: audio, streamQuality: quality });
    await voice.startStream({ sourceId: src.id, sourceName: src.name, audio: audioFor(src), quality });
    setBusy(false);
    onClose();
  };

  return (
    <Modal
      title={swap ? 'Trocar o que você transmite' : 'Transmitir'}
      sub={swap ? 'Quem assiste continua assistindo: só a imagem muda.' : undefined}
      onClose={onClose}
      width={880}
      className="golive"
      footer={
        <>
          <span className="golive-summary">
            {source ? (
              <>
                <b>{source.name}</b> · {QUALITY[quality].label} · {AUDIO_OPTIONS.find((o) => o.value === effectiveAudio)?.title.toLowerCase()}
              </>
            ) : (
              'Escolha uma janela ou tela.'
            )}
          </span>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={() => start(source)} disabled={!source} loading={busy} icon={<Waveform size={18} weight="bold" />}>
            {swap ? 'Trocar' : 'Entrar ao vivo'}
          </Button>
        </>
      }
    >
      <div className="golive-grid">
        <section className="golive-sources">
          <div className="golive-tabs">
            <Segmented
              label="Tipo de fonte"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'window', label: 'Janelas e jogos' },
                { value: 'screen', label: 'Telas' },
              ]}
            />
            <button className="icon-btn" onClick={refresh} aria-label="Atualizar lista" data-tip="Atualizar">
              <ArrowClockwise size={16} weight="bold" />
            </button>
          </div>
          <div className="source-grid">
            {sources === null && <p className="source-empty label">procurando janelas…</p>}
            {sources !== null && visible.length === 0 && <p className="source-empty">Nada aqui. Abra o jogo e clique em atualizar.</p>}
            {visible.map((src) => (
              <button
                key={src.id}
                className={`source${picked === src.id ? ' is-picked' : ''}`}
                onClick={() => setPicked(src.id)}
                onDoubleClick={() => start(src)}
              >
                <span className="source-thumb">
                  {src.thumbnail ? <img src={src.thumbnail} alt="" /> : src.kind === 'screen' ? <Monitor size={32} /> : <AppWindow size={32} />}
                  {picked === src.id && (
                    <span className="source-check">
                      <Check size={14} weight="bold" />
                    </span>
                  )}
                </span>
                <span className="source-name">
                  {src.icon && <img src={src.icon} alt="" className="source-icon" />}
                  <span>{src.name}</span>
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="golive-side">
          <h3 className="label">Som da transmissão</h3>
          <div className="audio-options" role="radiogroup" aria-label="Som da transmissão">
            {AUDIO_OPTIONS.map((o) => {
              const needsHelper = o.value === 'app' || o.value === 'system';
              const disabled = (needsHelper && !appAudio) || (o.value === 'app' && source?.kind === 'screen');
              return (
                <button
                  key={o.value}
                  role="radio"
                  aria-checked={effectiveAudio === o.value}
                  disabled={disabled}
                  className={`audio-option${effectiveAudio === o.value ? ' is-on' : ''}${o.warn ? ' is-warn' : ''}`}
                  onClick={() => setAudio(o.value)}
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
          {!appAudio && (
            <p className="golive-note">Captura por app precisa do Windows 10 (2004) ou mais novo. Neste PC só dá o modo antigo.</p>
          )}
          <EchoDiagram mode={effectiveAudio} />

          <h3 className="label golive-q">Qualidade</h3>
          <Segmented
            label="Qualidade"
            value={quality}
            onChange={setQuality}
            options={(Object.keys(QUALITY) as StreamQuality[]).map((q) => ({ value: q, label: QUALITY[q].label }))}
          />
        </section>
      </div>
    </Modal>
  );
}

function BrowserGoLive({ onClose, swap }: { onClose: () => void; swap: boolean }) {
  const s = useSettings();
  const [audio, setAudio] = useState<'tab' | 'none'>(s.streamAudioMode === 'none' ? 'none' : 'tab');
  const [quality, setQuality] = useState<StreamQuality>(s.streamQuality);
  const start = async () => {
    s.set({ streamQuality: quality });
    onClose();
    await voice.startStream({ sourceName: 'tela', audio: audio === 'tab' ? 'loopback' : 'none', quality });
  };
  return (
    <Modal
      title={swap ? 'Trocar o que você transmite' : 'Transmitir'}
      onClose={onClose}
      width={520}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={start} icon={<Waveform size={18} weight="bold" />}>
            Escolher o que transmitir
          </Button>
        </>
      }
    >
      <p className="golive-note">
        No navegador quem mostra a lista de janelas é o próprio Chrome. Para ir com som <b>sem eco</b>, escolha uma{' '}
        <b>aba</b> e marque "Compartilhar áudio da aba". Para jogos, use o app instalado — lá a Sintonia captura só o som do jogo.
      </p>
      <div className="audio-options" role="radiogroup" aria-label="Som">
        <button role="radio" aria-checked={audio === 'tab'} className={`audio-option${audio === 'tab' ? ' is-on' : ''}`} onClick={() => setAudio('tab')}>
          <span className="audio-radio" />
          <span className="grow">
            <span className="audio-title">Com som</span>
            <span className="audio-body">O navegador pergunta se quer compartilhar o áudio.</span>
          </span>
        </button>
        <button role="radio" aria-checked={audio === 'none'} className={`audio-option${audio === 'none' ? ' is-on' : ''}`} onClick={() => setAudio('none')}>
          <span className="audio-radio" />
          <span className="grow">
            <span className="audio-title">Sem som</span>
            <span className="audio-body">Só a imagem.</span>
          </span>
        </button>
      </div>
      <h3 className="label">Qualidade</h3>
      <Segmented
        label="Qualidade"
        value={quality}
        onChange={setQuality}
        options={(Object.keys(QUALITY) as StreamQuality[]).map((q) => ({ value: q, label: QUALITY[q].label }))}
      />
    </Modal>
  );
}

/** Mostra, sem jargão, o que entra e o que fica de fora da transmissão. */
export function EchoDiagram({ mode }: { mode: StreamAudioMode }) {
  const rows: { label: string; icon: React.ReactNode; goes: boolean }[] = [
    { label: 'Som do jogo', icon: <SpeakerHigh size={15} weight="fill" />, goes: mode !== 'none' },
    { label: 'Outros apps do PC', icon: <AppWindow size={15} weight="fill" />, goes: mode === 'system' || mode === 'loopback' },
    { label: 'Vozes da chamada', icon: <Waveform size={15} weight="bold" />, goes: mode === 'loopback' },
  ];
  return (
    <div className={`echo-diagram${mode === 'loopback' ? ' is-echo' : ''}`} aria-label="O que vai na transmissão">
      {rows.map((r) => (
        <div key={r.label} className={`echo-row${r.goes ? ' is-in' : ' is-out'}`}>
          <span className="echo-src">
            {r.icon}
            {r.label}
          </span>
          <span className="echo-wire" />
          <span className="echo-dst">{r.goes ? <Check size={14} weight="bold" /> : <X size={14} weight="bold" />}</span>
        </div>
      ))}
      <p className="echo-caption">
        {mode === 'loopback' ? (
          <>
            <Prohibit size={13} weight="bold" /> Esse modo devolve sua voz para quem fala.
          </>
        ) : mode === 'none' ? (
          <>
            <SpeakerSimpleSlash size={13} weight="bold" /> Transmissão muda.
          </>
        ) : (
          'Sua voz continua indo pelo microfone, separada — sem eco.'
        )}
      </p>
    </div>
  );
}
