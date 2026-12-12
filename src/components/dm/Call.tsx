// ============================================================================
// Ligação no privado.
//   · CallStage  — em cima da conversa, enquanto a ligação existe. É uma linha
//                  direta: a voz de cada pessoa sai do retrato dela e atravessa
//                  o fio até a outra. Com câmera ou tela, vira cartões.
//   · CallLayer  — o cartão de "estão te ligando", esteja você onde estiver.
//   · CallLog    — o registro que fica na conversa.
// ============================================================================

import { MicrophoneSlash, Phone, PhoneCall, PhoneDisconnect, PhoneIncoming, PhoneX, SpeakerSlash } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { CallLog, ID, PublicUser, VoiceState } from '../../../shared/protocol.ts';
import { answerCall, callUser, declineCall, incoming, useRinging } from '../../lib/calls.ts';
import { useSpeaking } from '../../lib/hooks.ts';
import { reducedMotion, usePresence } from '../../lib/motion.ts';
import { get, nameOf, useStore, voiceIn } from '../../lib/store.ts';
import { useVoice, voice } from '../../lib/voice/engine.ts';
import { levelOf } from '../../lib/voice/levels.ts';
import { Avatar, Button, IconButton } from '../ui/index.tsx';
import { Dock, ParticipantTile, StreamTile } from '../voice/VoiceStage.tsx';

/** 4 → "0:04", 754 → "12:34", 4000 → "1:06:40" */
function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const mm = Math.floor(s / 60) % 60;
  return `${h ? `${h}:${String(mm).padStart(2, '0')}` : mm}:${String(s % 60).padStart(2, '0')}`;
}

// ------------------------------------------------------------- na conversa --
export function CallButton({ userId, threadId }: { userId: ID; threadId: ID }) {
  const busy = useStore((s) => Boolean(s.calls[threadId]) || Object.values(s.voice).some((v) => v.channelId === threadId));
  const here = useVoice((s) => s.channelId === threadId);
  return (
    <IconButton label="Ligar" tipSide="bottom" disabled={busy || here} onClick={() => callUser(userId)}>
      <Phone size={19} weight="bold" />
    </IconButton>
  );
}

export function CallStage({ threadId }: { threadId: ID }) {
  const thread = useStore((s) => s.dms[threadId]);
  const people = useStore(useShallow((s) => voiceIn(s, threadId)));
  const mine = useVoice((s) => s.channelId === threadId);
  const focus = useVoice((s) => s.focus);
  const mySession = useStore((s) => s.sessionId);
  const ringing = useRinging(threadId);
  if (!thread) return null;

  if (!mine) {
    // caí, recarreguei a página ou atendi em outro aparelho: dá para voltar
    if (!people.length || ringing) return null;
    return (
      <section className="call is-away" aria-label="Ligação">
        <PhoneCall size={18} weight="fill" />
        <span className="grow">A ligação continua.</span>
        <Button size="sm" variant="primary" onClick={() => voice.join(threadId, 'answer')}>
          Voltar para a ligação
        </Button>
      </section>
    );
  }

  const streams = people.filter((p) => p.streaming);
  const visual = streams.length > 0 || people.some((p) => p.camera);
  const focused = streams.find((p) => p.sessionId === focus);
  const rest = streams.filter((p) => p !== focused);
  return (
    <section className={`call${visual ? ' is-visual' : ''}${focused ? ' is-focus' : ''}`} aria-label="Ligação">
      {visual ? (
        <div className="call-tiles">
          {focused && <StreamTile state={focused} isMe={focused.sessionId === mySession} big />}
          <div className="call-grid">
            {rest.map((p) => (
              <StreamTile key={`s-${p.sessionId}`} state={p} isMe={p.sessionId === mySession} />
            ))}
            {people.map((p) => (
              <ParticipantTile key={p.sessionId} state={p} isMe={p.sessionId === mySession} />
            ))}
          </div>
        </div>
      ) : (
        <DirectLine userId={thread.userId} people={people} />
      )}
      <Dock call />
    </section>
  );
}

