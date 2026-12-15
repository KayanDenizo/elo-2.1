// As peças do xadrez, desenhadas aqui (sem fonte de símbolo nem imagem de
// fora). Silhuetas chapadas, no mesmo traço firme dos ícones do app. As cores
// são fixas (brancas claras, pretas escuras) para não trocarem com o tema;
// o tabuleiro é que segue o tema.

import type { CSSProperties, ReactNode } from 'react';

const PATHS: Record<string, ReactNode> = {
  p: (
    <>
      <circle cx="22.5" cy="13" r="5.5" />
      <path d="M17.5 20.5h10l-1.6 3.2c2.6 2.4 3.9 5.8 4 9.8h-14.8c.1-4 1.4-7.4 4-9.8z" />
      <path d="M12.5 37.5h20v-4h-20z" />
    </>
  ),
  r: (
    <>
      <path d="M12.5 37.5h20v-4h-20z" />
      <path d="M15.5 33.5h14l-1.3-14.5h-11.4z" />
      <path d="M14 19h17v-8h-3.6v3.2h-3v-3.2h-3.8v3.2h-3v-3.2H14z" />
    </>
  ),
  n: (
    <>
      <path d="M13 37.5h19.5v-4H13z" />
      <path d="M16.5 33.5c-.2-4.6 1.9-7.4 4.3-10 1.2-1.3-.6-2.6-2.4-1.7l-3.6 1.9c-1.8.9-3.5-.8-2.6-2.6l2.9-5.6c1.9-3.6 4.9-6.2 8.6-7.4l.9-3.1 2.7 2.7c4.4 1.8 6.8 6.6 6.8 13 0 5.8-1.7 9.9-3.3 12.8z" />
      <circle className="cut" cx="21.3" cy="14.2" r="1.3" />
    </>
  ),
  b: (
    <>
      <circle cx="22.5" cy="8.2" r="2.6" />
      <path d="M22.5 11.2c-5.2 3.6-8.1 8.1-8.1 12.6 0 3 1.4 5.1 3 6.3h10.2c1.6-1.2 3-3.3 3-6.3 0-4.5-2.9-9-8.1-12.6z" />
      <path d="M15.2 33.5h14.6l1.2 4H14z" />
      <path className="cut-line" d="M25 16.5l-4.6 5.4" />
    </>
  ),
  q: (
    <>
      <path d="M12.5 37.5h20v-4h-20z" />
      <path d="M14.3 33.5h16.4l1.8-15.5-5.6 7.3-4.4-10.4-4.4 10.4-5.6-7.3z" />
      <circle cx="12.4" cy="16.4" r="2.1" />
      <circle cx="22.5" cy="12" r="2.1" />
      <circle cx="32.6" cy="16.4" r="2.1" />
    </>
  ),
  k: (
    <>
      <path d="M21 4.5h3v3.4h3.3v3h-3.3v3.6h-3v-3.6h-3.3v-3H21z" />
      <path d="M13.8 33.5h17.4l2.3-11.8c-3-2.4-6.5-3.3-11-3.3s-8 .9-11 3.3z" />
      <path d="M12.5 37.5h20v-4h-20z" />
    </>
  ),
};

const NAMES: Record<string, string> = { p: 'peão', n: 'cavalo', b: 'bispo', r: 'torre', q: 'dama', k: 'rei' };

/** "cavalo branco", "dama preta" (para leitor de tela) */
export function pieceName(piece: string) {
  const kind = piece.toLowerCase();
  const fem = kind === 'q' || kind === 'r';
  const white = piece === piece.toUpperCase();
  return `${NAMES[kind]} ${white ? (fem ? 'branca' : 'branco') : fem ? 'preta' : 'preto'}`;
}

export function Piece({ piece, className = '', style }: { piece: string; className?: string; style?: CSSProperties }) {
  const white = piece === piece.toUpperCase();
  return (
    <svg className={`piece ${white ? 'is-white' : 'is-black'} ${className}`} style={style} viewBox="0 0 45 45" aria-hidden="true" focusable="false">
      {PATHS[piece.toLowerCase()]}
    </svg>
  );
}
