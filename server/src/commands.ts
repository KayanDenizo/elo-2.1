// Comandos do chat que sorteiam alguma coisa. A sorte sai daqui, do gerador
// seguro do Node, e não do app de quem pediu.
import { randomInt } from 'node:crypto';
import { commandProblem, readDice, readOptions, rollText, type ChatRoll, type CommandName } from '../../shared/commands.ts';
import { fail } from './http.ts';

/** `people`: quem entra no sorteio quando a pessoa não dá opções. */
export function runCommand(name: Exclude<CommandName, 'limpar' | 'enquete'>, args: string, people: () => string[]): { content: string; roll: ChatRoll } {
  const problem = commandProblem(name, args);
  if (problem) fail(400, 'invalid', problem, 'args');
  if (name === 'eu') return { content: args, roll: { kind: 'eu' } };

  let roll: Exclude<ChatRoll, { kind: 'eu' }>;
  if (name === 'moeda') {
    roll = { kind: 'moeda', face: randomInt(2) ? 'cara' : 'coroa' };
  } else if (name === 'dado') {
    const d = readDice(args)!;
    const rolls = Array.from({ length: d.count }, () => randomInt(1, d.sides + 1));
    roll = { kind: 'dado', ask: d.ask, sides: d.sides, rolls, mod: d.mod, total: rolls.reduce((a, b) => a + b, d.mod) };
  } else {
    const given = readOptions(args);
    const all = given.length ? given : people().filter(Boolean);
    // servidor grande: sorteia entre todo mundo, mas só mostra uma parte
    const winner = all[randomInt(all.length)]!;
    const options = all.length > 20 ? [winner, ...all.filter((o) => o !== winner).slice(0, 19)].sort() : all;
    roll = { kind: 'sorteio', options, pick: options.indexOf(winner) };
  }
  return { content: rollText(roll), roll };
}
