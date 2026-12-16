// As "fotos" do edit do xeque-mate, em preto e branco, no clima das fotos de
// torneio dos anos 60. Desenhadas aqui, do zero (nada de foto de ninguém):
//
//   - a lousa: a pessoa sentada no chão, encostada na parede, embaixo de uma
//     lousa, de pernas esticadas;
//   - a mesa: de terno, olhando para a câmera, com o tabuleiro na frente;
//   - as cenas 3 e 4 (desde a 3.18.1) não têm desenho de gente: um foco de
//     luz com o rosto em close, e o tabuleiro com o rosto atrás. Elas existem
//     para o dono do servidor pôr as imagens dele.
//
// Tons chapados, borda um pouco tremida e o fundo fora de foco, como foto
// xerocada, em vez de degradê liso. No lugar do rosto entra a foto de perfil
// de quem ganhou, recortada com borda branca, como figurinha.
//
// O dono do servidor pode trocar cada cena por uma imagem dele e marcar onde
// fica o rosto (ServerMateEditor).
import type { CSSProperties, ReactNode } from 'react';
import type { MateFace } from '../../../shared/protocol.ts';
import { Piece } from './ChessPieces.tsx';

/** Onde fica o rosto, em % do quadro: centro e raio. */
export type FaceSpot = MateFace;
/** As quatro cenas, na ordem em que passam. */
export type Scene = 'wall' | 'table' | 'close' | 'end';
export const SCENES: Scene[] = ['wall', 'table', 'close', 'end'];
export const DRAWN_FACE: Record<Scene, FaceSpot> = {
  wall: { x: 33.2, y: 45, r: 6.6 },
  table: { x: 44.1, y: 27, r: 12.5 },
  close: { x: 50, y: 37, r: 17 },
  end: { x: 50, y: 44, r: 15 },
};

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
        <path key={`${k}${j}`} d={`M${x(a, j)} ${a.y.toFixed(2)}L${x(a, j + 1)} ${a.y.toFixed(2)}L${x(b, j + 1)} ${b.y.toFixed(2)}L${x(b, j)} ${b.y.toFixed(2)}Z`} fill={(k + j) % 2 ? '#2e2d2a' : '#c9c8c3'} />,
      );
    }
  }
  const [first, last] = [ROWS[0]!, ROWS[5]!];
  return (
    <>
      <path d={`M${50 - first.half - 1.2} ${first.y - 1}L${50 + first.half + 1.2} ${first.y - 1}L${50 + last.half + 2} ${last.y}L${50 - last.half - 2} ${last.y}Z`} fill="#121110" />
      {quads}
      <path d={`M${50 - first.half} ${first.y}H${50 + first.half}`} stroke="#8a8984" strokeWidth="0.3" />
    </>
  );
}

