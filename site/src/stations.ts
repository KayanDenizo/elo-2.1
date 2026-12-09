// As estações do dial. A principal é a Sintonia (103.6, de "3.6"); as outras
// são piadas que, sem querer querendo, explicam uma coisa do app cada.

export const FMIN = 87.5;
export const FMAX = 108;

export type StationSound = 'main' | 'echo' | 'crunch' | 'modem' | 'whisper' | 'judge';

export interface Station {
  f: number;
  name: string;
  /** o que "toca" na estação */
  on: string;
  /** o que ela quer dizer da Sintonia */
  line: string;
  sound: StationSound;
  main?: boolean;
}

export const STATIONS: Station[] = [
  {
    f: 89.1,
    name: 'Rádio Eco',
    on: '…eco …eco …eco',
    line: 'Aqui não tem disso: quem transmite o jogo manda só o som do jogo, e a sua voz não volta pra você.',
    sound: 'echo',
  },
  {
    f: 92.3,
    name: 'Microfone Aberto FM',
    on: 'crec crec crec (alguém comendo)',
    line: 'O mute da Sintonia faz clique de botão de rádio, com um chiadinho. Usa sem dó.',
    sound: 'crunch',
  },
  {
    f: 95.7,
    name: 'Rádio Conectando',
    on: 'conectando… conectando…',
    line: 'Se a ligação de alguém empaca, o app percebe e refaz sozinho em poucos segundos.',
    sound: 'modem',
  },
  {
    f: 98.5,
    name: 'Rádio Cochicho',
    on: '(alguém falando baixinho)',
    line: 'Botão direito na pessoa e aumenta só a voz dela, até 200%.',
    sound: 'whisper',
  },
  {
    f: 103.6,
    name: 'Sintonia',
    on: '',
    line: 'Estação certa. Voz, chat e rádio da sala pra sua turma, e transmissão de jogo sem eco.',
    sound: 'main',
    main: true,
  },
  {
    f: 106.1,
    name: 'Rádio Juiz',
    on: 'pedra… papel… tesoura!',
    line: 'Pedra, papel e tesoura na call. O servidor só mostra as jogadas quando as duas chegam, então ninguém rouba.',
    sound: 'judge',
  },
];

export const MAIN = STATIONS.find((s) => s.main)!;

/** estação mais perto e a distância até ela (MHz) */
export function nearest(f: number) {
  let best = STATIONS[0];
  for (const s of STATIONS) if (Math.abs(s.f - f) < Math.abs(best.f - f)) best = s;
  return { station: best, dist: Math.abs(best.f - f) };
}

/** 0 = sintonizado em cheio, 1 = só chiado */
export function detuneFor(dist: number) {
  const x = Math.min(1, Math.max(0, (dist - 0.12) / 0.55));
  return x * x * (3 - 2 * x);
}
