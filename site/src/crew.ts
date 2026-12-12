// ============================================================================
// A turma da call: Bia, Téo e Duda (de mentira) e você. Eles conversam o
// tempo todo, e a conversa vai para onde a pessoa estiver olhando: para os
// cartões da call ou para a mini-sobreposição no canto (igual à do app).
// Também reagem ao que a pessoa faz na página (as pegadinhas).
// ============================================================================

export type FriendId = 'bia' | 'teo' | 'duda';
export type Who = FriendId | 'voce';

export interface Friend {
  id: Who;
  name: string;
  color: string;
}

export const PEOPLE: Record<Who, Friend> = {
  bia: { id: 'bia', name: 'Bia', color: '#ff7a86' },
  teo: { id: 'teo', name: 'Téo', color: '#45d4c8' },
  duda: { id: 'duda', name: 'Duda', color: '#ffb020' },
  voce: { id: 'voce', name: 'Você', color: '#8be04e' },
};

export interface Line {
  who: FriendId;
  text: string;
  /** algo que acontece junto com a fala (ex.: mudar o volume, cair a ligação) */
  act?: string;
}

type SayListener = (who: FriendId, text: string, ms: number) => void;
type ActListener = (act: string) => void;

const sayers = new Set<SayListener>();
const actors = new Set<ActListener>();
const speakingUntil: Record<FriendId, number> = { bia: 0, teo: 0, duda: 0 };
const silenced = new Set<FriendId>();
const used = new Set<string>();
let lastReaction = 0;
let busyUntil = 0;

export const crew = {
  onSay(f: SayListener) {
    sayers.add(f);
  },
  onAct(f: ActListener) {
    actors.add(f);
  },
  say(who: FriendId, text: string) {
    const ms = Math.max(1900, text.length * 62);
    const now = performance.now();
    speakingUntil[who] = now + ms;
    busyUntil = now + ms;
    for (const f of sayers) f(who, text, ms);
  },
  act(a: string) {
    for (const f of actors) f(a);
  },
  /** a pegadinha só acontece uma vez (ou de novo depois de `again` ms) */
  react(key: string, who: FriendId, text: string, again = 0) {
    const now = performance.now();
    if (used.has(key) && !again) return;
    if (again && used.has(key) && now - (reactedAt.get(key) ?? 0) < again) return;
    if (now - lastReaction < 4500) return;
    used.add(key);
    reactedAt.set(key, now);
    lastReaction = now;
    // a reação fura a fila do roteiro
    crew.say(who, text);
  },
  /** 0..1, envelope de fala de cada um (para barrinhas e para o chão 3D) */
  level(who: FriendId, t = performance.now()) {
    if (silenced.has(who)) return 0;
    const left = speakingUntil[who] - t;
    if (left <= 0) return 0;
    const s = t / 1000;
    const syll = 0.5 + 0.5 * Math.sin(s * 17 + who.length) * Math.sin(s * 5.3 + who.length * 2);
    return Math.min(1, 0.25 + syll * 0.7) * Math.min(1, left / 250);
  },
  isBusy() {
    return performance.now() < busyUntil;
  },
  silence(who: FriendId, on: boolean) {
    if (on) silenced.add(who);
    else silenced.delete(who);
  },
  isSilenced(who: FriendId) {
    return silenced.has(who);
  },
};
const reactedAt = new Map<string, number>();

// ------------------------------------------------------------------ roteiro
const SCRIPT: Line[] = [
  { who: 'bia', text: 'Téo, que jogo é esse?' },
  { who: 'teo', text: 'Breakout raiz. Tô transmitindo em 1080p60.' },
  { who: 'duda', text: 'E a gente ouve só o jogo. Nem a minha voz volta pra mim.' },
  { who: 'bia', text: 'Téo, fala mais alto.' },
  { who: 'bia', text: 'Pronto, aumentei você pra 180%.', act: 'teo-180' },
  { who: 'teo', text: 'Agora eu tô gritando pra ninguém.' },
  { who: 'duda', text: 'Pera, minha internet…', act: 'duda-drop' },
  { who: 'duda', text: 'Caiu e voltou sozinho. Nem precisei sair da sala.' },
  { who: 'duda', text: 'Quem topa pedra, papel e tesoura? Melhor de 3.', act: 'duda-challenge' },
  { who: 'bia', text: 'Contigo não, você rouba.' },
  { who: 'duda', text: 'Não tem como. O servidor é o juiz.' },
  { who: 'teo', text: 'Quem é esse que entrou calado aí?', act: 'notice-you' },
  { who: 'bia', text: matchMedia('(pointer: coarse)').matches ? 'Toca nos meus três pontinhos, vai.' : 'Clica com o botão direito em mim, vai.' },
  { who: 'teo', text: 'Alguém põe música na rádio?' },
  { who: 'bia', text: 'Já pus. Eu sou a DJ hoje, aceitem.' },
];

let idx = 0;
let paused = false;
let timer = 0;

function tick() {
  clearTimeout(timer);
  if (paused || document.hidden) {
    timer = window.setTimeout(tick, 1500);
    return;
  }
  if (crew.isBusy()) {
    timer = window.setTimeout(tick, 600);
    return;
  }
  const line = SCRIPT[idx % SCRIPT.length];
  idx++;
  if (line.act) crew.act(line.act);
  crew.say(line.who, line.text);
  const loopPause = idx % SCRIPT.length === 0 ? 14000 : 0;
  timer = window.setTimeout(tick, Math.max(1900, line.text.length * 62) + 1100 + Math.random() * 900 + loopPause);
}

export function startScript() {
  timer = window.setTimeout(tick, 2600);
}

export function pauseScript(on: boolean) {
  paused = on;
}

// ------------------------------------------------------------------ pegadinhas da página
export function watchVisitor() {
  // sumiu e voltou: o título da aba chama de volta
  const title = document.title;
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = performance.now();
      document.title = 'Volta, a call continua aqui';
    } else {
      document.title = title;
      if (performance.now() - hiddenAt > 4000) crew.react('back', 'teo', 'Voltou! Achei que a sua internet tinha caído.', 60000);
    }
  });

  // parado demais
  let idle = 0;
  const poke = () => {
    clearTimeout(idle);
    idle = window.setTimeout(() => {
      const lines: [FriendId, string][] = [
        ['bia', 'Caiu?'],
        ['duda', 'Tá aí ainda? Pisca duas vezes.'],
        ['teo', 'Acho que dormiu na call.'],
      ];
      const [who, text] = lines[Math.floor(Math.random() * lines.length)];
      crew.react('idle', who, text, 45000);
    }, 28000);
  };
  for (const ev of ['pointermove', 'keydown', 'scroll', 'touchstart']) window.addEventListener(ev, poke, { passive: true });
  poke();
}
