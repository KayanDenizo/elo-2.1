// Reações embaixo da mensagem e a janelinha de emojis para reagir.
// A janelinha é uma só para o app todo: abre em cima de quem chamou (o botão
// da mensagem ou o menu) e fecha ao escolher (Shift deixa aberta).
import { Smiley } from '@phosphor-icons/react';
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { LIMITS, type ID, type Message, type Reaction } from '../../../shared/protocol.ts';
import { isTouch } from '../../lib/device.ts';
import { toggleReaction } from '../../lib/reactions.ts';
import { get, nameOf, useStore } from '../../lib/store.ts';
import { Picker } from './Picker.tsx';

type Spot = { left: number; top: number; right: number; bottom: number };
const usePick = create<{ channelId: ID; messageId: ID; at: Spot } | null>(() => null);
const closePick = () => usePick.setState(null, true);

/** Abre a janelinha de emojis para reagir a esta mensagem, perto de `at`. */
export function openReactionPicker(m: Pick<Message, 'id' | 'channelId'>, at: Spot) {
  usePick.setState({ channelId: m.channelId, messageId: m.id, at: { left: at.left, top: at.top, right: at.right, bottom: at.bottom } }, true);
}

/** "Lia, Caio e mais 2 reagiram com 🔥" */
function who(r: Reaction, serverId: ID | undefined, meId: ID | undefined) {
  const s = get();
  const names = r.users.map((u) => (u === meId ? 'você' : nameOf(s, u, serverId)));
  const shown = names.slice(0, 3);
  const rest = names.length - shown.length;
  const list = rest > 0 ? `${shown.join(', ')} e mais ${rest}` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} e ${shown.at(-1)}` : shown[0];
  return `${list} ${r.users.length > 1 ? 'reagiram' : 'reagiu'} com ${r.emoji}`;
}

export function MessageReactions({ message: m, canReact, serverId }: { message: Message; canReact: boolean; serverId?: ID }) {
  const meId = useStore((s) => s.me?.id);
  const list = m.reactions;
  if (!list?.length) return null;
  return (
    <div className="rx-row" role="group" aria-label="Reações">
      {list.map((r) => {
        const mine = Boolean(meId && r.users.includes(meId));
        return (
          <button
            key={r.emoji}
            type="button"
            className={`rx${mine ? ' is-mine' : ''}`}
            disabled={!canReact}
            aria-pressed={mine}
            aria-label={`${r.emoji}, ${r.users.length}. ${who(r, serverId, meId)}`}
            data-tip={who(r, serverId, meId)}
            onClick={() => toggleReaction(m.channelId, m.id, r.emoji)}
          >
            <span className="rx-emoji" aria-hidden="true">
              {r.emoji}
            </span>
            <span className="rx-n mono" aria-hidden="true">
              {r.users.length}
            </span>
          </button>
        );
      })}
      {canReact && list.length < LIMITS.reactionsPerMessage && (
        <button
          type="button"
          className="rx rx-add"
          aria-label="Reagir com outro emoji"
          data-tip="Reagir"
          onClick={(e) => openReactionPicker(m, e.currentTarget.getBoundingClientRect())}
        >
          <Smiley size={15} weight="bold" />
          <span aria-hidden="true">+</span>
        </button>
      )}
    </div>
  );
}

const W = 404;
const H = 440;

/** A janelinha de emojis para reagir (uma só, montada no App). */
export function ReactionPickerHost() {
  const pick = usePick();
  const toggles = useRef<HTMLElement | null>(null);
  const [style, setStyle] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    if (!pick) return setStyle(null);
    const place = () => {
      const width = Math.min(W, innerWidth - 16);
      const height = Math.min(H, innerHeight * 0.62);
      // celular: embaixo, de lado a lado (o dedo alcança)
      if (isTouch() && innerWidth < 600) return setStyle({ left: 8, right: 8, bottom: 8, height });
      const left = Math.max(8, Math.min(pick.at.right - width, innerWidth - width - 8));
      const above = pick.at.top - height - 6 >= 8;
      const top = above ? pick.at.top - height - 6 : Math.max(8, Math.min(pick.at.bottom + 6, innerHeight - height - 8));
      setStyle({ left, top, width, height });
    };
    place();
    addEventListener('resize', place);
    return () => removeEventListener('resize', place);
  }, [pick]);
  // a mensagem sumiu (apagada, troquei de canal): fecha
  const alive = useStore((s) => Boolean(pick && s.history[pick.channelId]?.items.some((m) => m.id === pick.messageId)));
  useLayoutEffect(() => {
    if (pick && !alive) closePick();
  }, [pick, alive]);

  if (!pick || !style) return null;
  return createPortal(
    <div className="rx-picker" style={style}>
      <Picker
        tab="emoji"
        onTab={() => {}}
        canGif={false}
        leaving={false}
        toggles={toggles}
        onClose={closePick}
        onEmoji={(char, keep) => {
          void toggleReaction(pick.channelId, pick.messageId, char);
          if (!keep) closePick();
        }}
        onGif={() => {}}
      />
    </div>,
    document.body,
  );
}