function DirectLine({ userId, people }: { userId: ID; people: VoiceState[] }) {
  const me = useStore((s) => s.me);
  const other = useStore((s) => s.users[userId]);
  const mySession = useStore((s) => s.sessionId);
  const mine = people.find((p) => p.sessionId === mySession);
  const theirs = people.find((p) => p.userId === userId);
  const linked = useVoice((s) => Boolean(theirs && s.peerState[theirs.sessionId] === 'connected'));
  const ringing = useRinging(theirs?.channelId ?? mine?.channelId ?? '');
  const micError = useVoice((s) => s.micError);
  // a ligação começou quando a segunda pessoa entrou
  const both = mine && theirs ? Math.max(mine.joinedAt, theirs.joinedAt) : null;
  // caiu e voltou: o relógio continua de onde estava
  const began = useRef<number | null>(null);
  if (both && began.current === null) began.current = both;
  const since = both && began.current;
  return (
    <div className="line">
      <End user={me} state={mine} levelKey="self" label="você" />
      <div className="line-mid">
        <Wire from="self" to={theirs ? `voice:${theirs.sessionId}` : null} left={me?.accent} right={other?.accent} calling={!theirs} />
        <p className="line-state" role="status">
          {since && linked ? (
            <Elapsed since={since} />
          ) : theirs ? (
            'ligando a voz…'
          ) : ringing ? (
            'chamando…'
          ) : mine ? (
            'esperando voltar…'
          ) : (
            'abrindo a linha…'
          )}
        </p>
        {micError && <p className="line-warn">{micError} Você só ouve.</p>}
      </div>
      <End user={other} state={theirs} levelKey={theirs ? `voice:${theirs.sessionId}` : null} label={other?.displayName ?? 'alguém'} waiting={!theirs} />
    </div>
  );
}

function End({ user, state, levelKey, label, waiting }: { user: PublicUser | null | undefined; state?: VoiceState; levelKey: string | null; label: string; waiting?: boolean }) {
  const speaking = useSpeaking(levelKey) && !state?.muted;
  return (
    <div className={`line-end${waiting ? ' is-waiting' : ''}${speaking ? ' is-speaking' : ''}`} style={{ '--accent': user?.accent } as CSSProperties}>
      <span className="line-face">
        <Avatar user={user} size={76} ring="var(--ink-2)" />
        {state?.deafened ? (
          <i className="line-flag" title="sem ouvir">
            <SpeakerSlash size={13} weight="fill" />
          </i>
        ) : state?.muted ? (
          <i className="line-flag" title="mudo">
            <MicrophoneSlash size={13} weight="fill" />
          </i>
        ) : null}
      </span>
      <span className="line-name">{label}</span>
    </div>
  );
}

