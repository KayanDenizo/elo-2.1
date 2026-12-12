// Canal de lista de tarefas: marca, risca, edita e apaga, como uma lista do
// Notion. Todo mundo do servidor vê o check na hora (task.upsert pelo socket).
// Qualquer membro adiciona e marca; editar o texto e apagar: quem criou a
// tarefa, ou dono e admins (o servidor confere também). A ordem muda arrastando
// pela alça da esquerda, ou com Alt+Shift+seta em cima dela.
import { Check, DotsSixVertical, ListChecks, Trash } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react';
import { LIMITS, type ID, type Task } from '../../../shared/protocol.ts';
import { addTask, deleteTask, editTask, loadTasks, moveTask, toggleTask } from '../../lib/actions.ts';
import { nameOf, toast, useStore } from '../../lib/store.ts';
import { canI } from '../../lib/perms.ts';
import { HeadNews } from '../shell/WhatsNew.tsx';
import { useDevice } from '../../lib/device.ts';
import { fingerDrag } from '../../lib/fingerDrag.ts';
import { BackButton } from '../shell/BackButton.tsx';

const day = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' });
const fail = (err: unknown) => toast((err as Error).message || 'Não deu certo agora.', 'error');

export function TasksView({ channelId }: { channelId: ID }) {
  const channel = useStore((s) => s.channels[channelId]);
  const tasks = useStore((s) => s.tasks[channelId]);
  const me = useStore((s) => s.me?.id ?? '');
  const manage = useStore((s) => (channel ? canI(s, channel.serverId, 'manageTasks') : false));
  const [hideDone, setHideDone] = useState(false);
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const touch = useDevice((s) => s.touch);
  const [drag, setDrag] = useState<ID | null>(null);
  // arrastando com o dedo: onde a tarefa cairia agora
  const [finger, setFinger] = useState<{ id: ID; after: boolean } | null>(null);

  useEffect(() => {
    loadTasks(channelId).catch(fail);
  }, [channelId]);

  if (!channel) return null;
  const list = tasks ?? [];
  const done = list.filter((t) => t.done).length;
  const shown = hideDone ? list.filter((t) => !t.done) : list;
  const canEdit = (t: Task) => t.createdBy === me || manage;

  /** Vai para o lugar `to` entre as que aparecem na tela (as feitas podem estar escondidas). */
  const moveTo = (id: ID, to: number) => {
    const task = list.find((t) => t.id === id);
    const others = shown.filter((t) => t.id !== id);
    if (!task || to < 0 || to > others.length || shown[to]?.id === id) return;
    // no fim do que aparece: logo depois da última visível, não depois das escondidas
    const last = others[to - 1];
    const all = list.filter((t) => t.id !== id);
    const before = others[to] ?? (last ? all[all.indexOf(last) + 1] : undefined);
    moveTask(task, before?.id ?? null).catch(fail);
  };

  /** Solta a tarefa `id` antes ou depois de outra. */
  const dropAt = (id: ID, target: ID, after: boolean) => {
    const at = shown.filter((x) => x.id !== id).findIndex((x) => x.id === target);
    if (at >= 0) moveTo(id, at + (after ? 1 : 0));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || adding) return;
    setAdding(true);
    try {
      await addTask(channelId, text);
      setDraft('');
    } catch (err) {
      fail(err);
    } finally {
      setAdding(false);
      input.current?.focus();
    }
  };

  return (
    <div className="tasks">
      <header className="chat-head tasks-head">
        <BackButton />
        <ListChecks size={20} weight="bold" className="tasks-head-icon" />
        <h1 className="chat-title">{channel.name}</h1>
        {channel.topic && <span className="tasks-topic">{channel.topic}</span>}
        <span className="grow" />
        {list.length > 0 && (
          <span className="tasks-progress" aria-label={`${done} de ${list.length} tarefas feitas`}>
            <span className="tasks-progress-bar" aria-hidden="true">
              <i style={{ transform: `scaleX(${list.length ? done / list.length : 0})` }} />
            </span>
            <span className="mono">
              {done}/{list.length}
            </span>
          </span>
        )}
        <button type="button" className={`tasks-filter${hideDone ? ' is-on' : ''}`} aria-pressed={hideDone} onClick={() => setHideDone(!hideDone)}>
          {hideDone ? 'Mostrar feitas' : 'Esconder feitas'}
        </button>
        <HeadNews />
      </header>

      <div className="tasks-scroll">
        <div className="tasks-page">
          {tasks === undefined ? (
            <p className="tasks-empty">Carregando…</p>
          ) : list.length === 0 ? (
            <p className="tasks-empty">Nenhuma tarefa ainda. Escreva a primeira aí embaixo.</p>
          ) : shown.length === 0 ? (
            <p className="tasks-empty">Tudo feito por aqui.</p>
          ) : (
            <ul className="tasks-list" aria-label={`Tarefas de ${channel.name}`}>
              {shown.map((t, i) => (
                <TaskRow
                  key={t.id}
                  task={t}
                  editable={canEdit(t)}
                  drag={drag}
                  onDrag={setDrag}
                  onStep={(by) => moveTo(t.id, i + by)}
                  onDropHere={(after) => {
                    if (!drag) return;
                    setDrag(null);
                    dropAt(drag, t.id, after);
                  }}
                  mark={finger?.id === t.id && drag !== t.id ? (finger.after ? 'after' : 'before') : null}
                  onFinger={(e) => {
                    if (e.pointerType !== 'touch') return;
                    let last: { id: ID; after: boolean } | null = null;
                    setDrag(t.id);
                    fingerDrag(e, '.tasks-scroll', {
                      over: (id, after) => {
                        if (last?.id === id && last.after === after) return;
                        setFinger((last = { id, after }));
                      },
                      end: (drop) => {
                        setDrag(null);
                        setFinger(null);
                        if (drop && last && last.id !== t.id) dropAt(t.id, last.id, last.after);
                      },
                    });
                  }}
                />
              ))}
            </ul>
          )}

          <form className="tasks-add" onSubmit={submit}>
            <span className="task-box is-ghost" aria-hidden="true" />
            <input
              ref={input}
              className="tasks-add-input"
              value={draft}
              maxLength={LIMITS.taskMax}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={touch ? 'Nova tarefa' : 'Nova tarefa (Enter adiciona)'}
              enterKeyHint="done"
              aria-label="Nova tarefa"
              disabled={adding}
            />
          </form>
        </div>
      </div>
    </div>
  );
}

