// A "foto" do edit do xeque-mate: um enxadrista de terno sentado à mesa, mão
// no queixo, no clima das fotos de torneio dos anos 60. Desenhado aqui, do
// zero (nada de foto de ninguém). No lugar do rosto entra a foto de perfil
// de quem ganhou, recortada com borda branca, como figurinha.
//
// O dono do servidor pode trocar o desenho por uma imagem dele e marcar
// onde fica o rosto (ServerMateEdit).
import type { CSSProperties, ReactNode } from 'react';
import type { MateFace } from '../../../shared/protocol.ts';
import { Piece } from './ChessPieces.tsx';

/** Onde fica o rosto, em % do quadro: centro e raio. */
export type FaceSpot = MateFace;
export const DRAWN_FACE: FaceSpot = { x: 52, y: 26, r: 10.5 };

// o tabuleiro na mesa, em perspectiva: 5 fileiras visíveis, a de trás em y = 79
const HORIZON = 50;
const FOCAL = 29;
const ROWS = Array.from({ length: 6 }, (_, k) => ({ y: HORIZON + FOCAL / (1 - 0.1 * k), half: 24 / (1 - 0.1 * k) }));
const at = (k: number, j: number, e = 0) => {
  const a = ROWS[k]!;
  const b = ROWS[k + 1]!;
  const y = a.y + (b.y - a.y) * (0.5 + e);
  const half = a.half + (b.half - a.half) * (0.5 + e);
  return { x: 50 + half * ((j + 0.5) / 4 - 1), y, size: half / 4 };
};
/** as peças na mesa: o rei branco caído no meio */
const PIECES: { piece: string; k: number; j: number; fallen?: boolean }[] = [
  { piece: 'r', k: 0, j: 7 },
  { piece: 'p', k: 0, j: 2 },
  { piece: 'q', k: 1, j: 5 },
  { piece: 'n', k: 1, j: 1 },
  { piece: 'K', k: 2, j: 3, fallen: true },
  { piece: 'P', k: 3, j: 6 },
];

function Board() {
  const quads: ReactNode[] = [];
  for (let k = 0; k < 5; k++) {
    const a = ROWS[k]!;
    const b = ROWS[k + 1]!;
    for (let j = 0; j < 8; j++) {
      const x = (r: typeof a, i: number) => (50 + r.half * (i / 4 - 1)).toFixed(2);
      quads.push(
        <path key={`${k}${j}`} d={`M${x(a, j)} ${a.y.toFixed(2)}L${x(a, j + 1)} ${a.y.toFixed(2)}L${x(b, j + 1)} ${b.y.toFixed(2)}L${x(b, j)} ${b.y.toFixed(2)}Z`} fill={(k + j) % 2 ? '#2c2c2c' : '#c4c4c4'} />,
      );
    }
  }
  const [first, last] = [ROWS[0]!, ROWS[5]!];
  return (
    <>
      <path d={`M${50 - first.half - 1.2} ${first.y - 1}L${50 + first.half + 1.2} ${first.y - 1}L${50 + last.half + 2} ${last.y}L${50 - last.half - 2} ${last.y}Z`} fill="#101010" />
      {quads}
      <path d={`M${50 - first.half} ${first.y}H${50 + first.half}`} stroke="#888" strokeWidth="0.3" />
    </>
  );
}

