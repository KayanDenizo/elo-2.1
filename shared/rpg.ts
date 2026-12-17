// ============================================================================
// Modo RPG — o que o app e o servidor leem igual.
//
// O mestre liga o modo num servidor e monta o MODELO de ficha: as barras
// (Vida, Energia…), os atributos, as perícias, as ações que todo mundo tem e
// quanto cada uma gasta. Cada ficha segue o modelo e ainda pode ter ações
// próprias (poderes, magias). Usar uma ação rola os dados e já desconta o
// custo da barra.
//
// Quem sorteia é sempre o servidor. Aqui fica a leitura da fórmula
// ("1d20+{FOR}+2", "{ATR}d20kh1"), a conta com os dados já sorteados e o
// texto do resultado.
// ============================================================================
import type { ID } from './protocol.ts';

export const RPG = {
  titleMax: 60,
  nameMax: 40,
  shortMax: 4,
  formulaMax: 80,
  noteMax: 4000,
  actionNoteMax: 600,
  /** campos de texto do topo da ficha (idade, classe, origem…) */
  info: 10,
  infoMax: 60,
  bars: 6,
  stats: 10,
  skills: 40,
  actions: 30,
  conditions: 12,
  conditionMax: 24,
  costs: 3,
  barMax: 9999,
  statMin: -99,
  statMax: 99,
  sheetsPerServer: 120,
  /** fichas que um jogador (que não é mestre) cria para si */
  sheetsPerPlayer: 3,
  scenes: 20,
  tokens: 80,
  /** personagens guardados na biblioteca do mestre */
  cast: 120,
  tokenSizeMax: 4,
  cellMin: 24,
  cellMax: 400,
  /** colunas e linhas da grade, no máximo */
  gridMax: 120,
  dice: 60,
  sides: 1000,
  terms: 12,
  mod: 999,
  labelMax: 120,
} as const;

// ------------------------------------------------------------------ tipos --
export type BarRest = 'full' | 'half' | 'none';

/** Uma barra que sobe e desce: Vida, Energia, Sanidade… */
export interface RpgBar {
  id: string;
  name: string;
  color: string;
  /** o máximo de uma ficha nova */
  max: number;
  /** o que o descanso faz com ela */
  rest: BarRest;
}

export interface RpgStat {
  id: string;
  name: string;
  /** a sigla que vai nas fórmulas: FOR, AGI… */
  short: string;
  /** o valor de uma ficha nova */
  value: number;
}

export interface RpgSkill {
  id: string;
  name: string;
  /** o atributo que entra no teste (null = só o bônus) */
  stat: string | null;
}

export interface RpgCost {
  bar: string;
  amount: number;
}

/** Um campo de texto do topo da ficha: Idade, Classe, Origem… */
export interface RpgInfo {
  id: string;
  name: string;
}

export interface RpgAction {
  id: string;
  name: string;
  /** a fórmula: "1d20+{FOR}+2". Vazia = a ação só gasta, sem rolar nada */
  roll: string;
  costs: RpgCost[];
  note: string;
}

/** O modelo de ficha do servidor, que o mestre monta. */
export interface RpgTemplate {
  name: string;
  /** como se rola um teste de atributo ou perícia: {ATR} = atributo, {BON} = bônus da perícia */
  test: string;
  bars: RpgBar[];
  stats: RpgStat[];
  skills: RpgSkill[];
  /** ações que toda ficha tem */
  actions: RpgAction[];
  /** campos de texto do topo (modelos antigos não têm) */
  info?: RpgInfo[];
}

/** O modo RPG de um servidor. Desligar guarda tudo para quando ligar de novo. */
export interface RpgConfig {
  on: boolean;
  /** nome da campanha: aparece na abertura e no alto da lista de canais */
  title: string;
  template: RpgTemplate;
  /** canal onde caem as rolagens feitas na mesa e nas fichas (null = o primeiro canal de texto) */
  rolls: ID | null;
  /** a cena da mesa que os jogadores veem */
  scene: ID | null;
  /** quando ligou ou desligou pela última vez */
  at: number;
}