/** A lousa (quadrado, 100 × 100). */
function Wall() {
  return (
    <svg className="portrait-art" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <filter id="pw-rough" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.45" numOctaves="2" seed="7" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="0.6" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <linearGradient id="pw-wallA" x1="0" y1="0" x2="1" y2="0.6">
          <stop offset="0" stopColor="#dcdbd6" />
          <stop offset="1" stopColor="#bebdb8" />
        </linearGradient>
        <linearGradient id="pw-floorA" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7d7b76" />
          <stop offset="1" stopColor="#9a9893" />
        </linearGradient>
        <linearGradient id="pw-shirtA" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#efede8" />
          <stop offset="0.55" stopColor="#e2e0db" />
          <stop offset="1" stopColor="#b9b7b2" />
        </linearGradient>
        <pattern id="pw-grid" width="2.6" height="2.6" patternUnits="userSpaceOnUse">
          <path d="M0 0H2.6M0 0V2.6" stroke="#3b3d3b" strokeWidth="0.2" />
        </pattern>
      </defs>
      <g filter="url(#pw-rough)">
        <rect x="-5" y="-5" width="110" height="110" fill="url(#pw-wallA)" />
        <path d="M93.5 -5H105V79H93.5Z" fill="#c0bfbb" />
        <rect x="9" y="-5" width="71" height="41.5" fill="#2e302e" />
        <rect x="9" y="-5" width="71" height="41.5" fill="url(#pw-grid)" />
        <path d="M13 9 C24 7.4 33 10.6 44 8 C49 7 52 8.6 56 8 M50 21 C58 19.6 64 23 75 18.6 M16 28 C22 26.4 28 28.6 34 26.8" stroke="#fff" strokeOpacity="0.035" strokeWidth="5" strokeLinecap="round" fill="none" />
        <rect x="9" y="-5" width="71" height="41.5" fill="none" stroke="#8e8e8a" strokeWidth="0.7" />
        <rect x="7.5" y="36.4" width="74" height="1.7" fill="#c7c6c2" />
        <rect x="7.5" y="38.1" width="74" height="0.9" fill="#7c7b77" />
        <rect x="23" y="35.9" width="3.2" height="0.6" fill="#f2f2ee" />
        <rect x="61" y="35.9" width="1.8" height="0.6" fill="#e2e2de" />
        <rect x="68.4" y="61.5" width="3.2" height="4.6" rx="0.3" fill="#e4e3df" stroke="#9a9995" strokeWidth="0.25" />
        <path d="M69.5 63.1v1.3M70.5 63.1v1.3" stroke="#555" strokeWidth="0.3" />
        <rect x="-5" y="77.6" width="110" height="2.1" fill="#b2b1ad" />
        <path d="M-5 77.6H105" stroke="#8b8a86" strokeWidth="0.3" />
        <rect x="-5" y="79.7" width="110" height="25.3" fill="url(#pw-floorA)" />
        <path d="M-5 86 H105 M-5 94.5 H105" stroke="#84827d" strokeWidth="0.25" />
        {/* sombra do flash, na parede atrás e no chão */}
        <path d="M28 58.5 C30 54.5 37 54 41.5 57.5 C44.5 60 46.5 64 47.2 70 L47.6 79.6 L31 79.6 Z" fill="#bdbcb7" />
        <path d="M20 82.4 C40 80.4 70 84 97 90.4 C82 95.6 50 93.8 22 87.6 Z" fill="#787671" />
        {/* a perna de trás */}
        <path d="M40 80.5 C50 79 58 78.6 64 79.2 C72 80.2 80 82.6 86.4 84.3 L85.6 88.2 C78 86.6 70 85 62 84.6 C54 84.4 46 85.2 40 86 Z" fill="#242424" />
        <path d="M85 83.2 C87.6 82.4 90.8 82.3 92.6 83.4 C93.8 84.6 93.4 86.4 92 87.6 L86.4 88.8 C85.4 87.4 84.8 85.2 85 83.2Z" fill="#101010" />
        {/* o braço do lado de lá, solto, a mão no chão */}
        <path d="M24.6 57.6 C22.4 60.4 21.2 64.6 20.8 69 C20.4 73 19.8 77 19.2 80.4 L22.8 80.8 C23.6 76.6 24.6 72.4 25.6 68.4 C26.2 65 26.6 61.6 26.8 59 Z" fill="#d9d7d2" />
        <path d="M25.8 59 C26 64 25.4 70 24.4 76" stroke="#9e9c97" strokeWidth="0.55" fill="none" />
        <path d="M18.2 80 C18 82 19.4 83.2 21.4 83.1 C23.4 83 24.2 81.9 23.8 80.4 Z" fill="#a6a39e" />
        {/* a camisa: ombros caídos, a barriga dobrada de quem está largado */}
        <path d="M26 57.2 C27.6 55.4 29.4 54.4 31.4 54 L35 54 C37.4 54.4 39.4 55.6 40.8 57.4 C41.8 60.6 42.2 64.6 42.4 69 C42.6 72.4 43 75.6 43.6 78.6 L43.8 80.6 L27 81.2 C26.6 77.4 26.8 74 26.6 70.6 C26.2 66 25.6 61.4 26 57.2 Z" fill="url(#pw-shirtA)" />
        <path d="M37.8 55 C39.8 55.8 40.8 57.2 41.2 59.2 C42 63.4 42.2 68 42.6 72.4 C42.9 75.2 43.4 78 43.8 80.6 L39.2 80.7 C40.4 72.6 39.8 63 37.8 55Z" fill="#c1bfba" />
        <path d="M27.6 72.6 C31 73.8 36 74 42.6 72.8 M27.8 76.4 C32 77.4 37 77.4 43.2 76.4" stroke="#c9c7c2" strokeWidth="0.45" fill="none" />
        <path d="M28.4 61 C29.6 64 30.4 67 30.6 71" stroke="#d2d0cb" strokeWidth="0.4" fill="none" />
        <path d="M33.4 58 C33.6 64 33.4 70 33.8 80.4" stroke="#b9b7b2" strokeWidth="0.3" fill="none" />
        {/* pescoço e gola aberta */}
        <path d="M31 50.4 L35.4 50.4 L35.8 54.6 L33.4 58.2 L30.6 54.6 Z" fill="#a7a49f" />
        <path d="M30.5 53.6 L33.4 58.2 L32.1 59.4 L29 54.6 Z" fill="#f6f5f1" />
        <path d="M35.9 53.6 L33.4 58.2 L34.8 59.4 L37.8 54.8 Z" fill="#d8d6d1" />
        {/* o braço do lado de cá, a mão em cima da coxa */}
        <path d="M39.6 56.8 C42.2 58.6 43.6 62 44.2 65.6 C44.8 69.2 46.4 72.4 49.2 75.2 L46.4 77.8 C43.2 74.8 41.2 71.2 40.4 67.2 C39.8 63.4 39.4 60 39.6 56.8 Z" fill="#dedcd7" />
        <path d="M40.4 58.4 C40.6 62 41 65 41.8 68" stroke="#b5b3ae" strokeWidth="0.4" fill="none" />
        <path d="M44.4 75.4 L49.4 74.6 L50.3 77.6 L46.5 78.7 Z" fill="#c9c7c2" />
        <path d="M49.4 75 C51.8 74.8 53.8 75.8 54 77.4 C54.1 78.6 52.6 79.5 50.6 79.3 L48.6 78.6 Z" fill="#a9a6a1" />
        {/* a perna da frente, esticada, e o sapato de bico para cima */}
        <path d="M26.6 79.8 C31 78.8 37 78.4 43.4 78.8 C50 79.2 56 79.8 61 80.8 C67 82 73.6 84.6 80.4 87.4 L79 92.2 C72 90.4 65 89.2 58 88.6 C48 87.8 38 87.4 30 86.6 C27.2 86.2 26 84 26.6 79.8Z" fill="#363636" />
        <path d="M27.2 79.6 L43.6 78.9 L43.8 80.2 L27.2 81 Z" fill="#1c1c1c" />
        <path d="M45 80.4 C53 80.8 60 82 67 84.2" stroke="#4b4b4b" strokeWidth="0.5" fill="none" />
        <path d="M78.6 86.6 C81.4 84.6 85.4 84.2 87.6 85.6 C89 86.8 88.8 88.8 87.4 90.2 C85.2 92.4 81.8 93.4 79.2 92.6 C78 91 77.8 88.6 78.6 86.6Z" fill="#111" />
        <path d="M80.6 92.4 C83.2 92.6 86 91.6 87.8 89.6" stroke="#3a3a3a" strokeWidth="0.4" fill="none" />
      </g>
    </svg>
  );
}