/** O desenho (quadrado, 100 × 100). */
function Seated() {
  return (
    <svg className="portrait-art" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="pt-bg" cx="52%" cy="30%" r="78%">
          <stop offset="0" stopColor="#5c5c5c"/>
          <stop offset="0.5" stopColor="#262626"/>
          <stop offset="1" stopColor="#070707"/>
        </radialGradient>
        <linearGradient id="pt-suit" x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#3d3d3d"/>
          <stop offset="0.45" stopColor="#1d1d1d"/>
          <stop offset="1" stopColor="#0b0b0b"/>
        </linearGradient>
        <linearGradient id="pt-arm-l" x1="0" y1="0" x2="1" y2="0.3">
          <stop offset="0" stopColor="#474747"/>
          <stop offset="1" stopColor="#181818"/>
        </linearGradient>
        <linearGradient id="pt-arm-r" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2e2e2e"/>
          <stop offset="1" stopColor="#101010"/>
        </linearGradient>
        <linearGradient id="pt-table" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#303030"/>
          <stop offset="1" stopColor="#040404"/>
        </linearGradient>
        <radialGradient id="pt-skin" cx="38%" cy="32%" r="75%">
          <stop offset="0" stopColor="#dcdcdc"/>
          <stop offset="1" stopColor="#777"/>
        </radialGradient>
      </defs>
      <rect width="100" height="100" fill="url(#pt-bg)"/>
      <path d="M11 0V74M89 0V74" stroke="#000" strokeOpacity="0.3" strokeWidth="0.4"/>
      <path d="M27 46 Q50 35 73 46 L75 75 L25 75 Z" fill="#121212"/>
      <path d="M45 35.6 C38.5 37.4 32 38.8 28.5 44.6 C25 50.6 23.5 62 24.5 75 L79.5 75 C80.5 62 79.5 50.6 76 44.6 C72.5 38.8 65.5 37.4 59 35.6 Z" fill="url(#pt-suit)"/>
      <path d="M28.5 44.6 C32 38.8 38.5 37.4 45 35.6" fill="none" stroke="#9a9a9a" strokeWidth="0.7" strokeLinecap="round" opacity="0.65"/>
      <path d="M59 35.6 C65.5 37.4 72.5 38.8 76 44.6" fill="none" stroke="#6e6e6e" strokeWidth="0.6" strokeLinecap="round" opacity="0.5"/>
      <path d="M47 30 L57 30 L57.7 38 L46.3 38 Z" fill="url(#pt-skin)"/>
      <path d="M45.4 36.4 L52 56 L58.6 36.4 L56 35.2 L52 41 L48 35.2 Z" fill="#e6e6e6"/>
      <path d="M48 35.2 L52 41 L49.1 42.7 L45.5 37 Z" fill="#f4f4f4"/>
      <path d="M56 35.2 L52 41 L54.9 42.7 L58.5 37 Z" fill="#cfcfcf"/>
      <path d="M50.6 40.4 L53.4 40.4 L54.5 52 L52 56.3 L49.5 52 Z" fill="#151515"/>
      <path d="M50.4 39.8 L53.6 39.8 L53.1 42.6 L50.9 42.6 Z" fill="#0a0a0a"/>
      <path d="M45.4 36.4 L41.8 42 L46.4 46.6 L43.3 48.6 L52 63 L52 56 Z" fill="#2d2d2d" stroke="#080808" strokeWidth="0.3"/>
      <path d="M58.6 36.4 L62.2 42 L57.6 46.6 L60.7 48.6 L52 63 L52 56 Z" fill="#1d1d1d" stroke="#080808" strokeWidth="0.3"/>
      <path d="M64.5 54.2 L69.6 53.2 L70 54.8 L64.8 55.6 Z" fill="#d2d2d2"/>
      <rect x="0" y="74.5" width="100" height="25.5" fill="url(#pt-table)"/>
      <path d="M0 74.8 H100" stroke="#777" strokeWidth="0.35"/>
      <path d="M72.5 48.5 C77 55 80 63 80.5 70 L83.5 77 L70.5 77.5 C70.5 70 70 60 68.5 53 Z" fill="#151515"/>
      <path d="M57.5 70.8 C64 69.4 72 69 80.5 70 L82 77 C73.5 77.4 65 77.8 58 77.8 Z" fill="url(#pt-arm-r)" stroke="#080808" strokeWidth="0.25"/>
      <path d="M56.6 71 L59 70.6 L59.6 77.8 L57 78 Z" fill="#e2e2e2"/>
      <path d="M57 71.3 C52.5 71 49.4 72.4 49 74.3 C48.7 76 51.2 77.9 57.1 77.9 Z" fill="url(#pt-skin)"/>
      <path d="M51 73.2 C52.6 73.6 54.2 73.6 55.6 73.3" fill="none" stroke="#555" strokeWidth="0.25"/>
      <path d="M26 46.5 C22.6 55 22.8 65 24.8 74.6 L35.4 75.6 C34.4 67 33.4 58 33.4 51.5 Z" fill="url(#pt-arm-l)"/>
      <path d="M26 74 C28.6 63.5 33.8 53.2 40.4 45.3 L46.2 48.6 C41.2 55 37.2 64.2 35.8 75 Z" fill="#202020" stroke="#080808" strokeWidth="0.3"/>
      <path d="M39.8 45 L41.7 42.9 L47.1 46.3 L46 48.9 Z" fill="#e8e8e8"/>
      <path d="M41.7 43.2 C40.8 40.2 42.4 37.2 45.6 36.6 C48.8 36.2 50.9 38.1 50.6 40.8 C50.3 43.5 48.6 45.9 46.7 46.5 Z" fill="url(#pt-skin)"/>
      <path d="M44.4 38.4 C45.8 39.1 47.3 39.4 48.9 39.2 M43.7 40.6 C45.2 41.3 46.8 41.6 48.6 41.4 M43.6 42.8 C44.9 43.4 46.3 43.6 47.8 43.4" fill="none" stroke="#5a5a5a" strokeWidth="0.25"/>
      <Board />
    </svg>
  );
}

/**
 * O quadro inteiro: o desenho (ou a imagem do servidor), as peças e o rosto.
 * `face` é a foto de perfil (ou o robô) de quem ganhou.
 */
export function Portrait({ face, image }: { face: ReactNode; image?: { url: string; face: FaceSpot } | null }) {
  const spot = image?.face ?? DRAWN_FACE;
  const style = { '--fx': spot.x, '--fy': spot.y, '--fr': spot.r } as CSSProperties;
  return (
    <div className={`edit-portrait${image ? ' is-custom' : ''}`} style={style}>
      {image ? <img className="portrait-art" src={image.url} alt="" draggable={false} /> : <Seated />}
      {!image &&
        PIECES.map(({ piece, k, j, fallen }) => {
          const p = at(k, j, fallen ? 0.1 : -0.05);
          return (
            <Piece
              key={`${k}${j}`}
              piece={piece}
              className={`portrait-piece${fallen ? ' is-fallen' : ''}`}
              style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${p.size * 1.35}%` }}
            />
          );
        })}
      <span className="portrait-face">{face}</span>
    </div>
  );
}
