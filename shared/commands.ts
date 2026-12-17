// Comandos do chat ("/dado 2d6"). Quem sorteia é sempre o servidor: assim
// ninguém escolhe o próprio resultado. Aqui fica o que os dois lados precisam
// ler igual: a lista, as regras de cada um e o texto do resultado.

import { rpgRollText, type RpgRoll } from './rpg.ts';

export type CommandName = 'dado' | 'moeda' | 'sortear' | 'eu' | 'enquete' | 'limpar';

/** O resultado, guardado junto da mensagem (o texto dela diz a mesma coisa). */
export type ChatRoll =
  | { kind: 'dado'; ask: string; sides: number; rolls: number[]; mod: number; total: number }
  | { kind: 'moeda'; face: 'cara' | 'coroa' }
  | { kind: 'sorteio'; options: string[]; pick: number }
  | { kind: 'eu' }
  /** dado do modo RPG: escrito direto no chat ("1d20+FOR") ou de uma ação da ficha */
  | RpgRoll;

export interface CommandInfo {
  name: CommandName;
  usage: string;
  about: string;
  /** só em servidor, para quem pode apagar mensagens dos outros */
  mod?: boolean;
}

export const COMMANDS: CommandInfo[] = [
  { name: 'dado', usage: '2d6+1', about: 'Rola os dados. Sem nada, um dado de 6 lados.' },
  { name: 'moeda', usage: '', about: 'Cara ou coroa.' },
  { name: 'sortear', usage: 'pizza, sushi, lanche', about: 'Escolhe uma das opções. Sem nada, sorteia alguém online.' },
  { name: 'eu', usage: 'foi buscar café', about: 'Conta o que você está fazendo, em terceira pessoa.' },
  { name: 'enquete', usage: 'Que jogo hoje? lol, valorant', about: 'Abre a enquete já com a pergunta e as opções (separadas por vírgula).' },
  { name: 'limpar', usage: '20 @pessoa', about: 'Apaga as últimas mensagens do canal (até 100). A pessoa é opcional.', mod: true },
];

export const DICE = { count: 20, sides: 1000, mod: 999 };
export const DRAW = { options: 20, chars: 60 };
export const CLEAR_MAX = 100;

/** "/dado 2d6" → { name: 'dado', args: '2d6' }. Texto comum, ou comando que não existe = null. */
export function readCommand(text: string): { name: CommandName; args: string } | null {
  const m = /^\/([\p{L}]{1,16})(?:\s+([\s\S]*))?$/u.exec(text.trim());
  if (!m) return null;
  const name = m[1]!.toLowerCase();
  const info = COMMANDS.find((c) => c.name === name);
  return info ? { name: info.name, args: (m[2] ?? '').trim() } : null;
}

export interface Dice {
  ask: string;
  count: number;
  sides: number;
  mod: number;
}

/** "2d6+1", "d20", "3" (três dados de 6). null = não deu para entender ou passou do limite. */
export function readDice(args: string): Dice | null {
  const t = args.toLowerCase().replace(/\s+/g, '') || '1d6';
  const m = /^(?:(\d{1,3})?d(\d{1,4})|(\d{1,3}))([+-]\d{1,3})?$/.exec(t);
  if (!m) return null;
  const count = Number(m[1] ?? m[3] ?? 1);
  const sides = Number(m[2] ?? 6);
  const mod = Number(m[4] ?? 0);
  if (count < 1 || count > DICE.count || sides < 2 || sides > DICE.sides || Math.abs(mod) > DICE.mod) return null;
  return { ask: `${count}d${sides}${mod ? (mod > 0 ? `+${mod}` : mod) : ''}`, count, sides, mod };
}

/** "pizza, sushi ou lanche": vírgula, ponto e vírgula ou quebra de linha separam. */
export function readOptions(args: string): string[] {
  return args
    .split(/[,;\n]/)
    .map((o) => o.trim().slice(0, DRAW.chars))
    .filter(Boolean)
    .slice(0, DRAW.options);
}

/** "20 @fulano" → quantas apagar e de quem. */
export function readClear(args: string): { count: number; username: string | null } | null {
  const m = /^(\d{1,3})(?:\s+@?([\w.]{1,40}))?$/.exec(args.trim());
  const count = Number(m?.[1] ?? 0);
  return m && count >= 1 && count <= CLEAR_MAX ? { count, username: m[2]?.toLowerCase() ?? null } : null;
}

/** O que está errado no que a pessoa escreveu (null = pode mandar). */
export function commandProblem(name: CommandName, args: string): string | null {
  if (name === 'dado') return readDice(args) ? null : `Escreva como 2d6+1: até ${DICE.count} dados de 2 a ${DICE.sides} lados.`;
  if (name === 'sortear') return readOptions(args).length === 1 ? 'Dê pelo menos duas opções, separadas por vírgula.' : null;
  if (name === 'eu') return args ? null : 'Escreva o que você está fazendo.';
  if (name === 'limpar') return readClear(args) ? null : `Diga quantas apagar, de 1 a ${CLEAR_MAX}. Exemplo: /limpar 20`;
  return null;
}

/** O resultado em texto: é o que aparece na notificação, na resposta e em versão antiga. */
export function rollText(r: Exclude<ChatRoll, { kind: 'eu' }>): string {
  if (r.kind === 'rpg') return rpgRollText(r);
  if (r.kind === 'moeda') return `🪙 ${r.face === 'cara' ? 'Cara' : 'Coroa'}`;
  if (r.kind === 'sorteio') return `🎯 ${r.options[r.pick]} (de ${r.options.length} opções)`;
  const parts = r.rolls.length > 1 || r.mod ? ` (${r.rolls.join(' + ')}${r.mod ? ` ${r.mod > 0 ? '+' : '−'} ${Math.abs(r.mod)}` : ''})` : '';
  return `🎲 ${r.ask}: ${r.total}${parts}`;
}
