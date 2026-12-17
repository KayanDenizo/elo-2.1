// "/" no campo de mensagem: a lista de comandos e o resultado deles na conversa.
import { Broom, ChartBar, CoinVertical, DiceFive, PersonSimpleRun, Shuffle, type Icon } from '@phosphor-icons/react';
import { useEffect, useRef, type CSSProperties } from 'react';
import { COMMANDS, commandProblem, readClear, readCommand, type ChatRoll, type CommandInfo, type CommandName } from '../../../shared/commands.ts';
import type { ID } from '../../../shared/protocol.ts';
import { clearChannel, runChatCommand } from '../../lib/actions.ts';
import { plural } from '../../lib/format.ts';
import { canI } from '../../lib/perms.ts';
import { get, nameOf, openModal, toast } from '../../lib/store.ts';
import { openPollModal, readPollArgs } from './Poll.tsx';
import { RpgRollCard } from '../rpg/RpgRollCard.tsx';

const ICON: Record<CommandName, Icon> = { dado: DiceFive, moeda: CoinVertical, sortear: Shuffle, eu: PersonSimpleRun, enquete: ChartBar, limpar: Broom };

/** Os comandos que combinam com o que foi digitado até agora ("/da"). Vazio = não é comando. */
export function commandOptions(text: string, serverId: ID | undefined): CommandInfo[] {
  const m = /^\/([\p{L}]*)$/u.exec(text);
  if (!m) return [];
  const q = m[1]!.toLowerCase();
  return COMMANDS.filter((c) => c.name.startsWith(q) && (!c.mod || (serverId && canI(get(), serverId, 'manageMessages'))));
}

