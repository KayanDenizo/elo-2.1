// Enquetes: o cartão na conversa (votar é um toque; depois de votar, as barras
// mostram o resultado como o medidor de sinal de um rádio), a janela de criar
// e o botão "+" do campo, com Imagem e Enquete.
import { ChartBar, ImageSquare, Plus, Trash, X } from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { LIMITS, pollClosed, type ID, type Message, type Poll } from '../../../shared/protocol.ts';
import { api } from '../../lib/api.ts';
import { canI } from '../../lib/perms.ts';
import { get, nameOf, openModal, setState, toast, useStore, type ChatMessage } from '../../lib/store.ts';
import { Button, Modal, Switch, useDismiss } from '../ui/index.tsx';

// ------------------------------------------------------------- na conversa --
function patchPoll(channelId: ID, messageId: ID, poll: Poll) {
  setState((s) => {
    const h = s.history[channelId];
    if (!h) return {};
    return { history: { ...s.history, [channelId]: { ...h, items: h.items.map((m) => (m.id === messageId ? { ...m, poll } : m)) } } };
  });
}

async function vote(m: ChatMessage, options: number[]) {
  const me = get().me?.id;
  if (!me || !m.poll) return;
  const before = m.poll;
  patchPoll(m.channelId, m.id, { ...before, options: before.options.map((o, i) => ({ ...o, votes: [...o.votes.filter((u) => u !== me), ...(options.includes(i) ? [me] : [])] })) });
  try {
    await api('PUT', `/messages/${m.id}/vote`, { options });
  } catch (err: any) {
    patchPoll(m.channelId, m.id, before);
    toast(err.message || 'O voto não foi. Tente de novo.', 'error');
  }
}

