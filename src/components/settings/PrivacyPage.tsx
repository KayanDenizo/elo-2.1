// Configurações → Privacidade: até onde vai o meu sinal, e a pausa total.
import { Pause, Play } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import type { Privacy, Reach } from '../../../shared/protocol.ts';
import { fmtUntil, pause, pausedUntil, pauseOptions, resume, setReach } from '../../lib/privacy.ts';
import { setState, useStore } from '../../lib/store.ts';
import { Button, Segmented } from '../ui/index.tsx';
import { Block, Page } from './parts.tsx';

export function PrivacyPage() {
  const privacy = useStore((s) => s.privacy);
  return (
    <Page title="Privacidade" lead="Quem te vê no ar, quem pode te chamar, e um botão para sumir por um tempo.">
      <PauseBlock />
      <Block title="Até onde vai o seu sinal">
        <div className="reach-list">
          <ReachRow
            title="Te ver no ar"
            value={privacy.seen}
            onChange={(seen) => setReach({ seen })}
            text={{
              all: 'Todo mundo dos seus servidores vê quando você está no ar.',
              known: 'Para quem não é conhecido, você aparece offline o tempo todo.',
              none: 'Você aparece offline para todo mundo e usa a Sintonia normalmente.',
            }}
          />
          <ReachRow
            title="Te ligar"
            value={privacy.call}
            onChange={(call) => setReach({ call })}
            text={{
              all: 'Quem tem uma conversa com você no privado pode ligar.',
              known: 'A ligação de quem não é conhecido nem toca.',
              none: 'Ninguém consegue te ligar. Você ainda pode ligar para os outros.',
            }}
          />
          <ReachRow
            title="Te mandar mensagem no privado"
            value={privacy.dm}
            levels={['all', 'known']}
            onChange={(dm) => setReach({ dm: dm as Privacy['dm'] })}
            text={{
              all: 'Quem divide um servidor com você pode abrir uma conversa.',
              known: 'Só conhecidos. Quem você chamar primeiro sempre pode responder.',
              none: '',
            }}
          />
        </div>
        <p className="field-hint">
          <b>Conhecido</b> é quem já recebeu uma mensagem sua no privado. Quem fica de fora não é avisado. Para cortar uma pessoa só,{' '}
          <button type="button" className="link-btn" onClick={() => setState({ settingsOpen: 'security' })}>
            veja os bloqueios
          </button>
          .
        </p>
        <p className="field-hint">Entrando numa sala de voz ou escrevendo num canal, quem está no servidor te vê ali.</p>
      </Block>
    </Page>
  );
}

// ------------------------------------------------------------- alcance ----
const REACH_LABEL: Record<Reach, string> = { all: 'Todo mundo', known: 'Conhecidos', none: 'Ninguém' };

function ReachRow({
  title,
  value,
  onChange,
  text,
  levels = ['all', 'known', 'none'],
}: {
  title: string;
  value: Reach;
  onChange: (v: Reach) => void;
  text: Record<Reach, string>;
  levels?: Reach[];
}) {
  return (
    <div className="reach-row">
      <Antenna reach={value} />
      <div className="reach-text">
        <strong>{title}</strong>
        <p>{text[value]}</p>
      </div>
      <Segmented label={title} value={value} onChange={onChange} options={levels.map((v) => ({ value: v, label: REACH_LABEL[v] }))} />
    </div>
  );
}

/** Antena com as ondas até onde o sinal chega. */
function Antenna({ reach }: { reach: Reach }) {
  const on = reach === 'all' ? 3 : reach === 'known' ? 1 : 0;
  return (
    <svg className={`reach-antenna is-${reach}`} viewBox="0 0 56 44" width="56" height="44" aria-hidden="true">
      <path className="mast" d="M28 20 L21 42 M28 20 L35 42 M23.8 33 H32.2" />
      <circle className="tip" cx="28" cy="15" r="3.4" />
      {[8, 14, 20].map((r, i) => {
        const dy = r * 0.72;
        const dx = r * 0.82;
        const arc = (side: 1 | -1) => `M${28 + side * dx} ${15 - dy} A${r * 1.1} ${r * 1.1} 0 0 ${side === 1 ? 1 : 0} ${28 + side * dx} ${15 + dy}`;
        return <path key={r} className={`wave${i < on ? ' is-on' : ''}`} style={{ transitionDelay: `${i * 60}ms` }} d={`${arc(1)} ${arc(-1)}`} />;
      })}
    </svg>
  );
}

// --------------------------------------------------------------- pausa ----
function PauseBlock() {
  const until = useStore(pausedUntil);
  useMinute();
  return (
    <Block title="Pausar tudo">
      {until ? (
        <div className="offair">
          <span className="offair-sign mono">
            <Pause size={13} weight="fill" /> fora do ar
          </span>
          <p className="offair-time">
            até <b>{fmtUntil(until)}</b>
          </p>
          <Button variant="primary" onClick={resume} icon={<Play size={15} weight="fill" />}>
            Voltar agora
          </Button>
          <p className="offair-note">As mensagens e as ligações perdidas estão te esperando na conversa.</p>
        </div>
      ) : (
        <>
          <p className="field-hint">Você aparece offline para todo mundo, nada toca e nada aparece na tela. As mensagens ficam guardadas e tudo volta sozinho na hora marcada.</p>
          <PauseKeys />
        </>
      )}
    </Block>
  );
}

/** As teclas de tempo, como as estações gravadas de um rádio. */
export function PauseKeys({ small, onPick }: { small?: boolean; onPick?: () => void }) {
  const minute = useMinute();
  return (
    <div className={`pause-keys${small ? ' is-small' : ''}`}>
      {pauseOptions(new Date(minute)).map((o) => (
        <button
          key={o.id}
          type="button"
          className="pause-key"
          aria-label={`Pausar tudo até ${fmtUntil(Date.now() + o.ms)}`}
          onClick={() => {
            void pause(o.ms);
            onPick?.();
          }}
        >
          <b>{o.label}</b>
          {!small && <span className="mono">{o.id === 'manha' ? 'da manhã' : `até ${fmtUntil(minute + o.ms, minute).replace(' de amanhã', '')}`}</span>}
        </button>
      ))}
    </div>
  );
}

/** Redesenha a cada meio minuto: os horários das teclas andam com o relógio. */
function useMinute() {
  const [at, setAt] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAt(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return at;
}