export function CommandPicker({
  items,
  active,
  onPick,
  onHover,
}: {
  items: CommandInfo[];
  active: number;
  onPick: (c: CommandInfo) => void;
  onHover: (i: number) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  return (
    <div className="mention-pop cmd-pop" role="listbox" aria-label="Comandos" onMouseDown={(e) => e.preventDefault()}>
      <div className="mention-list" ref={list}>
        {items.map((c, i) => {
          const I = ICON[c.name];
          return (
            <button
              key={c.name}
              type="button"
              role="option"
              aria-selected={i === active}
              className={`mention-opt cmd-opt${i === active ? ' is-active' : ''}`}
              onMouseEnter={() => onHover(i)}
              onClick={() => onPick(c)}
            >
              <span className="mention-ico">
                <I size={18} weight="bold" />
              </span>
              <span className="mention-main">
                <b>
                  /{c.name} {c.usage && <i>{c.usage}</i>}
                </b>
                <small>{c.about}</small>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Enquanto escreve o comando: como se usa, ou o que está faltando. */
export function CommandHint({ text }: { text: string }) {
  const cmd = readCommand(text);
  if (!cmd || !/^\/[\p{L}]+\s/u.test(text)) return null;
  const info = COMMANDS.find((c) => c.name === cmd.name)!;
  const problem = cmd.args ? commandProblem(cmd.name, cmd.args) : null;
  const I = ICON[cmd.name];
  return (
    <div className={`cmd-hint${problem ? ' is-off' : ''}`} aria-live="polite">
      <I size={15} weight="bold" />
      <span>{problem ?? info.about}</span>
    </div>
  );
}

/**
 * Roda o comando escrito no campo. Devolve false se o texto não é comando (vai
 * como mensagem comum), ou o motivo se não dá para rodar ainda.
 */
export function submitCommand(channelId: ID, text: string, onFail: () => void): boolean | string {
  const cmd = readCommand(text);
  if (!cmd) return false;
  // a enquete abre a janela, já preenchida com o que veio depois do comando
  if (cmd.name === 'enquete') {
    const { question, options } = readPollArgs(cmd.args);
    openPollModal(channelId, question, options);
    return true;
  }
  const problem = commandProblem(cmd.name, cmd.args);
  if (problem) return problem;
  const s = get();
  const ch = s.channels[channelId];

  if (cmd.name !== 'limpar') {
    runChatCommand(channelId, cmd.name, cmd.args).catch((err) => {
      onFail();
      toast(err.message, 'error');
    });
    return true;
  }

  if (!ch) return 'Só dá para limpar canal de servidor.';
  if (!canI(s, ch.serverId, 'manageMessages')) return 'Seu cargo não deixa apagar mensagens dos outros.';
  const { count, username } = readClear(cmd.args)!;
  const userId = username ? Object.keys(s.members[ch.serverId] ?? {}).find((id) => s.users[id]?.username.toLowerCase() === username) : undefined;
  if (username && !userId) return `Não achei @${username} neste servidor.`;
  const whose = userId ? ` de ${nameOf(s, userId, ch.serverId)}` : '';
  openModal({
    kind: 'confirm',
    title: count === 1 ? `Apagar a última mensagem${whose}?` : `Apagar as últimas ${count} mensagens${whose}?`,
    body: `Somem de ${ch.type === 'voice' ? ch.name : `#${ch.name}`} para todo mundo, com as imagens. Não tem volta.`,
    confirm: 'Apagar',
    danger: true,
    onConfirm: async () => {
      const n = await clearChannel(channelId, count, userId ?? null);
      toast(n ? `${plural(n, 'mensagem apagada', 'mensagens apagadas')}.` : 'Não tinha nada para apagar.', 'ok');
    },
  });
  return true;
}

// --------------------------------------------------------------- resultado --
/** Onde ficam os pontos de cada face, numa grade de 3 por 3. */
const PIPS: Record<number, number[]> = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };

function Die({ value, sides, i }: { value: number; sides: number; i: number }) {
  const edge = value === sides ? ' is-top' : value === 1 ? ' is-low' : '';
  const style = { '--i': i } as CSSProperties;
  if (sides !== 6) {
    return (
      <span className={`die is-poly${edge}`} style={style}>
        {value}
      </span>
    );
  }
  return (
    <span className={`die${edge}`} style={style} aria-label={String(value)}>
      {PIPS[value]!.map((p) => (
        <i key={p} style={{ gridArea: `${Math.ceil(p / 3)} / ${((p - 1) % 3) + 1}` }} />
      ))}
    </span>
  );
}

/** `fresh`: acabou de chegar, então os dados caem e a moeda gira. */
export function RollCard({ roll, text, name, color, fresh }: { roll: ChatRoll; text: React.ReactNode; name: string; color?: string; fresh: boolean }) {
  if (roll.kind === 'rpg') return <RpgRollCard roll={roll} fresh={fresh} />;
  if (roll.kind === 'eu') {
    return (
      <p className="roll-eu">
        <b style={{ color }}>{name}</b> {text}
      </p>
    );
  }
  if (roll.kind === 'moeda') {
    return (
      <div className={`roll${fresh ? ' is-fresh' : ''}`}>
        <span className={`coin is-${roll.face}`} aria-hidden="true">
          {roll.face === 'cara' ? <i className="coin-face" /> : <i className="coin-tail">1</i>}
        </span>
        <strong>{roll.face === 'cara' ? 'Cara' : 'Coroa'}</strong>
      </div>
    );
  }
  if (roll.kind === 'dado') {
    const alone = roll.rolls.length === 1 && !roll.mod;
    return (
      <div className={`roll${fresh ? ' is-fresh' : ''}`}>
        <span className="dice">
          {roll.rolls.map((v, i) => (
            <Die key={i} value={v} sides={roll.sides} i={i} />
          ))}
          {roll.mod !== 0 && (
            <span className="roll-mod">
              {roll.mod > 0 ? '+' : '−'} {Math.abs(roll.mod)}
            </span>
          )}
        </span>
        {!(alone && roll.sides !== 6) && <strong>{roll.total}</strong>}
        <small>{roll.ask}</small>
      </div>
    );
  }
  // sorteio: as opções são estações no dial, e a agulha para na escolhida
  const at = ((roll.pick + 0.5) / roll.options.length) * 100;
  return (
    <div className={`roll is-draw${fresh ? ' is-fresh' : ''}`}>
      <strong>{roll.options[roll.pick]}</strong>
      <span className="draw-dial" style={{ '--at': `${at}%`, '--n': roll.options.length } as CSSProperties} aria-hidden="true">
        <i />
      </span>
      <small>{roll.options.map((o, i) => (i === roll.pick ? <b key={i}>{o}</b> : <span key={i}>{o}</span>))}</small>
    </div>
  );
}