/** A mesa (quadrado, 100 × 100). */
function Table() {
  return (
    <svg className="portrait-art" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <filter id="pt-rough" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.45" numOctaves="2" seed="3" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="0.55" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <filter id="pt-soft"><feGaussianBlur stdDeviation="0.45" /></filter>
        <linearGradient id="pt-wallB" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#d9d8d3" /><stop offset="1" stopColor="#b4b3ae" />
        </linearGradient>
        <linearGradient id="pt-suitB" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#363636" /><stop offset="0.45" stopColor="#262626" /><stop offset="1" stopColor="#171717" />
        </linearGradient>
        <linearGradient id="pt-tableB" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4a4843" /><stop offset="1" stopColor="#1d1c1a" />
        </linearGradient>
      </defs>
      <g filter="url(#pt-soft)">
        <rect x="-5" y="-5" width="110" height="110" fill="url(#pt-wallB)" />
        <path d="M-5 -5H4V80H-5Z" fill="#aeada8" />
        <rect x="72.6" y="4" width="23" height="19.2" fill="#232323" />
        <rect x="74.2" y="5.6" width="19.8" height="16" fill="#e0dfda" />
        <rect x="76.8" y="7.8" width="14.6" height="11.4" fill="#8c8b87" />
        <path d="M76.8 15.4 C80 13.4 83.4 14.6 85.8 13.2 C88 12 89.6 12.6 91.4 12 V19.2 H76.8Z" fill="#4b4a47" />
        <path d="M72.6 23.4 H95.6" stroke="#9f9e99" strokeWidth="0.7" />
      </g>
      <g filter="url(#pt-rough)">
        {/* pescoço com a sombra do queixo */}
        <path d="M37.6 36 L50.6 36 L51.6 47 L36.6 47 Z" fill="#a3a09b" />
        <path d="M37.4 39.6 C41 42.4 47 42.4 50.8 39.6 L51.2 43.6 C47 45.4 41 45.4 37 43.6 Z" fill="#87847f" />
        {/* ombros e braços saindo do quadro */}
        <path d="M37.2 44.6 C30 46 22 48.2 15.4 51.6 C10.4 54.2 7.4 58.6 6 64 C4.8 69 4.4 74 4.4 79 L84.4 79 C84.2 74 83.6 69 82.4 64.2 C81 58.8 78 54.4 73 51.8 C66.4 48.4 58.2 46.2 51 44.6 Z" fill="url(#pt-suitB)" />
        <path d="M36.8 44.7 C29.6 46.2 21.8 48.4 15.6 51.6 C11 54 8.2 58 6.8 62.6" stroke="#5a5a5a" strokeWidth="1" fill="none" strokeLinecap="round" />
        <path d="M17.6 56 C17.8 63 18.6 71 19.8 79 M70.8 56 C70.6 63 69.8 71 68.6 79" stroke="#0f0f0f" strokeWidth="0.6" fill="none" />
        {/* camisa, gravata e lapelas */}
        <path d="M36.4 45 L44.1 67 L51.8 45 L48.8 43.2 L44.1 49.8 L39.4 43.2 Z" fill="#e8e6e1" />
        <path d="M39.4 43.2 L44.1 49.8 L41.2 51.8 L36.4 45.4 Z" fill="#f8f7f3" />
        <path d="M48.8 43.2 L44.1 49.8 L47 51.8 L51.8 45.4 Z" fill="#cdcbc6" />
        <path d="M42.6 49.2 L45.6 49.2 L46.7 62.6 L44.1 67.4 L41.5 62.6 Z" fill="#131313" />
        <path d="M42.3 48.6 L45.9 48.6 L45.4 51.8 L42.8 51.8 Z" fill="#090909" />
        <path d="M36.4 45 L31.6 51.6 L37.2 56.8 L33.6 59.2 L44.1 76 L44.1 67 Z" fill="#303030" stroke="#0e0e0e" strokeWidth="0.3" />
        <path d="M51.8 45 L56.6 51.6 L51 56.8 L54.6 59.2 L44.1 76 L44.1 67 Z" fill="#1c1c1c" stroke="#0e0e0e" strokeWidth="0.3" />
        <path d="M57 62.6 L62.2 61.8 L62.5 63.4 L57.3 64 Z" fill="#d0cec9" />
        <path d="M44.1 70 V79" stroke="#0e0e0e" strokeWidth="0.35" />
        {/* a mesa */}
        <rect x="-5" y="76.4" width="110" height="28.6" fill="url(#pt-tableB)" />
        <path d="M-5 76.5 H105" stroke="#8a8984" strokeWidth="0.45" />
        <Board />
      </g>
    </svg>
  );
}

