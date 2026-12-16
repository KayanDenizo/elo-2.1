// ============================================================================
// Temas de cor. A paleta inteira do app (as camadas de tinta, os quatro tons
// de texto, as linhas finas, os "wash" e "line" de cada sinal, o texto que
// vai em cima de cada cor...) sai de CINCO cores: fundo, texto, principal,
// ao vivo e alerta. As contas são em OKLab, então clarear e misturar não
// desbota a cor, e o contraste do texto é conferido (WCAG) antes de aplicar.
//
// O tema "Portal" é o próprio tokens.css: escolhendo ele, nada é escrito por
// cima e o app fica exatamente como sempre foi.
// ============================================================================

import { useSettings } from './settings.ts';

export interface ThemeColors {
  /** fundo da área principal (o resto das camadas sai dele) */
  bg: string;
  text: string;
  /** cor principal: botões, agulha, o que está selecionado */
  brand: string;
  /** "ao vivo / ok": online, transmissão, medidores */
  live: string;
  /** alerta: erro, apagar, não perturbe */
  alert: string;
}

export interface ThemePreset extends ThemeColors {
  id: string;
  name: string;
  note: string;
}

export const DEFAULT_THEME = 'portal';

export const PRESETS: ThemePreset[] = [
  { id: 'portal', name: 'Portal', note: 'O de sempre: grafite e a agulha verde.', bg: '#171716', text: '#edebe5', brand: '#8be04e', live: '#45d4c8', alert: '#ff5a4e' },
  { id: 'valvula', name: 'Válvula', note: 'O brilho quente de um rádio antigo.', bg: '#1b1612', text: '#f2e7d8', brand: '#ffb547', live: '#f2895a', alert: '#ff5d52' },
  { id: 'fosforo', name: 'Fósforo', note: 'Tela de osciloscópio, em ciano.', bg: '#0f1817', text: '#dcf2ee', brand: '#45d4c8', live: '#8be04e', alert: '#ff6b5e' },
  { id: 'madrugada', name: 'Madrugada AM', note: 'Rádio ligado às três da manhã.', bg: '#13161f', text: '#e3e7f4', brand: '#8fb2ff', live: '#5fd6c4', alert: '#ff6470' },
  { id: 'pilha', name: 'Rádio de pilha', note: 'Claro, para usar de dia.', bg: '#ebe5d7', text: '#1d1b16', brand: '#2f7a1d', live: '#0b7a70', alert: '#c22f1e' },
  { id: 'contraste', name: 'Alto contraste', note: 'Texto mais forte e bordas mais visíveis.', bg: '#000000', text: '#ffffff', brand: '#a6ff5c', live: '#62f5e8', alert: '#ff7468' },
];

export const presetById = (id: string) => PRESETS.find((p) => p.id === id);

// ------------------------------------------------------------------ cor
type Rgb = [number, number, number]; // sRGB 0..1
type Lab = [number, number, number];

export const isHex = (s: string) => /^#[0-9a-f]{6}$/i.test(s);

function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function rgbToHex([r, g, b]: Rgb) {
  const c = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}
const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(0, c) ** (1 / 2.4) - 0.055);