export interface RpgImage {
  id: ID;
  url: string;
}

export interface RpgSheet {
  id: ID;
  serverId: ID;
  /** o jogador dono (null = personagem do mestre) */
  ownerId: ID | null;
  name: string;
  color: string;
  portrait: RpgImage | null;
  /** só o mestre (e o dono) veem */
  hidden: boolean;
  /** travada: o dono só usa as ações; mudar números é com o mestre */
  locked: boolean;
  bars: Record<string, { cur: number; max: number }>;
  stats: Record<string, number>;
  /** bônus de cada perícia */
  skills: Record<string, number>;
  /** ações próprias (poderes, magias), além das do modelo */
  actions: RpgAction[];
  conditions: string[];
  notes: string;
  /** o que está escrito em cada campo de texto do modelo (fichas antigas não têm) */
  info?: Record<string, string>;
  createdAt: number;
  updatedAt: number;
}

/** Uma peça na mesa. Posição em casas da grade (o canto de cima, à esquerda). */
export interface RpgToken {
  id: ID;
  /** ficha ligada: o nome, a foto e a barra vêm dela */
  sheetId: ID | null;
  name: string;
  color: string;
  x: number;
  y: number;
  size: number;
  hidden: boolean;
  /** a imagem da peça sem ficha (peças antigas não têm) */
  image?: RpgImage | null;
  /** veio deste personagem da biblioteca */
  castId?: ID | null;
}

/**
 * Um personagem da biblioteca do mestre (como os "Characters" do Owlbear): a
 * imagem fica guardada e vira peça em qualquer cena. Só o mestre vê a lista.
 */
export interface RpgCast {
  id: ID;
  name: string;
  image: RpgImage & { width: number; height: number };
  color: string;
  /** tamanho da peça, em casas */
  size: number;
}

export interface RpgScene {
  id: ID;
  serverId: ID;
  name: string;
  map: (RpgImage & { width: number; height: number }) | null;
  /** cell: tamanho da casa em pixels do mapa; cols × rows: o tamanho da mesa */
  grid: { cell: number; cols: number; rows: number; show: boolean };
  /** névoa: as casas abertas, em bits (linha por linha), em base64 */
  fog: { on: boolean; open: string };
  tokens: RpgToken[];
  position: number;
  updatedAt: number;
}

/** Um grupo de dados de uma rolagem: "2d20kh1" → 2 dados, fica o maior. */
export interface RpgDiceGroup {
  sign: 1 | -1;
  count: number;
  sides: number;
  keep: { hi: boolean; n: number } | null;
  rolls: number[];
  kept: boolean[];
}

/** O resultado guardado na mensagem (o texto dela diz a mesma coisa). */
export interface RpgRoll {
  kind: 'rpg';
  /** a fórmula como ficou: "1d20+FOR+2" */
  ask: string;
  /** o que é: "ataque no zumbi", o nome da ação ou da perícia */
  label: string;
  /** o personagem que rolou */
  who: string | null;
  color: string | null;
  groups: RpgDiceGroup[];
  mods: { label: string; value: number }[];
  total: number;
  /** o dado tirou o máximo ou o mínimo */
  crit: 'hi' | 'lo' | null;
  /** o que a ação gastou e quanto sobrou */
  spent: { name: string; color: string; amount: number; left: number }[];
}

// --------------------------------------------------------- modelo padrão --
export const BAR_COLORS = ['#d6454e', '#e2b145', '#8f7cf0', '#4fb0d8', '#6cc46a', '#e0874a', '#d277b8', '#bcb4a4'];

/**
 * O modelo do RPG Energia, igual à ficha do Canva: seis atributos no círculo,
 * as perícias agrupadas pelo atributo, Vida, Energia vital e Estamina, e o
 * topo com origem, classe, elemento e patente. O mestre muda tudo depois.
 */