/** Cena 3, sem imagem: só um foco de luz na parede escura, para o rosto em close. */
function Close() {
  return (
    <svg className="portrait-art" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="pc-spot" cx="50%" cy="40%" r="62%">
          <stop offset="0" stopColor="#a3a19c" />
          <stop offset="0.42" stopColor="#4d4c48" />
          <stop offset="1" stopColor="#0b0b0b" />
        </radialGradient>
      </defs>
      <rect width="100" height="100" fill="url(#pc-spot)" />
      <ellipse cx="50" cy="104" rx="58" ry="22" fill="#060606" opacity="0.7" />
    </svg>
  );
}

/** Cena 4, sem imagem: o tabuleiro da mesa no escuro, com o rosto atrás dele. */
function End() {
  return (
    <svg className="portrait-art" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="pe-spot" cx="50%" cy="42%" r="66%">
          <stop offset="0" stopColor="#77756f" />
          <stop offset="0.5" stopColor="#262624" />
          <stop offset="1" stopColor="#050505" />
        </radialGradient>
      </defs>
      <rect width="100" height="100" fill="url(#pe-spot)" />
      <rect x="-5" y="76.4" width="110" height="28.6" fill="#1b1a18" />
      <path d="M-5 76.5 H105" stroke="#6a6964" strokeWidth="0.45" />
      <Board />
    </svg>
  );
}

const DRAWN: Record<Scene, () => ReactNode> = { wall: Wall, table: Table, close: Close, end: End };

/**
 * Uma cena inteira: o desenho (ou a imagem do servidor), as peças e o rosto.
 * `face` é a foto de perfil (ou o robô) de quem ganhou.
 */
export function Portrait({ scene, face, image, className }: { scene: Scene; face: ReactNode; image?: { url: string; face: FaceSpot } | null; className?: string }) {
  const spot = image?.face ?? DRAWN_FACE[scene];
  const style = { '--fx': spot.x, '--fy': spot.y, '--fr': spot.r } as CSSProperties;
  return (
    <div className={`edit-portrait is-${scene}${image ? ' is-custom' : ''}${className ? ` ${className}` : ''}`} style={style}>
      {image ? <img className="portrait-art" src={image.url} alt="" draggable={false} /> : DRAWN[scene]()}
      {!image &&
        (scene === 'table' || scene === 'end') &&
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
