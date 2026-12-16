import { Plus, SignIn, SpeakerHigh } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ID } from '../../../shared/protocol.ts';
import { plural } from '../../lib/format.ts';
import { useSettings } from '../../lib/settings.ts';
import { openModal, openServer, useStore } from '../../lib/store.ts';
import { RadioScene } from '../auth/LazyRadioScene.tsx';
import { HeadNews } from '../shell/WhatsNew.tsx';
import { TuningNeedle } from '../shell/TuningNeedle.tsx';
import { BotFace } from '../voice/BotFace.tsx';
import { Avatar, Button, ServerIcon } from '../ui/index.tsx';

export function HomeView() {
  const order = useStore((s) => s.serverOrder);
  const scene3d = useSettings((s) => s.scene3d);
  const reduceMotion = useSettings((s) => s.reduceMotion);
  // Cada servidor é uma estação: passar o mouse nele leva a agulha do rádio até lá.
  const [station, setStation] = useState<number | null>(null);

  return (
    <div className="home">
      <header className={`home-hero${scene3d ? ' has-radio' : ''}`}>
        <span className="home-news">
          <HeadNews />
        </span>
        {scene3d && (
          <figure className="home-radio">
            <RadioScene className="home-scene" animate={!reduceMotion} station={station} zoom={1.22} interactive />
            <figcaption className="home-radio-hint">arraste para girar · rodinha sintoniza</figcaption>
          </figure>
        )}
        <Clock />
        <p className="home-sub">{order.length === 0 ? 'Crie o servidor do seu grupo, ou entre no de alguém com um convite.' : <WhoIsOn />}</p>
        <div className="home-actions">
          <Button size="lg" variant={order.length ? 'ghost' : 'primary'} icon={<Plus size={18} weight="bold" />} onClick={() => openModal({ kind: 'create-server' })}>
            Criar servidor
          </Button>
          <Button size="lg" variant="ghost" icon={<SignIn size={18} weight="bold" />} onClick={() => openModal({ kind: 'join-server' })}>
            Entrar com convite
          </Button>
          <Button size="lg" variant="ghost" icon={<BotFace level="medium" size={22} />} onClick={() => openModal({ kind: 'chess' })}>
            Xadrez com o robô
          </Button>
        </div>
      </header>

      {order.length > 0 && (
        <section className="home-servers">
          <h2 className="legend">
            Seus servidores <span className="legend-count">{order.length}</span>
          </h2>
          {/* a lista é o mostrador: a agulha corre pela régua até o servidor sob o mouse */}
          <div className="home-dial has-dial">
            <TuningNeedle selector=".home-server.is-tuned" />
            <ul onPointerLeave={() => setStation(null)} onBlur={() => setStation(null)}>
              {order.map((id, i) => (
                <ServerRow key={id} id={id} tuned={station === i} onTune={() => setStation(i)} />
              ))}
            </ul>
          </div>
        </section>
      )}
    </div>
  );
}

/** Celular: a lista é a própria tela de Início, então a saudação e os dois caminhos de entrada vão no alto dela. */
export function HomeHello() {
  const empty = useStore((s) => s.serverOrder.length === 0);
  return (
    <header className="home-hello">
      <Clock />
      <HeadNews />
      <p className="home-sub">{empty ? 'Crie o servidor do seu grupo, ou entre no de alguém com um convite.' : <WhoIsOn />}</p>
      {empty && (
        <div className="home-actions">
          <Button variant="primary" icon={<Plus size={18} weight="bold" />} onClick={() => openModal({ kind: 'create-server' })}>
            Criar servidor
          </Button>
          <Button variant="ghost" icon={<SignIn size={18} weight="bold" />} onClick={() => openModal({ kind: 'join-server' })}>
            Entrar com convite
          </Button>
        </div>
      )}
    </header>
  );
}

const DAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
const TWO = (n: number) => String(n).padStart(2, '0');

/** O Início é um rádio-relógio: a hora grande, como no visor, e o dia embaixo. */
function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    // acorda na virada de cada minuto, e não a cada segundo
    const tick = () => {
      const at = new Date();
      setNow(at);
      timer = window.setTimeout(tick, 60_000 - at.getSeconds() * 1000 - at.getMilliseconds() + 20);
    };
    tick();
    return () => clearTimeout(timer);
  }, []);
  const hh = TWO(now.getHours());
  const mm = TWO(now.getMinutes());
  return (
    <div className="home-clock">
      <h1 className="home-time" aria-label={`${hh}:${mm}`}>
        <span>{hh}</span>
        <i aria-hidden="true">:</i>
        <span>{mm}</span>
      </h1>
      <p className="home-date">{DAY.format(now)}</p>
    </div>
  );
}

/** Quantas pessoas (fora você) estão no ar agora, somando os seus servidores. */
function WhoIsOn() {
  const { on, talking } = useStore(
    useShallow((s) => {
      const ids = new Set<ID>();
      for (const sid of s.serverOrder) for (const uid of Object.keys(s.members[sid] ?? {})) ids.add(uid);
      ids.delete(s.me?.id ?? '');
      const voices = new Set(Object.values(s.voice).map((v) => v.userId));
      let on = 0;
      let talking = 0;
      for (const uid of ids) {
        if ((s.presence[uid] ?? 'offline') !== 'offline') on++;
        if (voices.has(uid)) talking++;
      }
      return { on, talking };
    }),
  );
  if (!on) return <>Ninguém mais no ar por enquanto.</>;
  return (
    <>
      {plural(on, 'pessoa no ar', 'pessoas no ar')}
      {talking > 0 && `, ${talking} em voz`}.
    </>
  );
}

function ServerRow({ id, tuned, onTune }: { id: ID; tuned: boolean; onTune: () => void }) {
  const server = useStore((s) => s.servers[id]);
  // Seletores separados: um objeto com array dentro seria "novo" a cada leitura
  // e o React entraria em loop de renderização.
  const total = useStore((s) => Object.keys(s.members[id] ?? {}).length);
  const online = useStore((s) => Object.keys(s.members[id] ?? {}).filter((u) => (s.presence[u] ?? 'offline') !== 'offline').length);
  const inVoice = useStore(useShallow((s) => Object.values(s.voice).filter((v) => v.serverId === id).map((v) => v.userId)));
  const users = useStore((s) => s.users);
  if (!server) return null;
  return (
    <li>
      <button className={`home-server${tuned ? ' is-tuned' : ''}`} onClick={() => openServer(id)} onPointerEnter={onTune} onFocus={onTune}>
        <ServerIcon server={server} size={44} />
        <strong>{server.name}</strong>
        {inVoice.length > 0 && (
          <span className="home-server-voice">
            <SpeakerHigh size={15} weight="fill" aria-label="em voz" />
            <span className="avatar-stack">
              {inVoice.slice(0, 5).map((uid) => (
                <Avatar key={uid} user={users[uid]} size={24} ring="var(--ink-2)" />
              ))}
            </span>
            {inVoice.length > 5 && `+${inVoice.length - 5}`}
          </span>
        )}
        <span className="home-server-count">
          <b>{online}</b> de {total} no ar
        </span>
      </button>
    </li>
  );
}