interface RowProps {
  task: Task;
  editable: boolean;
  /** a tarefa que está sendo arrastada agora */
  drag: ID | null;
  onDrag: (id: ID | null) => void;
  onStep: (by: -1 | 1) => void;
  onDropHere: (after: boolean) => void;
  /** linha onde cairia, arrastando com o dedo */
  mark: 'before' | 'after' | null;
  onFinger: (e: React.PointerEvent<HTMLElement>) => void;
}

function TaskRow({ task, editable, drag, onDrag, onStep, onDropHere, mark, onFinger }: RowProps) {
  const touch = useDevice((s) => s.touch);
  const row = useRef<HTMLLIElement>(null);
  const [edge, setEdge] = useState<'before' | 'after' | null>(null);
  const over = drag !== null && drag !== task.id;
  useEffect(() => {
    if (!over) setEdge(null);
  }, [over]);
  const doneBy = useStore((s) => (task.doneBy && s.users[task.doneBy] ? nameOf(s, task.doneBy, s.channels[task.channelId]?.serverId) : null));
  const author = useStore((s) => (task.createdBy && s.users[task.createdBy] ? nameOf(s, task.createdBy, s.channels[task.channelId]?.serverId) : null));
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(task.text);
  useEffect(() => {
    if (!editing) setText(task.text);
  }, [task.text, editing]);

  const save = async () => {
    setEditing(false);
    const next = text.trim();
    if (!next || next === task.text) return setText(task.text);
    try {
      await editTask(task, next);
    } catch (err) {
      setText(task.text);
      fail(err);
    }
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void save();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      setText(task.text);
      setEditing(false);
    }
  };

  const meta = task.done
    ? `feita${doneBy ? ` por ${doneBy}` : ''}${task.doneAt ? ` · ${day.format(task.doneAt)}` : ''}`
    : author
      ? `de ${author}`
      : '';

  return (
    <li
      ref={row}
      data-sort={task.id}
      className={`task${task.done ? ' is-done' : ''}${drag === task.id ? ' is-dragging' : ''}${mark ? ` is-drop-${mark}` : over && edge ? ` is-drop-${edge}` : ''}`}
      onDragOver={(e) => {
        if (!over) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const r = e.currentTarget.getBoundingClientRect();
        setEdge(e.clientY < r.top + r.height / 2 ? 'before' : 'after');
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEdge(null);
      }}
      onDrop={(e) => {
        if (!over) return;
        e.preventDefault();
        onDropHere(edge === 'after');
      }}
    >
      {editable && !editing && (
        <button
          type="button"
          className="task-grip"
          aria-label={`Mudar ${task.text} de lugar. Alt, Shift e seta para cima ou para baixo`}
          data-tip="Arraste para mudar de lugar"
          data-own-drag
          draggable={!touch}
          onPointerDown={onFinger}
          onDragStart={(e: DragEvent) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('application/x-sintonia-task', task.id);
            if (row.current) e.dataTransfer.setDragImage(row.current, 12, 16);
            onDrag(task.id);
          }}
          onDragEnd={() => onDrag(null)}
          onKeyDown={(e) => {
            if (!e.altKey || !e.shiftKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
            e.preventDefault();
            onStep(e.key === 'ArrowUp' ? -1 : 1);
          }}
        >
          <DotsSixVertical size={16} weight="bold" />
        </button>
      )}
      <button
        type="button"
        role="checkbox"
        aria-checked={task.done}
        aria-label={task.text}
        className={`task-box${task.done ? ' is-on' : ''}`}
        onClick={() => toggleTask(task).catch(fail)}
      >
        {task.done && <Check size={13} weight="bold" />}
      </button>
      {editing ? (
        <input
          className="task-edit"
          value={text}
          maxLength={LIMITS.taskMax}
          autoFocus
          onChange={(e) => setText(e.target.value)}
          onBlur={() => void save()}
          onKeyDown={onKey}
          aria-label="Editar tarefa"
        />
      ) : (
        <span
          className={`task-text${editable ? ' is-editable' : ''}`}
          onClick={() => editable && setEditing(true)}
          onKeyDown={(e) => {
            if (editable && (e.key === 'Enter' || e.key === 'F2')) {
              e.preventDefault();
              setEditing(true);
            }
          }}
          tabIndex={editable ? 0 : undefined}
          role={editable ? 'button' : undefined}
          aria-label={editable ? `${task.text}. Enter para editar` : undefined}
        >
          <span className="task-strike">{task.text}</span>
        </span>
      )}
      {meta && !editing && <small className="task-meta">{meta}</small>}
      {editable && !editing && (
        <button type="button" className="task-del" aria-label={`Apagar a tarefa ${task.text}`} data-tip="Apagar" onClick={() => deleteTask(task).catch(fail)}>
          <Trash size={15} weight="bold" />
        </button>
      )}
    </li>
  );
}