function toLab(hex: string): Lab {
  const [r, g, b] = hexToRgb(hex).map(toLin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function fromLab([L, a, b]: Lab): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return rgbToHex([
    toGamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toGamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toGamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]);
}

/** muda só a luminosidade (OKLab L), mantendo o tom */
export function shift(hex: string, dL: number) {
  const [L, a, b] = toLab(hex);
  return fromLab([Math.min(1, Math.max(0, L + dL)), a, b]);
}
/** t = 0 → a, t = 1 → b */
export function mix(a: string, b: string, t: number) {
  const x = toLab(a);
  const y = toLab(b);
  return fromLab([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}
export function luminance(hex: string) {
  const [r, g, b] = hexToRgb(hex).map(toLin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const alpha = (hex: string, a: number) => {
  const [r, g, b] = hexToRgb(hex).map((v) => Math.round(v * 255));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
};

/** afasta `fg` do fundo (clareando ou escurecendo) até ter o contraste pedido */
function readable(fg: string, bg: string, min: number) {
  const dir = luminance(bg) < 0.25 ? 1 : -1;
  let c = fg;
  for (let i = 0; i < 30 && contrast(c, bg) < min; i++) c = shift(c, dir * 0.02);
  return c;
}
/** texto escuro ou claro, o que ler melhor em cima de `c` */
function inkOn(c: string) {
  const dark = mix(c, '#000000', 0.86);
  const light = mix(c, '#ffffff', 0.9);
  return contrast(c, dark) >= contrast(c, light) ? dark : light;
}

// ------------------------------------------------------------------ paleta
export function palette(t: ThemeColors): Record<string, string> {
  const dark = luminance(t.bg) < 0.25;
  const strong = contrast(t.text, t.bg) >= 17; // alto contraste: linhas e textos secundários mais fortes
  // camadas: barra de título, canais, área principal, campos, hover, pressionado
  const steps = dark ? [-0.055, -0.022, 0, 0.035, 0.075, 0.13] : [-0.055, -0.028, 0, 0.035, -0.045, -0.085];
  const ink = steps.map((d) => shift(t.bg, d));
  // todo texto, até o mais apagado, passa 4,5:1 (WCAG AA) no fundo principal
  const paper3 = readable(mix(t.text, t.bg, strong ? 0.28 : 0.36), t.bg, strong ? 7 : 5.6);
  const brand2 = shift(t.brand, dark ? 0.075 : -0.07);
  const p: Record<string, string> = {
    '--ink-0': ink[0],
    '--ink-1': ink[1],
    '--ink-2': ink[2],
    '--ink-3': ink[3],
    '--ink-4': ink[4],
    '--ink-5': ink[5],
    '--hair': alpha(t.text, strong ? 0.16 : dark ? 0.07 : 0.1),
    '--hair-2': alpha(t.text, strong ? 0.26 : dark ? 0.12 : 0.16),
    '--hair-3': alpha(t.text, strong ? 0.4 : dark ? 0.2 : 0.26),
    // nunca deixa o app ilegível a ponto de não dar para achar o "Voltar ao padrão"
    '--paper-1': readable(t.text, t.bg, 3.2),
    '--paper-2': mix(t.text, t.bg, strong ? 0.12 : 0.22),
    '--paper-3': paper3,
    '--paper-4': readable(mix(t.text, t.bg, strong ? 0.4 : 0.5), t.bg, strong ? 5.5 : 4.6),
    '--brand': t.brand,
    '--brand-2': brand2,
    '--brand-ink': inkOn(t.brand),
    '--brand-wash': alpha(t.brand, dark ? 0.12 : 0.15),
    '--brand-line': alpha(t.brand, dark ? 0.38 : 0.5),
    '--phosphor': t.live,
    '--phosphor-ink': inkOn(t.live),
    '--phosphor-wash': alpha(t.live, dark ? 0.13 : 0.15),
    '--phosphor-line': alpha(t.live, dark ? 0.45 : 0.55),
    '--signal': t.alert,
    '--signal-2': shift(t.alert, dark ? 0.04 : -0.04),
    '--signal-text': readable(shift(t.alert, dark ? 0.09 : -0.06), t.bg, 4.6),
    '--signal-soft': readable(mix(t.alert, t.text, 0.45), t.bg, 4.6),
    '--signal-ink': inkOn(t.alert),
    '--signal-wash': alpha(t.alert, dark ? 0.13 : 0.14),
    '--signal-line': alpha(t.alert, dark ? 0.42 : 0.5),
    '--idle': dark ? '#ffb020' : '#a86a00',
    '--dnd': t.alert,
    '--online': t.live,
    '--offline': mix(t.text, t.bg, 0.6),
  };
  if (!dark) {
    p['--lift'] = '0 1px 0 rgba(255, 255, 255, 0.6) inset, 0 18px 44px -14px rgba(40, 32, 18, 0.3), 0 2px 6px rgba(40, 32, 18, 0.12)';
  }
  return p;
}

/** o que avisar sobre um tema antes de a pessoa sofrer com ele */
export function themeWarnings(t: ThemeColors): string[] {
  const out: string[] = [];
  const c = contrast(t.text, t.bg);
  if (c < 4.5) out.push(`O texto quase some no fundo (contraste ${c.toFixed(1).replace('.', ',')}:1). O mínimo confortável é 4,5:1.`);
  if (contrast(t.brand, t.bg) < 2) out.push('A cor principal está parecida demais com o fundo: botões e seleções vão sumir.');
  if (contrast(t.alert, t.bg) < 2.2) out.push('A cor de alerta quase não aparece no fundo.');
  if (contrast(t.live, t.bg) < 2) out.push('A cor de "ao vivo" quase não aparece no fundo.');
  return out;
}

// ------------------------------------------------------------------ código para compartilhar
/** "sintonia-tema:151917.e4ede5.8be04e.45d4c8.ff5a4e" */
export function themeCode(t: ThemeColors) {
  return `sintonia-tema:${[t.bg, t.text, t.brand, t.live, t.alert].map((c) => c.slice(1).toLowerCase()).join('.')}`;
}
export function parseThemeCode(code: string): ThemeColors | null {
  const m = /([0-9a-f]{6})[.\s,;-]+([0-9a-f]{6})[.\s,;-]+([0-9a-f]{6})[.\s,;-]+([0-9a-f]{6})[.\s,;-]+([0-9a-f]{6})/i.exec(code.trim());
  if (!m) return null;
  const [bg, text, brand, live, alert] = m.slice(1).map((h) => `#${h.toLowerCase()}`);
  return { bg, text, brand, live, alert };
}

// ------------------------------------------------------------------ aplicar
/** as cores que valem agora (null = o tema padrão, direto do tokens.css) */
export function currentTheme(s = useSettings.getState()): ThemeColors | null {
  if (s.themeId === 'custom') return s.themeCustom;
  if (s.themeId === DEFAULT_THEME) return null;
  return presetById(s.themeId) ?? null;
}

let written: string[] = [];

export function applyTheme(t: ThemeColors | null, root = document.documentElement) {
  for (const k of written) root.style.removeProperty(k);
  written = [];
  const base = t ?? presetById(DEFAULT_THEME)!;
  const dark = luminance(base.bg) < 0.25;
  root.style.colorScheme = dark ? 'dark' : 'light';
  root.dataset.theme = t ? (dark ? 'custom-dark' : 'custom-light') : DEFAULT_THEME;
  const p = t ? palette(t) : null;
  if (p) {
    for (const [k, v] of Object.entries(p)) {
      root.style.setProperty(k, v);
      written.push(k);
    }
  }
  // botões nativos da janela (Windows) acompanham a barra de título
  window.eloDesktop?.themeColors?.({ bar: p ? p['--ink-0'] : '#0c0c0b', symbol: p ? p['--paper-2'] : '#bfbcb4' });
  // e, no celular, a barra do sistema
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', p ? p['--ink-0'] : '#0c0c0b');
  window.dispatchEvent(new CustomEvent('sintonia:theme'));
}

/** lê uma variável de cor já resolvida (para o 3D e outros canvas) */
export function themeColor(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return isHex(v) ? v : fallback;
}

/**
 * Aplica o tema agora e sempre que ele mudar. `otherWindows`: a sobreposição
 * no jogo é outra janela; ela relê as configurações quando a principal salva.
 */
export function startTheme({ otherWindows = false } = {}) {
  let last = '';
  const run = () => {
    const t = currentTheme();
    const key = JSON.stringify(t);
    if (key === last) return;
    last = key;
    applyTheme(t);
  };
  run();
  useSettings.subscribe(run);
  if (otherWindows) {
    window.addEventListener('storage', (e) => {
      if (e.key === 'elo:settings') void useSettings.persist.rehydrate();
    });
  }
}