function Elapsed({ since }: { since: number }) {
  const seconds = () => (Date.now() + get().clockOffset - since) / 1000;
  const [now, setNow] = useState(seconds);
  useEffect(() => {
    const t = setInterval(() => setNow(seconds()), 500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [since]);
  return <time className="mono line-time">{clock(now)}</time>;
}

/**
 * O fio. Cada ponta empurra o próprio volume para dentro dele, e a onda viaja
 * até o outro lado na cor de quem falou. Chamando, saem só pulsos da minha ponta.
 */
function Wire({ from, to, left, right, calling }: { from: string; to: string | null; left?: string; right?: string; calling: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    const still = reducedMotion();
    const STEPS = 72;
    const sent = new Float32Array(STEPS);
    const got = new Float32Array(STEPS);
    const css = getComputedStyle(canvas);
    const wire = css.getPropertyValue('--wire');
    const mineColor = left || css.color;
    const theirColor = right || css.color;
    // abaixo disso é barulho do quarto, não voz
    const loud = (key: string | null) => Math.min(1, Math.max(0, ((key ? levelOf(key) : 0) - 0.26) / 0.5));
    let raf = 0;
    let last = 0;
    let t = 0;

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 24) return;
      last = now;
      t += 1;
      const ping = calling ? Math.max(0, 1 - Math.abs((t % 46) - 6) / 6) * 0.8 : 0;
      sent.copyWithin(1, 0);
      got.copyWithin(1, 0);
      sent[0] = calling ? ping : loud(from);
      got[0] = loud(to);
      paint();
    };
    const paint = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const mid = h / 2;
      g.strokeStyle = wire;
      g.lineWidth = 1;
      g.setLineDash(calling ? [3, 5] : []);
      g.beginPath();
      g.moveTo(0, mid);
      g.lineTo(w, mid);
      g.stroke();
      g.setLineDash([]);
      for (const [buf, dir, color] of [
        [sent, 1, mineColor],
        [got, -1, theirColor],
      ] as const) {
        if (!buf.some((v) => v > 0.02)) continue;
        g.strokeStyle = color;
        g.lineWidth = 2;
        g.lineJoin = 'round';
        g.beginPath();
        for (let x = 0; x <= w; x += 2) {
          const along = dir === 1 ? x / w : 1 - x / w; // 0 = na boca de quem fala
          const at = along * (STEPS - 1);
          const i = Math.floor(at);
          const level = buf[i] + ((buf[i + 1] ?? buf[i]) - buf[i]) * (at - i);
          const tips = Math.min(1, along * 12, (1 - along) * 12);
          const y = mid + Math.sin(along * w * 0.16 - t * 0.55) * level * tips * (mid - 3);
          if (x === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      }
    };
    if (still) {
      paint();
      return;
    }
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [from, to, left, right, calling]);
  return <canvas ref={ref} className="line-wire" aria-hidden="true" />;
}

// --------------------------------------------------------- estão te ligando --
export function CallLayer() {
  const here = useVoice((s) => s.channelId);
  const ids = useStore(useShallow((s) => incoming(s, here)));
  const { item, leaving } = usePresence(ids[0] ?? null, 180);
  if (!item) return null;
  return <Incoming key={item} threadId={item} leaving={leaving} more={ids.length - 1} />;
}

function Incoming({ threadId, leaving, more }: { threadId: ID; leaving: boolean; more: number }) {
  const userId = useStore((s) => s.dms[threadId]?.userId ?? '');
  const user = useStore((s) => s.users[userId]);
  const name = useStore((s) => nameOf(s, userId));
  const room = useVoice((s) => s.channelId);
  // atender tira da sala (ou da ligação) em que estou: avisa antes
  const where = useStore((s) => (room ? (s.channels[room]?.name ?? (s.dms[room] ? `ligação com ${nameOf(s, s.dms[room].userId)}` : null)) : null));
  return (
    <section
      className={`ring${leaving ? ' is-leaving' : ''}`}
      style={{ '--accent': user?.accent } as CSSProperties}
      role="alertdialog"
      aria-live="assertive"
      aria-label={`${name} está te ligando`}
    >
      <span className="ring-face">
        <i aria-hidden="true" />
        <i aria-hidden="true" />
        <Avatar user={user} size={54} ring="transparent" animate />
      </span>
      <div className="ring-text">
        <strong>{name}</strong>
        <small>{where ? `Atender tira você de ${where}` : more > 0 ? `te ligando, e mais ${more} na espera` : 'está te ligando'}</small>
      </div>
      <div className="ring-actions">
        <button className="ring-btn is-no" onClick={() => declineCall(threadId)} aria-label="Recusar" data-tip="Recusar" data-tip-side="bottom">
          <PhoneDisconnect size={21} weight="fill" />
        </button>
        <button className="ring-btn is-yes" onClick={() => answerCall(threadId)}>
          <Phone size={20} weight="fill" />
          Atender
        </button>
      </div>
    </section>
  );
}

// ---------------------------------------------------- o registro na conversa --
function howLong(seconds: number) {
  if (seconds < 60) return `${Math.max(1, seconds)} s`;
  const min = Math.round(seconds / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}

export function CallLogLine({ call, mine, threadId }: { call: CallLog; mine: boolean; threadId: ID }) {
  const userId = useStore((s) => s.dms[threadId]?.userId);
  const busy = useStore((s) => Boolean(s.calls[threadId]) || Object.values(s.voice).some((v) => v.channelId === threadId));
  const missed = !call.answered;
  return (
    <div className={`call-log${missed && !mine ? ' is-missed' : ''}`}>
      {!missed ? <PhoneCall size={17} weight="fill" /> : mine ? <PhoneX size={17} weight="fill" /> : <PhoneIncoming size={17} weight="fill" />}
      <span>{!missed ? 'Ligação' : mine ? 'Ligou e ninguém atendeu' : 'Ligação perdida'}</span>
      {!missed && <span className="call-log-time">{howLong(call.seconds)}</span>}
      {missed && userId && !busy && (
        <button className="link-btn" onClick={() => callUser(userId)}>
          {mine ? 'Ligar de novo' : 'Ligar de volta'}
        </button>
      )}
    </div>
  );
}