/** "fecha em 3 h", "fecha em 12 min" */
function left(ms: number) {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} dias`;
}

/** Atualiza de tempos em tempos enquanto a enquete corre (para o "fecha em" e para fechar na hora). */
function useNow(running: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [running]);
  return now;
}

export function PollCard({ m, serverId }: { m: ChatMessage; serverId?: ID }) {
  const poll = m.poll!;
  const me = useStore((s) => s.me?.id ?? '');
  const now = useNow(!poll.closedAt && Boolean(poll.closesAt));
  const closed = pollClosed(poll, now);
  const mine = poll.options.flatMap((o, i) => (o.votes.includes(me) ? [i] : []));
  const voted = mine.length > 0;
  const voters = new Set(poll.options.flatMap((o) => o.votes)).size;
  const total = poll.options.reduce((n, o) => n + o.votes.length, 0);
  const top = Math.max(0, ...poll.options.map((o) => o.votes.length));
  const show = voted || closed;
  const canClose = useStore((s) => !closed && !m.pending && (m.authorId === s.me?.id || Boolean(serverId && canI(s, serverId, 'manageMessages'))));
  // nomes só para a dica: lidos na hora (o cartão já redesenha quando os votos mudam)
  const names = (ids: ID[]) => {
    const s = get();
    return ids.map((id) => (id === s.me?.id ? 'você' : nameOf(s, id, serverId)));
  };

  const pick = (i: number) => {
    if (closed || m.pending) return;
    if (poll.multi) void vote(m, mine.includes(i) ? mine.filter((x) => x !== i) : [...mine, i]);
    else void vote(m, mine.includes(i) ? [] : [i]);
  };
  const close = () =>
    api('POST', `/messages/${m.id}/poll/close`).catch((err) => toast(err.message || 'Não deu para encerrar agora.', 'error'));

  return (
    <div className={`poll${closed ? ' is-closed' : ''}${show ? ' is-results' : ''}`} role="group" aria-label={`Enquete: ${poll.question}`}>
      <div className="poll-head">
        <ChartBar size={15} weight="bold" className="poll-icon" />
        <span className="label">{closed ? 'Enquete encerrada' : poll.multi ? 'Enquete · pode marcar várias' : 'Enquete'}</span>
      </div>
      <p className="poll-q">{poll.question}</p>
      <ol className="poll-options">
        {poll.options.map((o, i) => {
          const n = o.votes.length;
          const pct = total ? Math.round((n / total) * 100) : 0;
          const chosen = mine.includes(i);
          const winner = closed && n > 0 && n === top;
          const who = names(o.votes);
          const tip = n ? `${who.slice(0, 6).join(', ')}${who.length > 6 ? ` e mais ${who.length - 6}` : ''}` : 'Ninguém ainda';
          return (
            <li key={i}>
              <button
                type="button"
                className={`poll-opt${chosen ? ' is-mine' : ''}${winner ? ' is-winner' : ''}`}
                style={{ '--fill': show ? `${pct}%` : '0%' } as CSSProperties}
                onClick={() => pick(i)}
                disabled={closed || m.pending}
                role={poll.multi ? 'checkbox' : 'radio'}
                aria-checked={chosen}
                data-tip={show ? tip : undefined}
              >
                <span className={`poll-mark${poll.multi ? ' is-box' : ''}`} aria-hidden="true" />
                <span className="poll-text">{o.text}</span>
                {show && (
                  <span className="poll-count mono">
                    {n} <small>{pct}%</small>
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
      <footer className="poll-foot">
        <span className="mono">
          {voters === 1 ? '1 pessoa votou' : `${voters} pessoas votaram`}
          {!closed && poll.closesAt ? ` · fecha em ${left(poll.closesAt - now)}` : ''}
          {!closed && !poll.closesAt ? ' · sem prazo' : ''}
        </span>
        {!show && !closed && <span className="poll-hint">Vote para ver o resultado</span>}
        <span className="poll-actions">
          {voted && !closed && (
            <button type="button" className="poll-link" onClick={() => void vote(m, [])}>
              Tirar voto
            </button>
          )}
          {canClose && (
            <button type="button" className="poll-link" onClick={() => void close()}>
              Encerrar
            </button>
          )}
        </span>
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------- criar ----
const DURATIONS: { hours: number | null; label: string }[] = [
  { hours: 1, label: '1 hora' },
  { hours: 4, label: '4 horas' },
  { hours: 8, label: '8 horas' },
  { hours: 24, label: '1 dia' },
  { hours: 72, label: '3 dias' },
  { hours: 168, label: '1 semana' },
  { hours: null, label: 'Sem prazo' },
];

/** "/enquete Que jogo hoje? lol, valorant" → pergunta e opções já preenchidas. */
export function readPollArgs(args: string) {
  const at = args.indexOf('?');
  if (at < 0) return { question: args.trim(), options: [] };
  return {
    question: args.slice(0, at + 1).trim(),
    options: args
      .slice(at + 1)
      .split(/[,;\n]/)
      .map((o) => o.trim())
      .filter(Boolean)
      .slice(0, LIMITS.pollOptions),
  };
}

export const openPollModal = (channelId: ID, question = '', options: string[] = []) => openModal({ kind: 'poll', channelId, question, options });

export function PollModal({ onClose, channelId, question: q0 = '', options: o0 = [] }: { onClose: () => void; channelId: ID; question?: string; options?: string[] }) {
  const [question, setQuestion] = useState(q0);
  const [options, setOptions] = useState<string[]>(() => [...o0, '', ''].slice(0, Math.max(2, o0.length + (o0.length < LIMITS.pollOptions ? 1 : 0))));
  const [hours, setHours] = useState<number | null>(24);
  const [multi, setMulti] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = useRef<HTMLOListElement>(null);
  const formId = useId();
  const isDm = useStore((s) => Boolean(s.dms[channelId]));
  const where = useStore((s) => (s.channels[channelId] ? `#${s.channels[channelId].name}` : `a conversa com ${nameOf(s, s.dms[channelId]?.userId ?? null)}`));

  const filled = options.map((o) => o.trim()).filter(Boolean);
  const dupe = new Set(filled.map((o) => o.toLowerCase())).size !== filled.length;
  const ready = Boolean(question.trim()) && filled.length >= 2 && !dupe;

  const setAt = (i: number, v: string) => setOptions((l) => l.map((o, j) => (j === i ? v : o)));
  const add = () => {
    if (options.length >= LIMITS.pollOptions) return;
    setOptions((l) => [...l, '']);
    requestAnimationFrame(() => list.current?.querySelector<HTMLInputElement>('li:last-child input')?.focus());
  };
  const remove = (i: number) => setOptions((l) => (l.length <= 2 ? l.map((o, j) => (j === i ? '' : o)) : l.filter((_, j) => j !== i)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    try {
      await api<Message>('POST', isDm ? `/dms/${channelId}/polls` : `/channels/${channelId}/polls`, { question: question.trim(), options: filled, multi, hours });
      onClose();
    } catch (err: any) {
      setError(err.message || 'Não deu para criar a enquete.');
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Nova enquete"
      onClose={onClose}
      width={460}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form={formId} disabled={!ready} loading={busy}>
            Criar enquete
          </Button>
        </>
      }
    >
      <form className="poll-form" id={formId} onSubmit={submit}>
        <p className="poll-form-where">Vai para {where}.</p>
        <label className="field">
          <span className="label field-label">Pergunta</span>
          <input className="input" value={question} maxLength={LIMITS.pollQuestionMax} onChange={(e) => setQuestion(e.target.value)} placeholder="Que jogo hoje?" autoFocus />
        </label>
        <div className="field">
          <span className="label field-label">Opções</span>
          <ol className="poll-form-options" ref={list}>
            {options.map((o, i) => (
              <li key={i}>
                <span className="mono poll-form-n">{String(i + 1).padStart(2, '0')}</span>
                <input
                  className="input"
                  value={o}
                  maxLength={LIMITS.pollOptionMax}
                  onChange={(e) => setAt(i, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && i === options.length - 1 && o.trim() && options.length < LIMITS.pollOptions) {
                      e.preventDefault();
                      add();
                    }
                  }}
                  placeholder={i === 0 ? 'Valorant' : i === 1 ? 'Minecraft' : 'Outra opção'}
                  aria-label={`Opção ${i + 1}`}
                />
                <button type="button" className="icon-btn" onClick={() => remove(i)} aria-label={`Tirar a opção ${i + 1}`} data-tip="Tirar">
                  {options.length > 2 ? <Trash size={15} weight="bold" /> : <X size={15} weight="bold" />}
                </button>
              </li>
            ))}
          </ol>
          {options.length < LIMITS.pollOptions && (
            <button type="button" className="poll-form-add" onClick={add}>
              <Plus size={14} weight="bold" /> Adicionar opção
            </button>
          )}
          {dupe && <p className="field-error">Tem opção repetida.</p>}
        </div>
        <div className="poll-form-row">
          <label className="field">
            <span className="label field-label">Fica aberta</span>
            <select className="select" value={hours ?? ''} onChange={(e) => setHours(e.target.value ? Number(e.target.value) : null)}>
              {DURATIONS.map((d) => (
                <option key={d.label} value={d.hours ?? ''}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <Switch checked={multi} onChange={setMulti} label="Pode marcar mais de uma" description="Cada pessoa escolhe quantas quiser." />
        {error && <p className="field-error">{error}</p>}
      </form>
    </Modal>
  );
}

// ------------------------------------------------------- o "+" do campo ----
export function ComposerPlus({ channelId, canAttach, onImage }: { channelId: ID; canAttach: boolean; onImage: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, open, () => setOpen(false));
  return (
    <div className="composer-plus" ref={box}>
      <button
        type="button"
        className={`icon-btn composer-attach${open ? ' is-active' : ''}`}
        aria-label="Anexar"
        aria-expanded={open}
        aria-haspopup="menu"
        data-tip={open ? undefined : 'Imagem ou enquete'}
        onClick={() => setOpen((o) => !o)}
      >
        <Plus size={19} weight="bold" className="composer-plus-icon" />
      </button>
      {open && (
        <div className="plus-menu" role="menu">
          {canAttach && (
            <button type="button" role="menuitem" className="plus-item" onClick={() => (setOpen(false), onImage())}>
              <ImageSquare size={18} weight="bold" />
              <span>
                <b>Imagem</b>
                <small>ou cole com Ctrl+V</small>
              </span>
            </button>
          )}
          <button type="button" role="menuitem" className="plus-item" onClick={() => (setOpen(false), openPollModal(channelId))}>
            <ChartBar size={18} weight="bold" />
            <span>
              <b>Enquete</b>
              <small>ou digite /enquete</small>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

