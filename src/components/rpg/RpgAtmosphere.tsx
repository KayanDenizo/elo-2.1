// A cara do modo RPG e a passagem para ela.
//
// Com o servidor aberto em modo RPG, o <html> ganha data-rpg e o rpg.css
// troca a paleta e as letras. Quando o mestre liga o modo com a turma olhando,
// a troca não é seca: o rádio sai do fim da escala, chia, cai numa estação
// que não devia existir, um sigilo se desenha no escuro com o nome da
// campanha, e o servidor reaparece do centro para fora, já do outro lado.
// Desligando, o caminho de volta é mais curto: chiado e a estação comum.
import { useEffect, useRef, useState } from 'react';
import { reducedMotion } from '../../lib/motion.ts';
import { rpgOf } from '../../lib/rpg.ts';
import { play } from '../../lib/sounds.ts';
import { useStore } from '../../lib/store.ts';

/** Quando a paleta troca, por baixo do escuro. */
const SWITCH = { in: 1500, out: 620 };
const END = { in: 2700, out: 1400 };

interface Run {
  dir: 'in' | 'out';
  title: string;
  key: number;
}

export function RpgAtmosphere() {
  const serverId = useStore((s) => (s.view.kind === 'server' ? s.view.serverId : null));
  const on = useStore((s) => Boolean(rpgOf(s, serverId)?.on));
  const title = useStore((s) => rpgOf(s, serverId)?.title ?? '');
  const [shown, setShown] = useState(on);
  const [run, setRun] = useState<Run | null>(null);
  const last = useRef({ serverId, on });

  useEffect(() => {
    const prev = last.current;
    last.current = { serverId, on };
    // trocou de servidor ou abriu agora: troca na hora, sem cerimônia
    if (prev.serverId !== serverId || prev.on === on || reducedMotion()) {
      setShown(on);
      setRun(null);
      if (prev.serverId === serverId && prev.on !== on) play(on ? 'rpgIn' : 'rpgOut');
      return;
    }
    const dir = on ? 'in' : 'out';
    setRun({ dir, title, key: Date.now() });
    play(on ? 'rpgIn' : 'rpgOut');
    const a = setTimeout(() => setShown(on), SWITCH[dir]);
    const b = setTimeout(() => setRun(null), END[dir]);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
      setShown(on);
    };
  }, [serverId, on]);

  useEffect(() => {
    document.documentElement.toggleAttribute('data-rpg', shown);
  }, [shown]);
  useEffect(() => () => document.documentElement.removeAttribute('data-rpg'), []);

  return run ? <Passage key={run.key} run={run} /> : null;
}

function Passage({ run }: { run: Run }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  // chiado: ruído novo a cada quadro, numa tela pequena esticada
  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext('2d');
    if (!el || !g) return;
    const img = g.createImageData(el.width, el.height);
    let raf = 0;
    const until = performance.now() + (run.dir === 'in' ? 1100 : 900);
    const frame = (now: number) => {
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const v = (Math.random() * 255) | 0;
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255;
      }
      // faixas de interferência
      const band = ((now / 7) | 0) % el.height;
      for (let x = 0; x < el.width; x++) {
        const at = (band * el.width + x) * 4;
        d[at] = d[at + 1] = d[at + 2] = 235;
      }
      g.putImageData(img, 0, 0);
      if (now < until) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [run.dir]);

  const name = run.title.trim() || 'Modo RPG';
  return (
    <div className={`rpgx is-${run.dir}`} aria-live="polite">
      <canvas ref={canvas} className="rpgx-static" width={200} height={112} aria-hidden="true" />
      <div className="rpgx-dial" aria-hidden="true">
        <div className="rpgx-scale">
          {[88, 92, 96, 100, 104, 108].map((f) => (
            <span key={f} className="rpgx-mark">
              <i />
              <b className="mono">{f}</b>
            </span>
          ))}
          <span className="rpgx-mark is-beyond">
            <i />
            <b className="mono">???</b>
          </span>
        </div>
        <span className="rpgx-needle" />
      </div>
      {run.dir === 'in' && (
        <>
          <div className="rpgx-dark" aria-hidden="true" />
          <span className="rpgx-ring" aria-hidden="true" />
          <div className="rpgx-center">
            <Sigil className="rpgx-sigil" />
            <p className="rpgx-title">{name}</p>
            <p className="rpgx-sub mono">frequência ??? · modo RPG</p>
          </div>
        </>
      )}
      {run.dir === 'out' && <p className="rpgx-back mono">sinal recuperado · {name}</p>}
    </div>
  );
}

/**
 * O sigilo da Sintonia no modo RPG: o mostrador de um rádio virado em círculo
 * de invocação. Anel com as marcas da escala, a antena atravessando, a onda
 * que corta o meio e o triângulo de cabeça para baixo.
 */
export function Sigil({ className, size = 160 }: { className?: string; size?: number }) {
  const ticks = Array.from({ length: 24 }, (_, i) => i * 15);
  return (
    <svg className={className} width={size} height={size} viewBox="-60 -60 120 120" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
      <circle className="sg-a" r="52" strokeWidth="1.4" />
      <circle className="sg-b" r="44" strokeWidth="0.8" strokeDasharray="2 4" />
      {ticks.map((deg) => (
        <line key={deg} className="sg-t" x1="0" y1={deg % 45 ? -48 : -50.5} x2="0" y2="-44.5" strokeWidth={deg % 45 ? 0.7 : 1.2} transform={`rotate(${deg})`} />
      ))}
      <path className="sg-c" d="M0 38 L-33 -19 L33 -19 Z" strokeWidth="1.3" strokeLinejoin="round" />
      <path className="sg-d" d="M-40 6 C-30 -8 -22 -8 -13 6 S5 20 13 6 S31 -8 40 6" strokeWidth="1.3" />
      <path className="sg-e" d="M0 -58 L0 46" strokeWidth="1" />
      <circle className="sg-f" cy="-19" r="4.5" strokeWidth="1.2" />
      <circle className="sg-g" r="2" fill="currentColor" stroke="none" />
    </svg>
  );
}