export const DEFAULT_TEMPLATE: RpgTemplate = {
  name: 'Energia',
  test: '1d20+{ATR}+{BON}',
  bars: [
    { id: 'vida', name: 'Vida', color: '#d6454e', max: 100, rest: 'half' },
    { id: 'energia', name: 'Energia vital', color: '#e2b145', max: 100, rest: 'full' },
    { id: 'estamina', name: 'Estamina', color: '#6cc46a', max: 50, rest: 'full' },
  ],
  stats: [
    { id: 'for', name: 'Força', short: 'FOR', value: 1 },
    { id: 'agi', name: 'Agilidade', short: 'AGI', value: 1 },
    { id: 'int', name: 'Intelecto', short: 'INT', value: 1 },
    { id: 'pre', name: 'Presença', short: 'PRE', value: 1 },
    { id: 'res', name: 'Resistência', short: 'RES', value: 1 },
    { id: 'ener', name: 'Energia vital', short: 'ENER', value: 1 },
  ],
  skills: [
    ...skillGroup('for', ['Luta', 'Atletismo', 'Força bruta']),
    ...skillGroup('ener', ['Potência', 'Resistência vital', 'Alcance', 'Vitalidade', 'Pureza']),
    ...skillGroup('pre', ['Adestramento', 'Diplomacia', 'Enganação', 'Intimidação', 'Intuição', 'Percepção', 'Religião', 'Vontade', 'Medo']),
    ...skillGroup('res', ['Fortitude', 'Mental', 'Astúcia']),
    ...skillGroup('int', ['Atualidades', 'Ciências', 'Investigação', 'Medicina', 'Escrita', 'Sobrevivência', 'Tática/BQI', 'Tecnologia', 'Pontaria']),
    ...skillGroup('agi', ['Acrobacia', 'Furtividade', 'Iniciativa', 'Reflexo', 'Pilotagem']),
  ],
  actions: [],
  info: [
    { id: 'jogador', name: 'Jogador' },
    { id: 'idade', name: 'Idade' },
    { id: 'altura', name: 'Altura' },
    { id: 'origem', name: 'Origem' },
    { id: 'classe', name: 'Classe' },
    { id: 'elemento', name: 'Elemento' },
    { id: 'patente', name: 'Pontos de patente' },
  ],
};

function skillGroup(stat: string, names: string[]): RpgSkill[] {
  // (o fold() fica mais embaixo e ainda não existe quando este modelo é montado)
  const id = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return names.map((name) => ({ id: id(name), name, stat }));
}

export function defaultConfig(now = Date.now()): RpgConfig {
  return { on: false, title: '', template: structuredClone(DEFAULT_TEMPLATE), rolls: null, scene: null, at: now };
}

// ---------------------------------------------------------------- fichas --
/** A barra da ficha, mesmo que o modelo tenha ganhado a barra depois. */
export function barOf(sheet: Pick<RpgSheet, 'bars'>, bar: RpgBar) {
  return sheet.bars[bar.id] ?? { cur: bar.max, max: bar.max };
}

export const statOf = (sheet: Pick<RpgSheet, 'stats'>, stat: RpgStat) => sheet.stats[stat.id] ?? stat.value;
export const skillOf = (sheet: Pick<RpgSheet, 'skills'>, skill: RpgSkill) => sheet.skills[skill.id] ?? 0;

/** Números de uma ficha nova, pelo modelo. */
export function freshNumbers(t: RpgTemplate): Pick<RpgSheet, 'bars' | 'stats' | 'skills'> {
  return {
    bars: Object.fromEntries(t.bars.map((b) => [b.id, { cur: b.max, max: b.max }])),
    stats: Object.fromEntries(t.stats.map((s) => [s.id, s.value])),
    skills: Object.fromEntries(t.skills.map((s) => [s.id, 0])),
  };
}

/** Todas as ações da ficha: as do modelo e as dela. */
export const actionsOf = (t: RpgTemplate, sheet: Pick<RpgSheet, 'actions'>) => [...t.actions, ...sheet.actions];

/** O descanso: cada barra volta como o modelo manda. */
export function restBars(t: RpgTemplate, sheet: Pick<RpgSheet, 'bars'>): RpgSheet['bars'] {
  const out = { ...sheet.bars };
  for (const b of t.bars) {
    const cur = barOf(sheet, b);
    if (b.rest === 'full') out[b.id] = { ...cur, cur: cur.max };
    else if (b.rest === 'half') out[b.id] = { ...cur, cur: Math.min(cur.max, cur.cur + Math.ceil(cur.max / 2)) };
  }
  return out;
}

