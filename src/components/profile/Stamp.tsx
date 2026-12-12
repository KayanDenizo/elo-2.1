// O selo (a foto da pessoa) e o carimbo (quando ela chegou na Sintonia).
import { useId } from 'react';
import type { PublicUser } from '../../../shared/protocol.ts';
import { fmtDate, initials } from '../../lib/format.ts';
import { CroppedImg } from './Media.tsx';

const WIDTH = 104;
const HEIGHT = 104;
/** com a tarja "1ª turma" embaixo da foto */
const HEIGHT_SPECIAL = 122;

/** Contorno picotado: um quadrado com meias-luas mordidas em volta. */
function perforated(w: number, h: number) {
  const side = (len: number) => {
    const n = Math.round(len / 9.5);
    const pitch = len / n;
    return { n, pitch, r: pitch * 0.29 };
  };
  const a = side(w);
  const b = side(h);
  let d = 'M0 0';
  for (let i = 0; i < a.n; i++) d += `H${(i + 0.5) * a.pitch - a.r}a${a.r} ${a.r} 0 0 0 ${2 * a.r} 0`;
  d += `H${w}`;
  for (let i = 0; i < b.n; i++) d += `V${(i + 0.5) * b.pitch - b.r}a${b.r} ${b.r} 0 0 0 0 ${2 * b.r}`;
  d += `V${h}`;
  for (let i = a.n - 1; i >= 0; i--) d += `H${(i + 0.5) * a.pitch + a.r}a${a.r} ${a.r} 0 0 0 ${-2 * a.r} 0`;
  d += 'H0';
  for (let i = b.n - 1; i >= 0; i--) d += `V${(i + 0.5) * b.pitch + b.r}a${b.r} ${b.r} 0 0 0 0 ${-2 * b.r}`;
  return `path('${d}Z')`;
}
const PLAIN = perforated(WIDTH, HEIGHT);
const SPECIAL = perforated(WIDTH, HEIGHT_SPECIAL);

export function Stamp({
  user,
  special,
}: {
  user: Pick<PublicUser, 'displayName' | 'avatar'> & Partial<Pick<PublicUser, 'avatarAnim'>>;
  /** edição da primeira turma */
  special?: boolean;
}) {
  return (
    <span
      className="stamp"
      style={{ width: WIDTH, height: special ? HEIGHT_SPECIAL : HEIGHT, clipPath: special ? SPECIAL : PLAIN }}
      title={special ? 'Primeira turma: criou a conta em 2026, quando a Sintonia estava começando.' : undefined}
    >
      <span className="stamp-pic">
        {user.avatar ? <img src={user.avatar} alt="" draggable={false} /> : <span className="stamp-letter">{initials(user.displayName || '?')}</span>}
        {user.avatarAnim && (
          <span className="stamp-anim">
            <CroppedImg media={user.avatarAnim} />
          </span>
        )}
      </span>
      {special && <span className="stamp-foot">1ª turma</span>}
    </span>
  );
}

const MONTHS = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
const WAVES = [20, 31, 42, 53].map((y) => `M2 ${y}q6-5 12 0t12 0 12 0 12 0 12 0 12 0`);

export function Postmark({ at }: { at: number }) {
  const id = useId();
  const d = new Date(at);
  const label = `Na Sintonia desde ${fmtDate(at)}`;
  return (
    <svg className="postmark" viewBox="0 0 154 76" width="154" height="76" role="img" aria-label={label}>
      <title>{label}</title>
      <defs>
        <path id={`${id}r`} d="M116 38m-27.5 0a27.5 27.5 0 1 1 55 0a27.5 27.5 0 1 1-55 0" />
        {/* tinta falhada de carimbo de borracha */}
        <filter id={`${id}i`} x="0" y="0" width="1" height="1">
          <feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="2" seed="7" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -9 6.4" />
          <feComposite in="SourceGraphic" operator="in" />
        </filter>
      </defs>
      <g filter={`url(#${id}i)`} fill="none" stroke="currentColor" strokeWidth="1.7">
        {WAVES.map((w) => (
          <path key={w} d={w} />
        ))}
        <circle cx="116" cy="38" r="36" />
        <circle cx="116" cy="38" r="22.5" strokeWidth="1.2" />
        <g fill="currentColor" stroke="none" textAnchor="middle">
          <text className="postmark-ring" textAnchor="start" transform="rotate(-62 116 38)">
            <textPath href={`#${id}r`} startOffset="0" textLength="168">
              NA SINTONIA DESDE •
            </textPath>
          </text>
          <text className="postmark-day" x="116" y="37">
            {d.getDate()} {MONTHS[d.getMonth()]}
          </text>
          <text className="postmark-year" x="116" y="49">
            {d.getFullYear()}
          </text>
        </g>
      </g>
    </svg>
  );
}
