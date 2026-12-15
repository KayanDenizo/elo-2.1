// A Academia de xadrez: o modo secreto de quem tem o cargo "xadrez". Aulas
// do iniciante ao avançado, aberturas para estudar e decorar (com revisão
// espaçada), exercícios e um tabuleiro livre com o Stockfish do lado.
import {
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowsDownUp,
  BookOpenText,
  CaretLeft,
  CaretRight,
  Cards,
  CheckCircle,
  GraduationCap,
  Lightbulb,
  MagnifyingGlass,
  PuzzlePiece,
  SkipBack,
  SkipForward,
  Star,
  Trash,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { LESSONS, LEVELS, OPENINGS, openingMoves, PUZZLES, startOf, type Lesson, type Opening, type Puzzle, type Task } from '../../../shared/academy.ts';
import { freeMoves } from '../../../shared/academy.ts';
import { fromUci, makeMove, outcome, parseFen, san, squareIndex, START_FEN, toFen, toUci, type Color, type Move, type Position } from '../../../shared/chess.ts';
import { addLine, dueLines, lessonDone, loadAcademy, puzzleSolved, removeLine, reviewed, useAcademy, type RepLine } from '../../lib/academy.ts';
import { analyse, bestMove, engineFailed, warmEngine, type EngineLine } from '../../lib/engine.ts';
import { plural } from '../../lib/format.ts';
import { play } from '../../lib/sounds.ts';
import { Button, IconButton, Segmented, Switch } from '../ui/index.tsx';
import { BoardView, type Arrow, type Mark } from '../voice/ChessBoard.tsx';
import { Piece } from '../voice/ChessPieces.tsx';
import { useTrainer, type Challenge, type Run } from './useTrainer.ts';

type Section = 'aulas' | 'aberturas' | 'repertorio' | 'exercicios' | 'analise';
const SECTIONS: { id: Section; label: string; icon: ReactNode }[] = [
  { id: 'aulas', label: 'Aulas', icon: <GraduationCap size={18} weight="bold" /> },
  { id: 'aberturas', label: 'Aberturas', icon: <BookOpenText size={18} weight="bold" /> },
  { id: 'repertorio', label: 'Meu repertório', icon: <Cards size={18} weight="bold" /> },
  { id: 'exercicios', label: 'Exercícios', icon: <PuzzlePiece size={18} weight="bold" /> },
  { id: 'analise', label: 'Tabuleiro livre', icon: <MagnifyingGlass size={18} weight="bold" /> },
];

export function Academy() {
  const analyseGame = useAcademy((s) => s.analyse);
  const [section, setSection] = useState<Section>(analyseGame ? 'analise' : 'aulas');
  // uma partida pedida de "Minhas partidas" vira o ponto de partida da análise
  const [seed, setSeed] = useState<{ n: number; game: Seed } | null>(analyseGame ? { n: 1, game: analyseGame } : null);
  const rep = useAcademy((s) => s.rep);
  const due = dueLines(rep).length;
  useEffect(() => {
    loadAcademy();
    warmEngine();
  }, []);
  useEffect(() => {
    if (!analyseGame) return;
    setSeed((s) => ({ n: (s?.n ?? 0) + 1, game: analyseGame }));
    setSection('analise');
    useAcademy.setState({ analyse: null });
  }, [analyseGame]);

  return (
    <div className="academy">
      <nav className="ac-nav" aria-label="Academia de xadrez">
        <p className="ac-brand">
          <Piece piece="N" />
          <span>
            <strong>Academia</strong>
            <small>só para o cargo xadrez</small>
          </span>
        </p>
        {SECTIONS.map((s) => (
          <button key={s.id} type="button" className={section === s.id ? 'is-on' : ''} aria-current={section === s.id || undefined} onClick={() => setSection(s.id)}>
            {s.icon}
            <span>{s.label}</span>
            {s.id === 'repertorio' && due > 0 && <b className="ac-badge">{due}</b>}
          </button>
        ))}
      </nav>
      <div className="ac-main">
        {section === 'aulas' && <Lessons />}
        {section === 'aberturas' && <Openings />}
        {section === 'repertorio' && <Repertoire />}
        {section === 'exercicios' && <Puzzles />}
        {section === 'analise' && <Analysis key={seed?.n ?? 0} seed={seed?.game ?? null} />}
      </div>
    </div>
  );
}

// ================================================================ aulas ===
function Lessons() {
  const done = useAcademy((s) => s.lessons);
  const [open, setOpen] = useState<Lesson | null>(null);
  if (open) {
    const i = LESSONS.indexOf(open);
    return <LessonView key={open.id} lesson={open} onBack={() => setOpen(null)} onNext={LESSONS[i + 1] ? () => setOpen(LESSONS[i + 1]!) : undefined} />;
  }
  return (
    <div className="ac-scroll">
      {LEVELS.map((lv) => {
        const list = LESSONS.filter((l) => l.level === lv.id);
        const finished = list.filter((l) => (done[l.id] ?? 0) >= l.steps.length).length;
        return (
          <section key={lv.id} className="ac-level">
            <header>
              <h3>{lv.label}</h3>
              <small>
                {lv.about} {finished}/{list.length}
              </small>
            </header>
            <ul className="ac-cards">
              {list.map((l) => {
                const got = Math.min(done[l.id] ?? 0, l.steps.length);
                const full = got >= l.steps.length;
                return (
                  <li key={l.id}>
                    <button type="button" className={full ? 'is-done' : ''} onClick={() => setOpen(l)}>
                      <strong>{l.title}</strong>
                      <small>{l.about}</small>
                      <span className="ac-progress" aria-label={`${got} de ${l.steps.length} passos`}>
                        {l.steps.map((_, i) => (
                          <i key={i} className={i < got ? 'is-on' : ''} />
                        ))}
                      </span>
                      {full && <CheckCircle className="ac-check" size={18} weight="fill" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function LessonView({ lesson, onBack, onNext }: { lesson: Lesson; onBack: () => void; onNext?: () => void }) {
  const [i, setI] = useState(0);
  const step = lesson.steps[i]!;
  const ch = useMemo<Challenge>(() => {
    const start = startOf(step)!;
    return { start, task: step.task, side: start.turn };
  }, [step]);
  const last = i === lesson.steps.length - 1;
  const trainer = useTrainer(ch, () => lessonDone(lesson.id, i + 1));
  const { run } = trainer;
  useEffect(() => {
    if (step.task.kind === 'read') lessonDone(lesson.id, i + 1);
  }, [step]);
  const marks: Partial<Record<number, Mark>> = {};
  for (const sq of step.marks ?? []) marks[squareIndex(sq)] = 'hint';
  if (step.task.kind === 'stars') for (const sq of step.task.stars) if (!run.stars.includes(squareIndex(sq))) marks[squareIndex(sq)] = 'star';
  const arrows: Arrow[] = [...(run.status === 'play' && run.idx === 0 ? (step.arrows ?? []).map((a) => ({ from: squareIndex(a.slice(0, 2)), to: squareIndex(a.slice(2, 4)), tone: 'brand' as const })) : []), ...run.hint];

  return (
    <Stage
      back={<Back onClick={onBack} label="Aulas" />}
      title={lesson.title}
      sub={`Passo ${i + 1} de ${lesson.steps.length}`}
      board={<TrainerBoard ch={ch} run={run} move={trainer.move} marks={marks} arrows={arrows} />}
    >
      <ol className="ac-steps" aria-label="Passos">
        {lesson.steps.map((_, k) => (
          <li key={k} className={k < i ? 'is-done' : k === i ? 'is-on' : ''} />
        ))}
      </ol>
      <p className="ac-text">{step.text}</p>
      <TaskInfo task={step.task} run={run} />
      {(step.task.kind !== 'read' || step.done) && <Feedback run={run} done={step.done} />}
      <div className="ac-actions">
        {run.status === 'done' ? (
          last ? (
            onNext ? (
              <Button variant="primary" onClick={onNext}>
                Próxima aula
              </Button>
            ) : (
              <Button variant="primary" onClick={onBack}>
                Terminar
              </Button>
            )
          ) : (
            <Button variant="primary" onClick={() => setI(i + 1)}>
              Próximo passo
            </Button>
          )
        ) : (
          <>
            {step.task.kind !== 'read' && step.task.kind !== 'stars' && step.task.kind !== 'clear' && step.task.kind !== 'any' && step.task.kind !== 'check' && (
              <Button size="sm" icon={<Lightbulb size={15} weight="bold" />} onClick={trainer.hint} disabled={run.status !== 'play'}>
                Dica
              </Button>
            )}
          </>
        )}
        {step.task.kind !== 'read' && (
          <Button size="sm" variant="ghost" icon={<ArrowCounterClockwise size={15} weight="bold" />} onClick={trainer.reset}>
            De novo
          </Button>
        )}
        {i > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setI(i - 1)}>
            Passo anterior
          </Button>
        )}
      </div>
    </Stage>
  );
}

/** Uma linha sobre o que fazer agora (estrelas que faltam, lances que sobram…). */
function TaskInfo({ task, run }: { task: Task; run: Run }) {
  if (run.status === 'done') return null;
  if (task.kind === 'stars') return <p className="ac-task">{plural(task.stars.length - run.stars.length, 'estrela falta', 'estrelas faltam')} · {plural(Math.max(0, task.max - run.idx), 'lance sobrando', 'lances sobrando')}</p>;
  if (task.kind === 'clear') return <p className="ac-task">{plural(Math.max(0, task.max - run.idx), 'lance sobrando', 'lances sobrando')}</p>;
  if (task.kind === 'play') return <p className="ac-task">Contra o Stockfish · {plural(Math.max(0, task.max - run.idx), 'lance sobrando', 'lances sobrando')}{run.status === 'think' ? ' · pensando…' : ''}</p>;
  if (task.kind === 'line' && task.moves.length > 1) return <p className="ac-task">Lance {Math.min(task.moves.length, Math.floor(run.idx / 2) + 1)} de {Math.ceil(task.moves.length / 2)}</p>;
  return null;
}

function Feedback({ run, done }: { run: Run; done?: string }) {
  if (run.status === 'done') {
    return (
      <p className="ac-feedback is-good" role="status">
        <CheckCircle size={18} weight="fill" />
        {done ?? 'Isso!'}
      </p>
    );
  }
  if (!run.note) return null;
  return (
    <p className={`ac-feedback ${run.status === 'fail' ? 'is-bad' : run.status === 'think' ? '' : 'is-try'}`} role="status">
      {run.note}
    </p>
  );
}

/** O tabuleiro de uma tarefa: quem pode mexer e como os lances andam. */
function TrainerBoard({ ch, run, move, marks, arrows, perspective }: { ch: Challenge; run: Run; move: (m: Move) => void; marks?: Partial<Record<number, Mark>>; arrows?: Arrow[]; perspective?: Color }) {
  const free = ch.task.kind === 'stars' || ch.task.kind === 'clear';
  return (
    <BoardView
      pos={run.pos}
      perspective={perspective ?? ch.side}
      movable={run.status === 'play' && run.pos.turn === ch.side ? ch.side : null}
      movesOf={free ? freeMoves : undefined}
      onMove={move}
      last={run.last}
      marks={marks}
      arrows={arrows ?? run.hint}
      wrong={run.wrong}
    />
  );
}

// ============================================================ aberturas ===
const sanList = (moves: Move[], from = START_FEN) => {
  let p = parseFen(from)!;
  return moves.map((m) => {
    const s = san(p, m);
    p = makeMove(p, m);
    return s;
  });
};

function Openings() {
  const [open, setOpen] = useState<Opening | null>(null);
  if (open) return <OpeningView key={open.id} opening={open} onBack={() => setOpen(null)} />;
  return (
    <div className="ac-scroll">
      {(['w', 'b'] as const).map((side) => (
        <section key={side} className="ac-level">
          <header>
            <h3>{side === 'w' ? 'Para jogar de brancas' : 'Para jogar de pretas'}</h3>
            <small>{side === 'w' ? 'Você começa: estas são as suas armas.' : 'Respostas para o que as brancas jogarem.'}</small>
          </header>
          <ul className="ac-cards">
            {OPENINGS.filter((o) => o.side === side).map((o) => (
              <li key={o.id}>
                <button type="button" onClick={() => setOpen(o)}>
                  <strong>{o.name}</strong>
                  <small>{o.about}</small>
                  <span className="ac-moves mono">{numbered(sanList(openingMoves(o)).slice(0, 6))}…</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

const numbered = (list: string[], first = 0) => list.map((s, i) => ((first + i) % 2 === 0 ? `${(first + i) / 2 + 1}. ${s}` : s)).join(' ');

function OpeningView({ opening, onBack }: { opening: Opening; onBack: () => void }) {
  const moves = useMemo(() => openingMoves(opening), [opening]);
  const sans = useMemo(() => sanList(moves), [moves]);
  const [ply, setPly] = useState(0);
  const [drill, setDrill] = useState(false);
  const positions = useMemo(() => {
    let p = parseFen(START_FEN)!;
    const out = [p];
    for (const m of moves) out.push((p = makeMove(p, m)));
    return out;
  }, [moves]);
  if (drill) return <Drill title={opening.name} side={opening.side} moves={moves.map(toUci)} onBack={() => setDrill(false)} />;
  const note = opening.notes[ply];
  const lastMove = ply > 0 ? moves[ply - 1]! : null;
  const go = (n: number) => {
    const to = Math.max(0, Math.min(moves.length, n));
    if (to === ply + 1) play(moves[ply]!.captured ? 'chessCapture' : 'chessMove');
    setPly(to);
  };
  return (
    <Stage
      back={<Back onClick={onBack} label="Aberturas" />}
      title={opening.name}
      sub={opening.side === 'w' ? 'Repertório de brancas' : 'Repertório de pretas'}
      onKey={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          go(ply + (e.key === 'ArrowRight' ? 1 : -1));
        }
      }}
      board={<BoardView pos={positions[ply]!} perspective={opening.side} movable={null} last={lastMove ? { from: lastMove.from, to: lastMove.to } : null} />}
    >
      <p className="ac-text">{opening.about}</p>
      <ol className="ac-line mono" aria-label="Lances">
        {sans.map((s, i) => (
          <li key={i}>
            <button type="button" className={ply === i + 1 ? 'is-on' : ''} onClick={() => go(i + 1)}>
              {i % 2 === 0 && <span className="n">{i / 2 + 1}.</span>}
              {s}
              {opening.notes[i + 1] && <i className="ac-dot" aria-label="tem comentário" />}
            </button>
          </li>
        ))}
      </ol>
      <p className="ac-note" aria-live="polite">
        {ply === 0 ? 'Use as setas (ou ‹ ›) para andar pelos lances. Os que têm pontinho têm comentário.' : note ?? ' '}
      </p>
      <Nav ply={ply} last={moves.length} go={go} />
      <div className="ac-actions">
        <Button variant="primary" onClick={() => setDrill(true)}>
          Treinar de memória
        </Button>
        <Button onClick={() => addLine({ name: opening.name, side: opening.side, moves: moves.map(toUci), from: opening.id })}>Pôr no repertório</Button>
      </div>
    </Stage>
  );
}

function Nav({ ply, last, go }: { ply: number; last: number; go: (n: number) => void }) {
  return (
    <div className="ac-nav-row">
      <IconButton label="Começo" disabled={ply === 0} onClick={() => go(0)}>
        <SkipBack size={17} weight="fill" />
      </IconButton>
      <IconButton label="Lance anterior" disabled={ply === 0} onClick={() => go(ply - 1)}>
        <CaretLeft size={18} weight="bold" />
      </IconButton>
      <span className="mono">
        {ply}/{last}
      </span>
      <IconButton label="Próximo lance" disabled={ply >= last} onClick={() => go(ply + 1)}>
        <CaretRight size={18} weight="bold" />
      </IconButton>
      <IconButton label="Fim" disabled={ply >= last} onClick={() => go(last)}>
        <SkipForward size={17} weight="fill" />
      </IconButton>
    </div>
  );
}

/** Treinar uma linha de memória: o outro lado joga sozinho, você joga os seus lances. */
function Drill({ title, side, moves, onBack, onFinish, next }: { title: string; side: Color; moves: string[]; onBack: () => void; onFinish?: (clean: boolean) => void; next?: () => void }) {
  const ch = useMemo<Challenge>(() => ({ start: parseFen(START_FEN)!, task: { kind: 'line', moves }, side }), [moves, side]);
  const [result, setResult] = useState<boolean | null>(null);
  const trainer = useTrainer(ch, (r) => {
    const clean = r.mistakes === 0;
    setResult(clean);
    onFinish?.(clean);
  });
  const { run } = trainer;
  const mine = Math.ceil(moves.filter((_, i) => (i % 2 === 0) === (side === 'w')).length);
  const doneMine = Math.ceil(moves.slice(0, run.idx).filter((_, i) => (i % 2 === 0) === (side === 'w')).length);
  return (
    <Stage back={<Back onClick={onBack} label="Voltar" />} title={title} sub={`Treino de memória · ${side === 'w' ? 'brancas' : 'pretas'}`} board={<TrainerBoard ch={ch} run={run} move={trainer.move} />}>
      <p className="ac-text">Jogue os lances da linha de cabeça. O outro lado responde sozinho. Errou duas vezes, a seta mostra o caminho.</p>
      <p className="ac-task">
        {doneMine}/{mine} lances seus{run.mistakes > 0 ? ` · ${plural(run.mistakes, 'erro', 'erros')}` : ''}
      </p>
      {run.status === 'done' ? (
        <p className={`ac-feedback ${result ? 'is-good' : 'is-try'}`} role="status">
          <CheckCircle size={18} weight="fill" />
          {result ? 'Linha inteira sem errar. Ela volta para revisão daqui a alguns dias.' : 'Linha completa, com ajuda. Ela volta para revisão daqui a pouco.'}
        </p>
      ) : (
        <Feedback run={run} />
      )}
      <div className="ac-actions">
        {run.status === 'done' && next && (
          <Button variant="primary" onClick={next}>
            Próxima linha
          </Button>
        )}
        {run.status !== 'done' && (
          <Button size="sm" icon={<Lightbulb size={15} weight="bold" />} onClick={trainer.hint}>
            Mostrar o lance
          </Button>
        )}
        <Button size="sm" variant="ghost" icon={<ArrowCounterClockwise size={15} weight="bold" />} onClick={() => (setResult(null), trainer.reset())}>
          De novo
        </Button>
      </div>
    </Stage>
  );
}

// =========================================================== repertório ===
function Repertoire() {
  const rep = useAcademy((s) => s.rep);
  const [queue, setQueue] = useState<RepLine[] | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  if (queue && queue.length) {
    const line = queue[0]!;
    return (
      <Drill
        key={`${line.id}-${queue.length}`}
        title={line.name}
        side={line.side}
        moves={line.moves}
        onBack={() => setQueue(null)}
        onFinish={(clean) => reviewed(line.id, clean)}
        next={queue.length > 1 ? () => setQueue(queue.slice(1)) : undefined}
      />
    );
  }
  const due = dueLines(rep);
  const when = (r: RepLine) => {
    const days = Math.ceil((r.due - Date.now()) / 86_400_000);
    return r.due <= Date.now() ? 'revisar agora' : days <= 1 ? 'revisar amanhã' : `revisar em ${days} dias`;
  };
  return (
    <div className="ac-scroll">
      <section className="ac-level">
        <header>
          <h3>Meu repertório</h3>
          <small>As linhas que você decora. Acertou de primeira, ela demora mais a voltar; errou, volta logo. Fica neste aparelho.</small>
        </header>
        {rep.length === 0 ? (
          <div className="ac-empty">
            <Cards size={34} weight="duotone" />
            <p>Nada ainda. Em Aberturas, abra uma e toque em "Pôr no repertório". No tabuleiro livre, dá para salvar uma linha sua.</p>
          </div>
        ) : (
          <>
            <div className="ac-actions">
              <Button variant="primary" disabled={!due.length} onClick={() => setQueue(due)}>
                {due.length ? `Revisar agora (${due.length})` : 'Tudo revisado por hoje'}
              </Button>
            </div>
            <ul className="ac-rep">
              {rep.map((r) => (
                <li key={r.id}>
                  <span className={`chess-dot is-${r.side}`} aria-hidden="true" />
                  <span className="grow">
                    <strong>{r.name}</strong>
                    <small>
                      {plural(Math.ceil(r.moves.length / 2), 'lance', 'lances')} · {when(r)}
                    </small>
                  </span>
                  <span className="ac-box" aria-label={`Nível ${r.box} de 5`}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <i key={n} className={n <= r.box ? 'is-on' : ''} />
                    ))}
                  </span>
                  <Button size="sm" onClick={() => setQueue([r])}>
                    Treinar
                  </Button>
                  <IconButton
                    label={sure === r.id ? 'Tirar mesmo' : 'Tirar do repertório'}
                    onClick={() => {
                      if (sure !== r.id) return setSure(r.id);
                      removeLine(r.id);
                      setSure(null);
                    }}
                  >
                    <Trash size={16} weight={sure === r.id ? 'fill' : 'bold'} />
                  </IconButton>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

// =========================================================== exercícios ===
function Puzzles() {
  const solved = useAcademy((s) => s.puzzles);
  const [open, setOpen] = useState<Puzzle | null>(null);
  if (open) {
    const nextOne = PUZZLES.find((p, i) => i > PUZZLES.indexOf(open) && !solved[p.id]) ?? PUZZLES.find((p) => !solved[p.id] && p !== open);
    return <PuzzleView key={open.id} puzzle={open} onBack={() => setOpen(null)} onNext={nextOne ? () => setOpen(nextOne) : undefined} />;
  }
  const count = PUZZLES.filter((p) => solved[p.id]).length;
  const themes = [...new Set(PUZZLES.map((p) => p.theme))];
  const first = PUZZLES.find((p) => !solved[p.id]);
  return (
    <div className="ac-scroll">
      <section className="ac-level">
        <header>
          <h3>Exercícios</h3>
          <small>
            {count} de {PUZZLES.length} resolvidos.
          </small>
        </header>
        {first && (
          <div className="ac-actions">
            <Button variant="primary" onClick={() => setOpen(first)}>
              {count ? 'Continuar' : 'Começar'}
            </Button>
          </div>
        )}
      </section>
      {themes.map((th) => (
        <section key={th} className="ac-level">
          <header>
            <h3>{th}</h3>
          </header>
          <ul className="ac-puzzles">
            {PUZZLES.filter((p) => p.theme === th).map((p) => {
              const pos = startOf(p)!;
              return (
                <li key={p.id}>
                  <button type="button" className={solved[p.id] ? 'is-done' : ''} onClick={() => setOpen(p)}>
                    <MiniBoard pos={pos} side={pos.turn} />
                    <strong>{p.title}</strong>
                    <small>
                      {pos.turn === 'w' ? 'brancas jogam' : 'pretas jogam'}
                      <span className="ac-stars" aria-label={`dificuldade ${p.stars} de 3`}>
                        {[1, 2, 3].map((n) => (
                          <Star key={n} size={11} weight={n <= p.stars ? 'fill' : 'regular'} />
                        ))}
                      </span>
                    </small>
                    {solved[p.id] && <CheckCircle className="ac-check" size={18} weight="fill" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function PuzzleView({ puzzle, onBack, onNext }: { puzzle: Puzzle; onBack: () => void; onNext?: () => void }) {
  const ch = useMemo<Challenge>(() => {
    const start = startOf(puzzle)!;
    return { start, task: { kind: 'line', moves: puzzle.moves }, side: start.turn };
  }, [puzzle]);
  const trainer = useTrainer(ch, (r) => r.mistakes === 0 && puzzleSolved(puzzle.id));
  const { run } = trainer;
  const goal = puzzle.theme.startsWith('Mate') ? puzzle.theme : `${puzzle.theme}: ganhe material`;
  return (
    <Stage back={<Back onClick={onBack} label="Exercícios" />} title={puzzle.title} sub={goal} board={<TrainerBoard ch={ch} run={run} move={trainer.move} />}>
      <p className="ac-turn">
        <span className={`chess-dot is-${ch.side}`} aria-hidden="true" />
        {ch.side === 'w' ? 'Brancas jogam.' : 'Pretas jogam.'} {goal}.
      </p>
      {run.status === 'done' ? (
        <p className="ac-feedback is-good" role="status">
          <CheckCircle size={18} weight="fill" />
          {run.mistakes === 0 ? 'Resolvido!' : 'Resolvido, com ajuda. Tente de novo mais tarde para valer.'}
        </p>
      ) : (
        <Feedback run={run} />
      )}
      <div className="ac-actions">
        {run.status === 'done' || run.status === 'fail' ? (
          onNext && (
            <Button variant="primary" onClick={onNext}>
              Próximo exercício
            </Button>
          )
        ) : (
          <>
            <Button size="sm" icon={<Lightbulb size={15} weight="bold" />} onClick={trainer.hint} disabled={run.status !== 'play'}>
              Dica
            </Button>
            <Button size="sm" variant="ghost" onClick={trainer.solve} disabled={run.status !== 'play'}>
              Ver a solução
            </Button>
          </>
        )}
        <Button size="sm" variant="ghost" icon={<ArrowCounterClockwise size={15} weight="bold" />} onClick={trainer.reset}>
          De novo
        </Button>
      </div>
    </Stage>
  );
}

/** Tabuleirinho só para olhar (na lista de exercícios). */
function MiniBoard({ pos, side }: { pos: Position; side: Color }) {
  const order = side === 'w' ? [...Array(64).keys()] : [...Array(64).keys()].reverse();
  return (
    <span className="ac-mini" aria-hidden="true">
      {order.map((sq) => (
        <i key={sq} className={((sq >> 3) + (sq & 7)) % 2 === 0 ? 'is-light' : 'is-dark'}>
          {pos.board[sq] && <Piece piece={pos.board[sq]!} />}
        </i>
      ))}
    </span>
  );
}

// ======================================================= tabuleiro livre ===
const STRENGTH = [
  { value: '3', label: 'Fraco' },
  { value: '9', label: 'Médio' },
  { value: '15', label: 'Forte' },
  { value: '20', label: 'Máximo' },
] as const;

type Seed = NonNullable<ReturnType<typeof useAcademy.getState>['analyse']>;

function Analysis({ seed: from }: { seed: Seed | null }) {
  const [title] = useState(from?.title ?? null);
  const [moves, setMoves] = useState<string[]>(from?.moves ?? []);
  const [ply, setPly] = useState(from?.moves.length ?? 0);
  const [perspective, setPerspective] = useState<Color>(from?.perspective ?? 'w');
  const [engineOn, setEngineOn] = useState(true);
  const [versus, setVersus] = useState<'off' | Color>('off');
  const [skill, setSkill] = useState<(typeof STRENGTH)[number]['value']>('9');
  const [lines, setLines] = useState<EngineLine[]>([]);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');

  const positions = useMemo(() => {
    let p = parseFen(START_FEN)!;
    const out: Position[] = [p];
    for (const u of moves) {
      const m = fromUci(p, u);
      if (!m) break;
      out.push((p = makeMove(p, m)));
    }
    return out;
  }, [moves]);
  const sans = useMemo(() => {
    const out: string[] = [];
    for (let i = 0; i < positions.length - 1; i++) {
      const m = fromUci(positions[i]!, moves[i]!);
      if (m) out.push(san(positions[i]!, m));
    }
    return out;
  }, [positions, moves]);
  const pos = positions[Math.min(ply, positions.length - 1)]!;
  const fen = toFen(pos);
  const end = outcome(pos);
  const lastUci = ply > 0 ? moves[ply - 1] : null;
  const last = lastUci ? { from: squareIndex(lastUci.slice(0, 2)), to: squareIndex(lastUci.slice(2, 4)) } : null;

  const push = (m: Move) => {
    const next = [...moves.slice(0, ply), toUci(m)];
    const after = makeMove(pos, m);
    play(outcome(after) === 'mate' ? 'chessMate' : m.captured ? 'chessCapture' : 'chessMove');
    setMoves(next);
    setPly(next.length);
  };

  // o Stockfish analisando a posição na tela
  useEffect(() => {
    setLines([]);
    if (!engineOn || end) return;
    return analyse({ fen, depth: 18, lines: 3 }, setLines, (_, l) => setLines(l));
  }, [fen, engineOn, end]);

  // jogando contra ele
  useEffect(() => {
    if (versus === 'off' || pos.turn !== versus || end || ply !== moves.length) return;
    let off = false;
    const t = setTimeout(() => {
      bestMove({ fen, movetime: 500, skill: Number(skill) }).then((uci) => {
        const m = uci && !off ? fromUci(pos, uci) : null;
        if (m) push(m);
      });
    }, 250);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [versus, fen, ply, moves.length, end, skill]);

  const arrows: Arrow[] = [];
  if (engineOn)
    lines.slice(0, 2).forEach((l, i) => {
      const m = l.pv[0] ? fromUci(pos, l.pv[0]) : null;
      if (m) arrows.push({ from: m.from, to: m.to, tone: i === 0 ? 'brand' : 'alt' });
    });
  const userColor = versus === 'off' ? 'both' : versus === 'w' ? 'b' : 'w';
  const go = (n: number) => setPly(Math.max(0, Math.min(moves.length, n)));
  const failed = engineOn && engineFailed();

  return (
    <Stage
      title={title ?? 'Tabuleiro livre'}
      sub={versus === 'off' ? 'Mexa as duas cores. O Stockfish comenta.' : `Você contra o Stockfish (${STRENGTH.find((s) => s.value === skill)!.label.toLowerCase()})`}
      onKey={(e) => {
        if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !(e.target as HTMLElement).matches('input')) {
          e.preventDefault();
          go(ply + (e.key === 'ArrowRight' ? 1 : -1));
        }
      }}
      board={
        <div className="ac-with-bar">
          {engineOn && <EvalBar line={lines[0]} perspective={perspective} over={end} turn={pos.turn} />}
          <BoardView pos={pos} perspective={perspective} movable={end ? null : userColor} onMove={push} last={last} arrows={arrows} />
        </div>
      }
    >
      <Switch label="Stockfish" description={failed ? 'Não deu para ligar o motor neste aparelho.' : 'Avaliação e as melhores linhas.'} checked={engineOn} onChange={setEngineOn} />
      {engineOn && <Lines lines={lines} pos={pos} end={end} />}
      <ol className="ac-line mono" aria-label="Lances">
        {sans.length === 0 && <li className="ac-muted">Faça um lance.</li>}
        {sans.map((s, i) => (
          <li key={i}>
            <button type="button" className={ply === i + 1 ? 'is-on' : ''} onClick={() => go(i + 1)}>
              {i % 2 === 0 && <span className="n">{i / 2 + 1}.</span>}
              {s}
            </button>
          </li>
        ))}
      </ol>
      <Nav ply={ply} last={moves.length} go={go} />
      <div className="ac-actions">
        <Button size="sm" icon={<ArrowsDownUp size={15} weight="bold" />} onClick={() => setPerspective(perspective === 'w' ? 'b' : 'w')}>
          Virar
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon={<ArrowCounterClockwise size={15} weight="bold" />}
          onClick={() => {
            setMoves([]);
            setPly(0);
          }}
        >
          Recomeçar
        </Button>
        <Button size="sm" variant="ghost" disabled={!moves.length} onClick={() => setSaving(!saving)}>
          Salvar no repertório
        </Button>
      </div>
      {saving && (
        <form
          className="ac-save"
          onSubmit={(e) => {
            e.preventDefault();
            addLine({ name: name.trim() || 'Minha linha', side: perspective, moves: moves.slice(0, Math.max(ply, 1)) });
            setSaving(false);
            setName('');
          }}
        >
          <input className="input" value={name} maxLength={60} placeholder="Nome da linha" aria-label="Nome da linha" onChange={(e) => setName(e.target.value)} autoFocus />
          <Button size="sm" variant="primary" type="submit">
            Salvar
          </Button>
          <small>Até o lance que está na tela, decorando de {perspective === 'w' ? 'brancas' : 'pretas'} (vire o tabuleiro para trocar).</small>
        </form>
      )}
      <div className="ac-versus">
        <Segmented
          label="Jogar contra o Stockfish"
          value={versus}
          onChange={(v) => {
            setVersus(v);
            if (v === 'off') return;
            setPerspective(v === 'w' ? 'b' : 'w');
            setEngineOn(false); // jogando contra ele, a dica dele é cola (dá para ligar de novo)
          }}
          options={[
            { value: 'off', label: 'Livre' },
            { value: 'b', label: 'Ele de pretas' },
            { value: 'w', label: 'Ele de brancas' },
          ]}
        />
        {versus !== 'off' && <Segmented label="Força" value={skill} onChange={setSkill} options={STRENGTH.map((s) => ({ ...s }))} />}
      </div>
    </Stage>
  );
}

/** "12. Cf3 Cc6 13. Bb5" (ou "12… Cc6 13. Bb5" se as pretas começam). */
const lineText = (words: string[], pos: Position) =>
  words
    .map((w, i) => {
      const black = (pos.turn === 'b') !== (i % 2 === 1);
      const n = pos.full + Math.floor((i + (pos.turn === 'b' ? 1 : 0)) / 2);
      return !black ? `${n}. ${w}` : i === 0 ? `${n}… ${w}` : w;
    })
    .join(' ');

const fmtScore = (l: EngineLine | undefined) => {
  if (!l) return '…';
  if (l.mate !== null) return `${l.mate > 0 ? '' : '−'}M${Math.abs(l.mate)}`;
  const v = (l.cp ?? 0) / 100;
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1).replace('.', ',')}`;
};

/** A barra de avaliação: quanto do tabuleiro é das brancas. */
function EvalBar({ line, perspective, over, turn }: { line?: EngineLine; perspective: Color; over: string | null; turn: Color }) {
  let white = 50;
  if (over === 'mate') white = turn === 'w' ? 0 : 100;
  else if (over) white = 50;
  else if (line?.mate != null) white = line.mate > 0 ? 100 : 0;
  else if (line?.cp != null) white = 50 + 50 * (2 / (1 + Math.exp(-0.0042 * line.cp)) - 1);
  return (
    <div className={`ac-eval${perspective === 'b' ? ' is-flipped' : ''}`} role="meter" aria-label="Avaliação" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(white)} aria-valuetext={over ? 'fim de jogo' : fmtScore(line)}>
      <i style={{ height: `${white}%` }} />
      <span className="mono">{over ? '' : fmtScore(line)}</span>
    </div>
  );
}

function Lines({ lines, pos, end }: { lines: EngineLine[]; pos: Position; end: string | null }) {
  if (end) return <p className="ac-muted">{end === 'mate' ? 'Xeque-mate.' : 'Empate.'}</p>;
  if (!lines.length) return <p className="ac-muted">Pensando…</p>;
  return (
    <ul className="ac-engine">
      {lines.map((l) => {
        let p = pos;
        const words: string[] = [];
        for (const u of l.pv.slice(0, 7)) {
          const m = fromUci(p, u);
          if (!m) break;
          words.push(san(p, m));
          p = makeMove(p, m);
        }
        return (
          <li key={l.rank}>
            <b className="mono">{fmtScore(l)}</b>
            <span className="mono">{lineText(words, pos)}</span>
          </li>
        );
      })}
      <li className="ac-muted">profundidade {lines[0]?.depth ?? 0}</li>
    </ul>
  );
}

// =================================================================== moldura ===
function Stage({ back, title, sub, board, children, onKey }: { back?: ReactNode; title: string; sub?: string; board: ReactNode; children: ReactNode; onKey?: (e: KeyboardEvent) => void }) {
  return (
    <div className="ac-stage" onKeyDownCapture={onKey}>
      <div className="ac-board">{board}</div>
      <aside className="ac-side">
        {back}
        <header>
          <h3>{title}</h3>
          {sub && <small>{sub}</small>}
        </header>
        {children}
      </aside>
    </div>
  );
}

function Back({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" className="games-back" onClick={onClick}>
      <ArrowLeft size={15} weight="bold" />
      {label}
    </button>
  );
}
