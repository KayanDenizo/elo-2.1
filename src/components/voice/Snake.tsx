// A arena da cobrinha no palco da sala. O desenho imita o visor de pontinhos
// de um rádio: cada casa é um ponto, e a cobra acende na cor da pessoa.
import { Crown, SignOut } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ID } from '../../../shared/protocol.ts';
import { SNAKE, type SnakeDir, type SnakeGame } from '../../../shared/snake.ts';
import { plural } from '../../lib/format.ts';
import { reducedMotion } from '../../lib/motion.ts';
import { enterSnake, inSnake, leaveSnake, snakeSecondsLeft, startSnakeRound, turnSnake, useSnake } from '../../lib/snake.ts';
import { get, nameOf, useStore } from '../../lib/store.ts';
import { Avatar, Button, IconButton } from '../ui/index.tsx';

/** A arena desta sala, se é para ela aparecer no meu palco. */
export function useSnakeStage(channelId: ID): boolean {
  return useSnake((s) => s.game?.channelId === channelId && (inSnake(s.game) || s.hidden !== s.game.id));
}

const KEYS: Record<string, SnakeDir> = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };

export function SnakeArena() {
  const { phase, winner, mine } = useSnake(useShallow((s) => ({ phase: s.game?.phase ?? 'wait', winner: s.game?.winner ?? null, mine: inSnake(s.game) })));
  const solo = useSnake((s) => s.game?.players.length === 1);
  const playing = mine && (phase === 'play' || phase === 'count');

  // setas e WASD, menos enquanto a pessoa escreve no chat
  useEffect(() => {
    if (!playing) return;
    const onKey = (e: KeyboardEvent) => {
      const dir = KEYS[e.code];
      if (dir === undefined || e.ctrlKey || e.altKey || e.metaKey) return;
      if ((e.target as HTMLElement).closest?.('input, textarea, [contenteditable=true], [role=dialog]')) return;
      e.preventDefault();
      turnSnake(dir);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playing]);

  // no toque: arrastar para o lado que quer ir
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onMove = (e: PointerEvent) => {
    const from = swipe.current;
    if (!from) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
    turnSnake(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0);
    swipe.current = { x: e.clientX, y: e.clientY };
  };

  return (
    <section className="snake" aria-label="Cobrinha">
      <div className="snake-in">
      <div
        className="snake-screen"
        onPointerDown={(e) => {
          if (playing) swipe.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={onMove}
        onPointerUp={() => (swipe.current = null)}
        onPointerCancel={() => (swipe.current = null)}
      >
        <Screen />
        {phase === 'count' && <Countdown />}
        {phase === 'over' && <Verdict winner={winner} solo={solo} />}
      </div>
      <aside className="snake-side">
        <Board />
        <Actions phase={phase} mine={mine} />
      </aside>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ visor --
function Screen() {
  const ref = useRef<HTMLCanvasElement>(null);
  const users = useStore((s) => s.users);

  useEffect(() => {
    const el = ref.current!;
    const css = getComputedStyle(el);
    const color = (name: string) => css.getPropertyValue(name).trim();
    const still = reducedMotion();
    let raf = 0;
    /** casas de quem acabou de cair, piscando antes de apagar */
    let crash: { cells: number[]; color: string; at: number }[] = [];
    let before: SnakeGame | null = null;

    const draw = () => {
      raf = 0;
      const g = useSnake.getState().game;
      if (!g) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(el.clientWidth * dpr);
      if (!w) return;
      const cell = w / SNAKE.w;
      const h = Math.round(cell * SNAKE.h);
      if (el.width !== w || el.height !== h) (el.width = w), (el.height = h);
      const c = el.getContext('2d')!;
      c.clearRect(0, 0, w, h);
      const x = (i: number) => (i % SNAKE.w) * cell;
      const y = (i: number) => Math.floor(i / SNAKE.w) * cell;

      // os pontos apagados do visor
      c.fillStyle = color('--snake-dot');
      const dot = Math.max(1, cell * 0.14);
      for (let i = 0; i < SNAKE.w * SNAKE.h; i++) {
        c.beginPath();
        c.arc(x(i) + cell / 2, y(i) + cell / 2, dot / 1.6, 0, 7);
        c.fill();
      }
      const block = (i: number, pad: number, r: number) => {
        c.beginPath();
        c.roundRect(x(i) + cell * pad, y(i) + cell * pad, cell * (1 - 2 * pad), cell * (1 - 2 * pad), cell * r);
        c.fill();
      };

      // comida: um ponto aceso, com o brilho em volta
      for (const f of g.food) {
        c.fillStyle = color('--snake-food-glow');
        block(f, -0.08, 0.6);
        c.fillStyle = color('--snake-food');
        block(f, 0.24, 0.3);
      }

      const now = performance.now();
      for (const p of g.players) {
        const tint = users[p.userId]?.accent || color('--snake-food');
        p.body.forEach((i, k) => {
          c.globalAlpha = k === 0 ? 1 : Math.max(0.5, 0.92 - k * 0.018);
          c.fillStyle = tint;
          // bloquinhos separados, como num visor de verdade
          block(i, k === 0 ? 0 : 0.07, k === 0 ? 0.34 : 0.2);
        });
        c.globalAlpha = 1;
        // os olhos, olhando para onde ela vai
        const head = p.body[0];
        if (head !== undefined) {
          const second = p.body[1] ?? head;
          const dx = Math.sign((head % SNAKE.w) - (second % SNAKE.w));
          const dy = Math.sign(Math.floor(head / SNAKE.w) - Math.floor(second / SNAKE.w));
          c.fillStyle = color('--snake-screen');
          for (const side of [-1, 1]) {
            c.beginPath();
            c.arc(x(head) + cell * (0.5 + dx * 0.18 + dy * side * 0.2), y(head) + cell * (0.5 + dy * 0.18 + dx * side * 0.2), cell * 0.1, 0, 7);
            c.fill();
          }
        }
      }

      crash = crash.filter((k) => now - k.at < 620);
      for (const k of crash) {
        if (!still && Math.floor((now - k.at) / 90) % 2) continue;
        c.fillStyle = k.color;
        for (const i of k.cells) block(i, 0.2, 0.2);
      }
      if (crash.length) queue();
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };

    const off = useSnake.subscribe(({ game }) => {
      if (game && before?.id === game.id) {
        for (const [i, p] of game.players.entries()) {
          const old = before.players[i];
          if (old?.alive && !p.alive && old.userId === p.userId && old.body.length) crash.push({ cells: old.body, color: users[p.userId]?.accent || '#fff', at: performance.now() });
        }
      }
      before = game;
      queue();
    });
    before = useSnake.getState().game;
    const ro = new ResizeObserver(queue);
    ro.observe(el);
    queue();
    return () => {
      off();
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [users]);

  return <canvas ref={ref} className="snake-canvas" style={{ aspectRatio: `${SNAKE.w} / ${SNAKE.h}` }} aria-hidden="true" />;
}

function Countdown() {
  const [left, setLeft] = useState(() => snakeSecondsLeft(useSnake.getState().game!));
  useEffect(() => {
    const t = setInterval(() => {
      const g = useSnake.getState().game;
      if (g) setLeft(snakeSecondsLeft(g));
    }, 100);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="snake-over" role="status">
      <strong key={left} className="snake-count">
        {left || 'já!'}
      </strong>
    </div>
  );
}

function Verdict({ winner, solo }: { winner: ID | null; solo: boolean }) {
  const { size, record, best } = useSnake(useShallow((s) => ({ size: s.game?.players.find((p) => p.userId === get().me?.id)?.size ?? s.game?.players[0]?.size ?? 0, record: s.record, best: s.best })));
  const me = useStore((s) => s.me?.id);
  const name = useStore((s) => (winner ? nameOf(s, winner, useSnake.getState().game?.serverId) : ''));
  return (
    <div className="snake-over" role="status">
      <strong>{solo ? `Tamanho ${size}` : winner === me ? 'Você ganhou!' : winner ? `${name} ganhou` : 'Empate'}</strong>
      {record ? <span>Seu novo recorde: {best}</span> : solo && best > size ? <span>Seu recorde é {best}</span> : null}
    </div>
  );
}

// -------------------------------------------------------------- ao lado --
function Board() {
  const rows = useSnake(useShallow((s) => (s.game?.players ?? []).map((p) => `${p.userId}|${p.alive ? p.body.length : p.size}|${p.alive ? 1 : 0}`)));
  const { phase, winner, serverId } = useSnake(useShallow((s) => ({ phase: s.game?.phase, winner: s.game?.winner, serverId: s.game?.serverId })));
  const users = useStore((s) => s.users);
  const live = phase === 'play' || phase === 'count';
  const list = rows.map((r) => r.split('|') as [string, string, string]);
  if (phase === 'play' || phase === 'over') list.sort((a, b) => Number(b[0] === winner) - Number(a[0] === winner) || Number(b[2]) - Number(a[2]) || Number(b[1]) - Number(a[1]));
  return (
    <ul className="snake-board">
      {list.map(([id, size, alive]) => (
        <li key={id} className={phase === 'play' && alive === '0' ? 'is-out' : ''}>
          <Avatar user={users[id]} size={26} ring="var(--ink-2)" />
          <span className="grow">{nameOf(get(), id, serverId)}</span>
          {winner === id && phase === 'over' && <Crown size={15} weight="fill" className="snake-crown" aria-label="ganhou" />}
          {(live || phase === 'over') && <b>{size}</b>}
        </li>
      ))}
    </ul>
  );
}

function Actions({ phase, mine }: { phase: SnakeGame['phase']; mine: boolean }) {
  const n = useSnake((s) => s.game?.players.length ?? 0);
  const full = n >= SNAKE.players;
  return (
    <div className="snake-actions">
      {phase === 'wait' && <p>{mine ? (n === 1 ? 'Comece agora para treinar, ou espere a galera entrar.' : `${plural(n, 'pessoa', 'pessoas')} na arena. Quem ficar por último ganha.`) : 'A arena está aberta. Cabe até 6 pessoas.'}</p>}
      {(phase === 'play' || phase === 'count') && <p>{mine ? 'Setas ou WASD. No toque, arraste o dedo.' : 'Você está assistindo.'}</p>}
      <div>
        {!mine && (phase === 'wait' || phase === 'over') && (
          <Button variant="primary" size="sm" disabled={full} onClick={enterSnake}>
            {full ? 'Arena cheia' : 'Entrar na arena'}
          </Button>
        )}
        {mine && (phase === 'wait' || phase === 'over') && (
          <Button variant="primary" size="sm" onClick={startSnakeRound}>
            {phase === 'wait' ? 'Começar' : 'Jogar de novo'}
          </Button>
        )}
        <IconButton label={mine ? 'Sair da arena' : 'Parar de assistir'} tipSide="left" onClick={leaveSnake}>
          <SignOut size={18} weight="bold" />
        </IconButton>
      </div>
    </div>
  );
}
