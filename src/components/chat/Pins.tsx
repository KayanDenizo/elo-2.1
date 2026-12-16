// Mensagens fixadas: o painel ao lado do chat (no lugar dos membros, como a
// busca), o botão no topo do canal e o "fixar/desafixar" do menu da mensagem.
import { PushPinSimple, PushPinSimpleSlash, X } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import type { ID, Message, Pinned } from '../../../shared/protocol.ts';
import { decodeRoleMentions } from '../../../shared/perms.ts';
import { api } from '../../lib/api.ts';
import { goToMessage } from '../../lib/actions.ts';
import { fmtFull, fmtStamp } from '../../lib/format.ts';
import { canI } from '../../lib/perms.ts';
import { get, nameOf, onServerEvent, toast, useStore, type ChatMessage, type State } from '../../lib/store.ts';
import { useDevice } from '../../lib/device.ts';
import { Avatar, IconButton } from '../ui/index.tsx';
import { attachmentsLabel, closeSearch } from './Search.tsx';

export const usePins = create<{ channelId: ID | null }>(() => ({ channelId: null }));
export const closePins = () => usePins.setState({ channelId: null });

/** O canal ou a conversa aberta agora. */
const hereOf = (s: State) => (s.view.kind === 'server' ? s.view.channelId : s.view.kind === 'dm' ? s.view.threadId : null);

export function togglePins() {
  const here = hereOf(get());
  if (!here || usePins.getState().channelId === here) return closePins();
  closeSearch();
  usePins.setState({ channelId: here });
}
export function usePinsHere() {
  const open = usePins((s) => s.channelId);
  const here = useStore(hereOf);
  return Boolean(open && open === here);
}

/** No servidor fixa quem pode apagar mensagens dos outros; no privado, os dois. */
export function canPin(s: State, m: Pick<ChatMessage, 'channelId' | 'pending' | 'call'>) {
  if (m.pending || m.call) return false;
  const ch = s.channels[m.channelId];
  if (ch) return canI(s, ch.serverId, 'manageMessages');
  const dm = s.dms[m.channelId];
  return Boolean(dm && !s.blocked.includes(dm.userId));
}

export async function setPinned(m: Pick<Message, 'id'>, on: boolean) {
  try {
    await api<Message>(on ? 'PUT' : 'DELETE', `/messages/${m.id}/pin`);
    toast(on ? 'Mensagem fixada.' : 'Mensagem desafixada.', 'ok');
  } catch (err: any) {
    toast(err.message || 'Não deu para fixar agora.', 'error');
  }
}

const pinsPath = (channelId: ID) => (get().dms[channelId] ? `/dms/${channelId}/pins` : `/channels/${channelId}/pins`);

/** A marquinha na mensagem fixada. */
export function PinMark({ pinned, serverId, loose }: { pinned: Pinned; serverId?: ID; loose?: boolean }) {
  const who = useStore((s) => (pinned.by ? (pinned.by === s.me?.id ? 'você' : nameOf(s, pinned.by, serverId)) : 'alguém'));
  return (
    <span className={`msg-pin${loose ? ' is-loose' : ''}`} data-tip={`Fixada por ${who} · ${fmtFull(pinned.at)}`}>
      <PushPinSimple size={12} weight="fill" />
      <span>fixada</span>
    </span>
  );
}

export function PinsButton() {
  const on = usePinsHere();
  return (
    <IconButton label={on ? 'Fechar as fixadas' : 'Mensagens fixadas'} active={on} tipSide="bottom" onClick={togglePins}>
      <PushPinSimple size={19} weight={on ? 'fill' : 'bold'} />
    </IconButton>
  );
}