/** "Força" e "força" e "forca" são o mesmo nome. */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Lê um nome da fórmula: sigla ou nome do atributo, nome da perícia (com o atributo somado não). */
export function sheetLookup(t: RpgTemplate, sheet: Pick<RpgSheet, 'stats' | 'skills'> | null, extra: Record<string, number> = {}) {
  const map = new Map<string, number>();
  for (const [k, v] of Object.entries(extra)) map.set(fold(k), v);
  if (sheet) {
    for (const s of t.stats) {
      map.set(fold(s.short), statOf(sheet, s));
      if (!map.has(fold(s.name))) map.set(fold(s.name), statOf(sheet, s));
    }
    for (const s of t.skills) if (!map.has(fold(s.name))) map.set(fold(s.name), skillOf(sheet, s));
  }
  return (name: string) => map.get(fold(name));
}

// ---------------------------------------------------------------- névoa --
export function fogBits(open: string, cells: number): Uint8Array {
  const out = new Uint8Array(Math.ceil(cells / 8));
  if (open) out.set(fromBase64(open).subarray(0, out.length));
  return out;
}

export const fogEncode = (bits: Uint8Array) => toBase64(bits);

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toBase64(bytes: Uint8Array) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (i + 1 < bytes.length ? B64[(n >> 6) & 63]! : '=') + (i + 2 < bytes.length ? B64[n & 63]! : '=');
  }
  return out;
}
function fromBase64(s: string) {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64.indexOf(clean[i]!) << 18) | (B64.indexOf(clean[i + 1] ?? 'A') << 12) | ((B64.indexOf(clean[i + 2] ?? 'A') & 63) << 6) | (B64.indexOf(clean[i + 3] ?? 'A') & 63);
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

// -------------------------------------------------------------- fórmulas --
export type Term =
  | { kind: 'dice'; sign: 1 | -1; count: number | string; sides: number; keep: { hi: boolean; n: number } | null }
  | { kind: 'num'; sign: 1 | -1; value: number }
  | { kind: 'var'; sign: 1 | -1; name: string };

const DICE_RE = /^(\d{1,3}|\{[^{}]{1,30}\})?d(\d{1,4})(?:k([hl])(\d{1,2})?)?$/i;
const NAME_RE = /^[\p{L}_][\p{L}\d_]{0,29}$/u;

function readTerm(raw: string, sign: 1 | -1): Term | null {
  const t = raw.trim();
  const d = DICE_RE.exec(t);
  if (d) {
    const c = d[1];
    const count = c === undefined ? 1 : c.startsWith('{') ? c.slice(1, -1).trim() : Number(c);
    return { kind: 'dice', sign, count, sides: Number(d[2]), keep: d[3] ? { hi: d[3].toLowerCase() === 'h', n: Number(d[4] ?? 1) } : null };
  }
  if (/^\d{1,4}$/.test(t)) return { kind: 'num', sign, value: Number(t) };
  if (/^\{[^{}]{1,30}\}$/.test(t)) return { kind: 'var', sign, name: t.slice(1, -1).trim() };
  if (NAME_RE.test(t)) return { kind: 'var', sign, name: t };
  return null;
}

/** "1d20+{FOR}+2" → os termos. null = não deu para entender. */
export function parseFormula(text: string): Term[] | null {
  const src = text.trim();
  if (!src || src.length > RPG.formulaMax) return null;
  const terms: Term[] = [];
  // separa por + e − fora das chaves
  let sign: 1 | -1 = 1;
  let buf = '';
  let depth = 0;
  const flush = () => {
    if (!buf.trim()) return false;
    const term = readTerm(buf, sign);
    if (!term) return null;
    terms.push(term);
    buf = '';
    return true;
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (ch === '{') depth++;
    if (ch === '}') depth--;
    if (depth === 0 && (ch === '+' || ch === '-' || ch === '−')) {
      if (buf.trim()) {
        if (flush() === null) return null;
      } else if (terms.length) return null; // "++"
      sign = ch === '+' ? 1 : -1;
      continue;
    }
    buf += ch;
  }
  if (!buf.trim() || flush() === null) return null;
  return terms.length && terms.length <= RPG.terms ? terms : null;
}

