// O Chiado, o robô do xadrez: um radinho com cara. Os olhos são os botões de
// sintonia, e cada nível tem um jeito de olhar.
import type { BotLevel } from '../../../shared/chessBot.ts';

export function BotFace({ level, size, thinking = false }: { level: BotLevel; size: number; thinking?: boolean }) {
  return (
    <svg className={`bot-face is-${level}${thinking ? ' is-thinking' : ''}`} width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <path className="bot-wire" d="M28 10 34 2" />
      <circle className="bot-tip" cx="34" cy="3" r="2" />
      <rect className="bot-case" x="3" y="9" width="34" height="27" rx="7" />
      <g className="bot-eyes">
        <circle cx="13" cy="20" r="5" />
        <circle cx="27" cy="20" r="5" />
        <path className="bot-needle" d="M13 20v-4" />
        <path className="bot-needle" d="M27 20v-4" />
      </g>
      {level === 'easy' && <path className="bot-lid" d="M7.5 18.5h11M21.5 18.5h11" />}
      {level === 'hard' && <path className="bot-lid" d="M8 13.5l9.5 4M32 13.5l-9.5 4" />}
      <path className="bot-mouth" d={level === 'easy' ? 'M15 30q5 3 10 0' : level === 'medium' ? 'M15 30h10' : 'M14 31l3-2 3 2 3-2 3 2'} />
    </svg>
  );
}