export function PinsPanel() {
  const channelId = usePins((s) => s.channelId);
  const narrow = useDevice((s) => s.narrow);
  const [list, setList] = useState<Message[] | null>(null);
  const [failed, setFailed] = useState(false);
  const serverId = useStore((s) => (channelId ? s.channels[channelId]?.serverId : undefined));
  const where = useStore((s) => (channelId ? (s.channels[channelId] ? `#${s.channels[channelId].name}` : nameOf(s, s.dms[channelId]?.userId ?? null)) : ''));
  const mayUnpin = useStore((s) => (channelId ? canPin(s, { channelId, pending: false }) : false));

  useEffect(() => {
    if (!channelId) return;
    let alive = true;
    const load = () =>
      api<Message[]>('GET', pinsPath(channelId)).then(
        (r) => alive && (setList(r), setFailed(false)),
        () => alive && setFailed(true),
      );
    setList(null);
    void load();
    // alguém fixou, desafixou ou apagou aqui: a lista acompanha
    const off = onServerEvent((e) => {
      if (e.t === 'message.update' && e.message.channelId === channelId) {
        setList((l) => {
          if (!l) return l;
          const rest = l.filter((m) => m.id !== e.message.id);
          if (!e.message.pinned) return rest;
          const had = l.some((m) => m.id === e.message.id);
          return had ? l.map((m) => (m.id === e.message.id ? e.message : m)) : [e.message, ...rest];
        });
      } else if (e.t === 'message.delete' && e.channelId === channelId) {
        setList((l) => l && l.filter((m) => m.id !== e.id));
      }
    });
    return () => {
      alive = false;
      off();
    };
  }, [channelId]);

  if (!channelId) return null;
  return (
    <aside className="search-panel pins-panel" aria-label="Mensagens fixadas">
      <header className="sr-head pins-head">
        <PushPinSimple size={17} weight="fill" className="pins-icon" />
        <span className="pins-title">
          Fixadas <span className="pins-where">em {where}</span>
        </span>
        <button type="button" className="sr-x" onClick={closePins} aria-label="Fechar as fixadas">
          <X size={16} weight="bold" />
        </button>
      </header>
      {list && list.length > 0 && (
        <div className="sr-count">
          <span className="label">Mensagens</span>
          <i />
          <span className="mono">{list.length}</span>
        </div>
      )}
      <div className="sr-body">
        {failed ? (
          <div className="sr-empty">
            <p>Não deu para carregar as fixadas.</p>
          </div>
        ) : !list ? (
          <div className="sr-empty">
            <p>Carregando…</p>
          </div>
        ) : !list.length ? (
          <div className="sr-empty pins-empty">
            <p>
              <b>Nada fixado aqui ainda.</b>
            </p>
            <p>{serverId ? 'Regras, horários e links importantes ficam à mão: clique com o botão direito numa mensagem e escolha Fixar mensagem.' : 'Endereço, combinado, aquele link: clique com o botão direito numa mensagem e escolha Fixar mensagem.'}</p>
          </div>
        ) : (
          <ol className="sr-list">
            {list.map((m) => (
              <PinItem key={m.id} m={m} serverId={serverId} narrow={narrow} mayUnpin={mayUnpin} />
            ))}
          </ol>
        )}
      </div>
    </aside>
  );
}

function PinItem({ m, serverId, narrow, mayUnpin }: { m: Message; serverId?: ID; narrow: boolean; mayUnpin: boolean }) {
  const author = useStore((s) => s.users[m.authorId]);
  const name = useStore((s) => nameOf(s, m.authorId, serverId));
  const roles = useStore((s) => (serverId ? s.servers[serverId]?.roles : undefined));
  const text = m.gif ? 'GIF' : decodeRoleMentions(m.content, roles ?? []);
  const go = () => {
    void goToMessage(m.channelId, m.id);
    if (narrow) closePins();
  };
  return (
    <li className="pin-li">
      <button type="button" className="sr-item" onClick={go}>
        <span className="sr-meta">
          <span className="sr-who">
            <Avatar user={author} size={22} />
            <b style={{ color: author?.accent }}>{name}</b>
          </span>
          <time className="mono" title={fmtFull(m.createdAt)}>
            {fmtStamp(m.createdAt)}
          </time>
        </span>
        {text && <span className="sr-text">{text}</span>}
        {m.attachments.length > 0 && <span className="sr-extra mono">{attachmentsLabel(m)}</span>}
      </button>
      {mayUnpin && (
        <button type="button" className="icon-btn pin-off" aria-label="Desafixar" data-tip="Desafixar" data-tip-side="left" onClick={() => void setPinned(m, false)}>
          <PushPinSimpleSlash size={15} weight="bold" />
        </button>
      )}
    </li>
  );
}