/** A fórmula de volta em texto, do jeito que aparece no resultado. */
export function formulaText(terms: Term[]) {
  return terms
    .map((t, i) => {
      const s = t.sign < 0 ? '−' : i ? '+' : '';
      if (t.kind === 'num') return `${s}${t.value}`;
      if (t.kind === 'var') return `${s}${t.name.toUpperCase()}`;
      const c = typeof t.count === 'string' ? `{${t.count.toUpperCase()}}` : t.count === 1 ? '1' : String(t.count);
      return `${s}${c}d${t.sides}${t.keep ? `k${t.keep.hi ? 'h' : 'l'}${t.keep.n}` : ''}`;
    })
    .join('');
}

/** Os termos com os nomes trocados pelos números da ficha. */
export interface RollPlan {
  ask: string;
  dice: { sign: 1 | -1; count: number; sides: number; keep: { hi: boolean; n: number } | null }[];
  mods: { label: string; value: number }[];
}

/** Troca os nomes pelos números. Erro em texto quando falta algo. */
export function planRoll(terms: Term[], lookup: (name: string) => number | undefined): RollPlan | string {
  const dice: RollPlan['dice'] = [];
  const mods: RollPlan['mods'] = [];
  let total = 0;
  for (const t of terms) {
    if (t.kind === 'dice') {
      let count: number;
      if (typeof t.count === 'string') {
        const v = lookup(t.count);
        if (v === undefined) return `Não achei "${t.count}" na ficha.`;
        count = Math.max(1, Math.round(v));
      } else count = t.count;
      if (t.sides < 2 || t.sides > RPG.sides) return `Dado de ${t.sides} lados não existe aqui (vai de 2 a ${RPG.sides}).`;
      if (count < 1) return 'Precisa de pelo menos um dado.';
      total += count;
      const keep = t.keep ? { hi: t.keep.hi, n: Math.max(1, Math.min(count, t.keep.n)) } : null;
      dice.push({ sign: t.sign, count, sides: t.sides, keep });
    } else if (t.kind === 'num') {
      mods.push({ label: '', value: t.sign * t.value });
    } else {
      const v = lookup(t.name);
      if (v === undefined) return `Não achei "${t.name}" na ficha.`;
      mods.push({ label: t.name.toUpperCase(), value: t.sign * v });
    }
  }
  if (total > RPG.dice) return `No máximo ${RPG.dice} dados de uma vez.`;
  if (mods.some((m) => Math.abs(m.value) > RPG.mod)) return 'Número grande demais.';
  // na fórmula do resultado, o número de dados já aparece trocado: {ATR}d20 → 2d20
  let d = 0;
  const shown = terms.map((t) => (t.kind === 'dice' ? { ...t, count: dice[d++]!.count } : t));
  return { ask: formulaText(shown), dice, mods };
}

/** Rola o plano. `rand(n)` devolve de 1 a n (no servidor, o sorteio seguro). */
export function rollPlan(plan: RollPlan, rand: (sides: number) => number): Pick<RpgRoll, 'ask' | 'groups' | 'mods' | 'total' | 'crit'> {
  const groups: RpgDiceGroup[] = plan.dice.map((d) => {
    const rolls = Array.from({ length: d.count }, () => rand(d.sides));
    const kept = rolls.map(() => !d.keep);
    if (d.keep) {
      const order = rolls.map((v, i) => [v, i] as const).sort((a, b) => (d.keep!.hi ? b[0] - a[0] : a[0] - b[0]) || a[1] - b[1]);
      for (const [, i] of order.slice(0, d.keep.n)) kept[i] = true;
    }
    return { sign: d.sign, count: d.count, sides: d.sides, keep: d.keep, rolls, kept };
  });
  const total = groups.reduce((sum, g) => sum + g.sign * g.rolls.reduce((a, v, i) => a + (g.kept[i] ? v : 0), 0), 0) + plan.mods.reduce((a, m) => a + m.value, 0);
  // crítico: o primeiro grupo, quando fica um dado só
  const first = groups.find((g) => g.sign > 0);
  const lone = first && first.kept.filter(Boolean).length === 1 ? first.rolls[first.kept.indexOf(true)]! : null;
  const crit = first && lone !== null && first.sides >= 4 ? (lone === first.sides ? 'hi' : lone === 1 ? 'lo' : null) : null;
  return { ask: plan.ask, groups, mods: plan.mods, total, crit };
}

