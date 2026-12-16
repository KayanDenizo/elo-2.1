// O ritmo do edit do xeque-mate, o mesmo na tela (components/voice/MateEdit.tsx
// e styles/mate-edit.css) e na trilha (lib/sounds.ts › editTrack): o gráfico,
// o corte, e as quatro cenas de 1,95 s cada. Mudou aqui, muda no CSS também.

/** Quando o gráfico corta para as cenas (ms). */
export const QUOTE_AT = 3900;
/** Quanto fica cada cena (ms). */
export const SHOT_MS = 1950;
/** Quantas cenas: a lousa, a mesa e as cenas 3 e 4. */
export const SHOTS = 4;
/** O edit inteiro (ms): 11,7 s. */
export const EDIT_MS = QUOTE_AT + SHOTS * SHOT_MS;
/** O trecho de música que o dono do servidor recorta (s): o edit inteiro, com folga. */
export const EDIT_CLIP_S = Math.ceil(EDIT_MS / 1000);