// -------------------------------------------------------- dado no chat --
const CHAT_DICE = /^(\d{1,3})?d(\d{1,4})(?:k[hl]\d{0,2})?(?=$|[\s+\-−])/i;
const CHAT_NEXT = /^\s*([+\-−])\s*((?:\d{1,3})?d\d{1,4}(?:k[hl]\d{0,2})?|\d{1,4}|\{[^{}]{1,30}\}|[\p{L}_][\p{L}\d_]{0,29})(?=$|[\s+\-−])/iu;

/**
 * Mensagem que COMEÇA com um dado ("d20", "2d6+3", "1d20+FOR ataque") vira
 * rolagem. Nomes depois do dado só contam se a ficha tiver (FOR, Luta…); o
 * que sobrar é o rótulo. null = mensagem comum.
 */
export function readChatDice(text: string, known: (name: string) => boolean): { formula: string; label: string } | null {
  const src = text.trim();
  const first = CHAT_DICE.exec(src);
  if (!first) return null;
  let formula = first[0];
  let rest = src.slice(first[0].length);
  for (let i = 0; i < RPG.terms; i++) {
    const m = CHAT_NEXT.exec(rest);
    if (!m) break;
    const term = m[2]!;
    const isName = !/^\d/.test(term) && !/^d\d/i.test(term);
    if (isName && !known(term.replace(/^\{|\}$/g, ''))) break;
    formula += (m[1] === '+' ? '+' : '-') + term;
    rest = rest.slice(m[0].length);
  }
  const label = rest.trim();
  if (label.length > RPG.labelMax || label.includes('\n')) return null;
  return parseFormula(formula) ? { formula, label } : null;
}

// ----------------------------------------------------------- resultado --
/** O resultado em texto: notificação, resposta, busca e versão antiga do app. */
export function rpgRollText(r: RpgRoll): string {
  const head = [r.who, r.label].filter(Boolean).join(' · ');
  const spent = r.spent.map((s) => ` · −${s.amount} ${s.name}`).join('');
  // ação que só gasta, sem dado
  if (!r.ask) return `✦ ${r.who ?? 'Alguém'} usou ${r.label || 'uma ação'}${spent}`;
  const crit = r.crit === 'hi' ? ' · crítico!' : r.crit === 'lo' ? ' · falha crítica' : '';
  return `🎲 ${head ? `${head}: ` : ''}${r.total} (${r.ask})${crit}${spent}`;
}

/** "13 + 2 + 3" — a conta por extenso, para quem quer conferir. */
export function rollMath(r: Pick<RpgRoll, 'groups' | 'mods'>) {
  const parts: string[] = [];
  for (const g of r.groups) {
    const kept = g.rolls.filter((_, i) => g.kept[i]);
    const sum = kept.reduce((a, b) => a + b, 0);
    parts.push(`${parts.length ? (g.sign < 0 ? '− ' : '+ ') : g.sign < 0 ? '−' : ''}${sum}`);
  }
  for (const m of r.mods) parts.push(`${m.value < 0 ? '−' : '+'} ${Math.abs(m.value)}${m.label ? ` ${m.label}` : ''}`);
  return parts.join(' ');
}

/** Cor de texto legível em cima de uma cor de barra ou de personagem. */
export function inkOn(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#111';
  const n = parseInt(m[1]!, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.32 ? '#14100c' : '#f4ede2';
}
