// ============================================================================
// O conteúdo da Academia de xadrez (o modo secreto de quem tem o cargo
// "xadrez"): aulas do iniciante ao avançado, aberturas para estudar e
// decorar, e exercícios. Só dados; quem mostra é src/components/academy.
//
// Lances escritos em notação inglesa (Nf3, Bb5, O-O), como nos livros; o app
// mostra em português. Tudo aqui é conferido em server/test/academy.test.ts
// (posição válida, lance que existe, mate que é mate) e foi passado no
// Stockfish antes de entrar.
// ============================================================================
import { fromSan, inCheck, legalMoves, makeMove, outcome, parseFen, playSan, pseudoMoves, START_FEN, type Move, type Position } from './chess.ts';

export type AcademyLevel = 'iniciante' | 'intermediario' | 'avancado';
export const LEVELS: { id: AcademyLevel; label: string; about: string }[] = [
  { id: 'iniciante', label: 'Iniciante', about: 'Como as peças andam, xeque, mate e os lances especiais.' },
  { id: 'intermediario', label: 'Intermediário', about: 'Princípios de abertura, táticas e os mates básicos.' },
  { id: 'avancado', label: 'Avançado', about: 'Finais, combinações e como pensar um lance.' },
];

/** O que a pessoa tem que fazer no passo. */
export type Task =
  /** só ler (e olhar o tabuleiro) */
  | { kind: 'read' }
  /** pegar as estrelas com as próprias peças (o outro lado não joga) */
  | { kind: 'stars'; stars: string[]; max: number }
  /** capturar todas as peças do outro lado, que ficam paradas */
  | { kind: 'clear'; max: number }
  /** um destes lances */
  | { kind: 'move'; accept: string[]; tryAgain?: string }
  /** uma sequência: o seu lance, a resposta, o seu lance… */
  | { kind: 'line'; moves: string[] }
  /** qualquer lance que dê mate */
  | { kind: 'mate' }
  /** qualquer lance que dê xeque */
  | { kind: 'check' }
  /** qualquer lance (ex.: sair do xeque, que já é o único jeito de jogar) */
  | { kind: 'any' }
  /** jogar contra o Stockfish até conseguir */
  | { kind: 'play'; goal: 'mate' | 'promote'; max: number }
  /** achar um lance bom: o Stockfish confere (até meio peão pior que o melhor) */
  | { kind: 'best' };

export interface Step {
  text: string;
  /** posição (FEN) ou, no lugar, os lances desde o começo */
  fen?: string;
  line?: string;
  task: Task;
  /** setas para ajudar a enxergar ("e2e4") */
  arrows?: string[];
  /** casas em destaque */
  marks?: string[];
  /** o que aparece quando acerta */
  done?: string;
}

export interface Lesson {
  id: string;
  level: AcademyLevel;
  title: string;
  about: string;
  steps: Step[];
}

const EMPTY_W = (fen: string) => `${fen} w - - 0 1`;

export const LESSONS: Lesson[] = [
  // ------------------------------------------------------------ iniciante --
  {
    id: 'torre',
    level: 'iniciante',
    title: 'A torre',
    about: 'Linha reta, quantas casas quiser.',
    steps: [
      {
        text: 'A torre anda em linha reta: para a frente, para trás e para os lados, quantas casas quiser, desde que o caminho esteja livre. Leve a torre até a estrela.',
        fen: EMPTY_W('8/8/8/8/8/8/8/R7'),
        task: { kind: 'stars', stars: ['a6'], max: 1 },
      },
      {
        text: 'Agora pegue as três estrelas. Dá para fazer em três lances.',
        fen: EMPTY_W('8/8/8/8/8/8/8/R7'),
        task: { kind: 'stars', stars: ['a5', 'e5', 'e8'], max: 5 },
        done: 'Isso. A torre vale 5 peões: é forte nas colunas abertas.',
      },
    ],
  },
  {
    id: 'bispo',
    level: 'iniciante',
    title: 'O bispo',
    about: 'Na diagonal, sempre na mesma cor.',
    steps: [
      {
        text: 'O bispo anda na diagonal, quantas casas quiser. Ele nunca sai da cor em que começou: este aqui vai passar a vida nas casas escuras. Pegue as estrelas.',
        fen: EMPTY_W('8/8/8/8/8/8/8/2B5'),
        task: { kind: 'stars', stars: ['f4', 'h6', 'f8'], max: 5 },
        done: 'Cada lado tem dois bispos: um das casas claras e um das escuras.',
      },
    ],
  },
  {
    id: 'dama',
    level: 'iniciante',
    title: 'A dama',
    about: 'A torre e o bispo juntos.',
    steps: [
      {
        text: 'A dama junta a torre e o bispo: anda em linha reta e na diagonal, quantas casas quiser. É a peça mais forte do jogo. Pegue as estrelas.',
        fen: EMPTY_W('8/8/8/8/8/8/8/3Q4'),
        task: { kind: 'stars', stars: ['d5', 'g8', 'b3'], max: 5 },
        done: 'A dama vale 9 peões. Cuidado para não perder ela por nada.',
      },
    ],
  },
  {
    id: 'rei',
    level: 'iniciante',
    title: 'O rei',
    about: 'Uma casa para qualquer lado.',
    steps: [
      {
        text: 'O rei anda uma casa só, para qualquer lado. Ele é a peça mais importante: a partida acaba quando ele não tem mais como escapar. Pegue as estrelas.',
        fen: EMPTY_W('8/8/8/8/8/8/8/4K3'),
        task: { kind: 'stars', stars: ['e2', 'f3', 'g3', 'h4'], max: 6 },
      },
    ],
  },
  {
    id: 'cavalo',
    level: 'iniciante',
    title: 'O cavalo',
    about: 'Anda em L e pula por cima.',
    steps: [
      {
        text: 'O cavalo anda em L: duas casas para um lado e uma para o outro. Ele sempre cai numa casa de cor diferente da que saiu. Pegue as estrelas.',
        fen: EMPTY_W('8/8/8/8/8/8/8/1N6'),
        task: { kind: 'stars', stars: ['c3', 'd5', 'f6'], max: 5 },
      },
      {
        text: 'É a única peça que pula por cima das outras. Os peões estão no caminho? Não para ele.',
        fen: EMPTY_W('8/8/8/8/8/8/PPPPPPPP/1N4N1'),
        task: { kind: 'stars', stars: ['f3', 'e5', 'c4'], max: 5 },
        done: 'O cavalo vale 3 peões, como o bispo.',
      },
    ],
  },
  {
    id: 'peao',
    level: 'iniciante',
    title: 'O peão',
    about: 'Para a frente, captura na diagonal, vira dama.',
    steps: [
      {
        text: 'O peão só anda para a frente, uma casa. No primeiro lance dele, pode andar duas. Leve o peão até a estrela.',
        fen: EMPTY_W('8/8/8/8/8/8/4P3/8'),
        task: { kind: 'stars', stars: ['e6'], max: 3 },
      },
      {
        text: 'Para capturar, o peão vai na diagonal, uma casa para a frente. Capture as três peças pretas.',
        fen: EMPTY_W('8/4b3/3n4/4p3/3P4/8/8/8'),
        task: { kind: 'clear', max: 3 },
      },
      {
        text: 'Chegou do outro lado? O peão vira outra peça: dama, torre, bispo ou cavalo. Quase sempre, dama. Leve o peão até a estrela.',
        fen: EMPTY_W('8/4P3/8/8/8/8/8/8'),
        task: { kind: 'stars', stars: ['e8'], max: 1 },
        done: 'Isso é a promoção. Um peão que chega lá vale uma dama.',
      },
    ],
  },
  {
    id: 'capturar',
    level: 'iniciante',
    title: 'Capturar',
    about: 'Tirar as peças do outro lado.',
    steps: [
      {
        text: 'Capturar é ir para a casa de uma peça do outro lado: ela sai do jogo. Capture as três peças pretas com a torre.',
        fen: EMPTY_W('8/2p5/8/8/2p2p2/8/8/2R5'),
        task: { kind: 'clear', max: 5 },
      },
      {
        text: 'Com a dama: capture tudo.',
        fen: EMPTY_W('8/1n4b1/8/8/3r4/8/8/3Q4'),
        task: { kind: 'clear', max: 5 },
        done: 'Na partida de verdade, o outro lado responde: antes de capturar, veja se a peça está defendida.',
      },
    ],
  },
  {
    id: 'xeque',
    level: 'iniciante',
    title: 'Xeque',
    about: 'Atacar o rei, e os três jeitos de sair.',
    steps: [
      {
        text: 'Xeque é atacar o rei. Quem leva xeque precisa sair dele no lance seguinte. Dê um xeque no rei preto.',
        fen: '4k3/8/8/8/8/8/8/3QK3 w - - 0 1',
        task: { kind: 'check' },
      },
      {
        text: 'A torre preta está dando xeque no seu rei. Primeiro jeito de sair: fugir. Tire o rei da linha de ataque.',
        fen: '6k1/8/8/8/8/8/8/4K2r w - - 0 1',
        task: { kind: 'any' },
      },
      {
        text: 'Segundo jeito: bloquear. Ponha uma peça entre o rei e quem ataca.',
        fen: '6k1/8/8/8/8/8/4B3/4K2r w - - 0 1',
        task: { kind: 'move', accept: ['Bf1'], tryAgain: 'Isso também sai do xeque, mas aqui a ideia é bloquear com o bispo.' },
      },
      {
        text: 'Terceiro jeito: capturar quem dá o xeque.',
        fen: '6k1/8/8/8/8/6N1/8/4K2r w - - 0 1',
        task: { kind: 'move', accept: ['Nxh1'], tryAgain: 'O rei saiu do xeque, mas dava para capturar a torre com o cavalo.' },
        done: 'Fugir, bloquear ou capturar. Se nenhum dos três der certo, é xeque-mate.',
      },
    ],
  },
  {
    id: 'mate',
    level: 'iniciante',
    title: 'Xeque-mate',
    about: 'O rei em xeque e sem saída.',
    steps: [
      {
        text: 'Xeque-mate: o rei está em xeque e não tem como sair. Acabou a partida. Aqui o rei preto está preso atrás dos próprios peões. Dê o mate.',
        fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
        task: { kind: 'mate' },
        done: 'Esse é o mate do corredor: deixe sempre uma saída para o seu rei.',
      },
      {
        text: 'A dama, com a ajuda do rei, dá mate sozinha. Encontre o lance.',
        fen: '6k1/8/6K1/8/8/8/8/3Q4 w - - 0 1',
        task: { kind: 'mate' },
      },
      {
        text: 'Mate sufocado: o rei fica cercado pelas próprias peças, e o cavalo dá o golpe.',
        fen: '6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1',
        task: { kind: 'mate' },
      },
      {
        text: 'Agora de pretas. O rei branco está no canto: dê o mate.',
        fen: '8/8/8/8/8/6k1/5q2/7K b - - 0 1',
        task: { kind: 'mate' },
        done: 'Mate com a dama protegida pelo rei: um dos mais comuns.',
      },
    ],
  },
  {
    id: 'especiais',
    level: 'iniciante',
    title: 'Lances especiais',
    about: 'Roque, en passant e promoção.',
    steps: [
      {
        text: 'Roque: o rei anda duas casas para o lado da torre, e a torre pula para o outro lado dele. Só vale se nenhum dos dois se mexeu antes, se o caminho está livre e se o rei não está em xeque nem passa por casa atacada. Faça o roque pequeno: arraste o rei duas casas para a direita.',
        fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1',
        task: { kind: 'move', accept: ['O-O'], tryAgain: 'Quase. O roque pequeno é para o lado do rei: o rei vai para g1.' },
        arrows: ['e1g1', 'h1f1'],
      },
      {
        text: 'Também tem o roque grande, para o lado da dama: o rei vai duas casas para a esquerda.',
        fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1',
        task: { kind: 'move', accept: ['O-O-O'], tryAgain: 'Esse não. O rei vai para c1, e a torre de a1 pula para d1.' },
        arrows: ['e1c1', 'a1d1'],
      },
      {
        text: 'En passant: o peão preto andou duas casas e parou do lado do seu. Só neste lance, dá para capturar ele como se tivesse andado uma casa.',
        fen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1',
        task: { kind: 'move', accept: ['exd6'], tryAgain: 'Capture o peão de d5 indo para d6, na diagonal.' },
        arrows: ['e5d6'],
      },
      {
        text: 'Promoção: o peão que chega na última linha vira outra peça. Promova e dê xeque.',
        fen: '4k3/P7/8/8/8/8/8/4K3 w - - 0 1',
        task: { kind: 'move', accept: ['a8=Q', 'a8=R'], tryAgain: 'Promova para dama (ou torre): as duas dão xeque daí.' },
      },
    ],
  },
  {
    id: 'empate',
    level: 'iniciante',
    title: 'Empate',
    about: 'Afogamento e os outros jeitos de empatar.',
    steps: [
      {
        text: 'Afogamento: o rei não está em xeque, mas quem joga não tem nenhum lance que valha. É empate, mesmo com muita vantagem! Dê o mate sem afogar o rei preto.',
        fen: '7k/8/6K1/8/8/8/8/5Q2 w - - 0 1',
        task: { kind: 'mate' },
      },
      {
        text: 'Outros empates: só os reis no tabuleiro (ou rei com um cavalo ou um bispo, que não conseguem dar mate), a mesma posição três vezes, 50 lances seguidos sem captura nem lance de peão, ou quando os dois combinam.',
        fen: '8/8/3k4/8/8/4K3/8/8 w - - 0 1',
        task: { kind: 'read' },
      },
    ],
  },
  {
    id: 'valor',
    level: 'iniciante',
    title: 'Quanto vale cada peça',
    about: 'Trocar bem e não dar peça de graça.',
    steps: [
      {
        text: 'Mais ou menos: peão 1, cavalo 3, bispo 3, torre 5, dama 9. O rei não tem preço. O peão pode capturar o cavalo ou a torre. Qual vale mais?',
        fen: '4k3/8/8/2n1r3/3P4/8/8/4K3 w - - 0 1',
        task: { kind: 'move', accept: ['dxe5'], tryAgain: 'O cavalo vale 3, a torre vale 5. Pegue a torre!' },
      },
      {
        text: 'O bispo preto está atacando a sua dama. Salve a dama e ganhe uma peça ao mesmo tempo.',
        fen: '6k1/5ppp/5b2/8/1n1Q4/8/5PPP/6K1 w - - 0 1',
        task: { kind: 'move', accept: ['Qxb4'], tryAgain: 'Pegar o bispo custa a dama: o peão de g7 defende ele. Procure a peça sem defesa.' },
        done: 'Peça sem defesa é peça de graça. Antes de cada lance, confira as suas.',
      },
    ],
  },

  // -------------------------------------------------------- intermediário --
  {
    id: 'abertura',
    level: 'intermediario',
    title: 'Princípios da abertura',
    about: 'Centro, desenvolvimento e roque.',
    steps: [
      {
        text: 'Comece pelo centro: as casas d4, e4, d5 e e5. Quem controla o centro tem espaço para as peças. Jogue um peão no centro.',
        line: '',
        marks: ['d4', 'e4', 'd5', 'e5'],
        task: { kind: 'move', accept: ['e4', 'd4'], tryAgain: 'Esse lance não briga pelo centro. Tente o peão do rei ou da dama.' },
      },
      {
        text: 'Depois, desenvolva: tire cavalos e bispos da primeira linha, olhando para o centro. Tire um cavalo.',
        line: 'e4 e5',
        task: { kind: 'move', accept: ['Nf3', 'Nc3'], tryAgain: 'Tire um cavalo para f3 ou c3, na direção do centro.' },
      },
      {
        text: 'O bispo também. Daqui ele mira f7, o ponto fraco das pretas no começo: só o rei defende essa casa.',
        line: 'e4 e5 Nf3 Nc6',
        task: { kind: 'move', accept: ['Bc4', 'Bb5'], tryAgain: 'Tire o bispo das casas claras: c4 ou b5 são as boas.' },
        arrows: ['f1c4'],
      },
      {
        text: 'Por fim, ponha o rei em segurança com o roque.',
        line: 'e4 e5 Nf3 Nc6 Bc4 Bc5',
        task: { kind: 'move', accept: ['O-O'], tryAgain: 'Faça o roque pequeno: o caminho já está livre.' },
        done: 'Centro, peças para fora, roque. Com isso você já joga uma abertura melhor que a maioria.',
      },
      {
        text: 'Dois erros comuns: mexer a mesma peça várias vezes e sair com a dama cedo demais. Ela vira alvo, e você perde tempo fugindo enquanto o outro desenvolve.',
        line: 'e4 e5 Qh5 Nc6 Bc4 g6 Qf3 Nf6',
        task: { kind: 'read' },
      },
    ],
  },
  {
    id: 'garfo',
    level: 'intermediario',
    title: 'Garfo',
    about: 'Uma peça atacando duas.',
    steps: [
      {
        text: 'Garfo: uma peça ataca duas ao mesmo tempo, e o outro lado só salva uma. O cavalo é o rei do garfo. Ataque o rei e a torre juntos.',
        fen: 'r3k3/5ppp/8/1N6/8/8/5PPP/4K3 w - - 0 1',
        task: { kind: 'line', moves: ['Nc7+', 'Ke7', 'Nxa8'] },
        done: 'O rei teve que sair do xeque, e a torre caiu.',
      },
      {
        text: 'Peão também dá garfo. Ataque duas peças com um lance só.',
        fen: '4k3/8/2n1b3/8/2PP4/8/8/4K3 w - - 0 1',
        task: { kind: 'move', accept: ['d5'], tryAgain: 'Procure o lance de peão que ataca o cavalo e o bispo.' },
        done: 'E o peão está defendido pelo de c4: não dá para pegar ele de graça.',
      },
      {
        text: 'De novo o cavalo: ataque o rei e a dama.',
        fen: '2q1k3/5ppp/8/1N6/8/8/5PPP/4K3 w - - 0 1',
        task: { kind: 'line', moves: ['Nd6+', 'Kd7', 'Nxc8'] },
      },
    ],
  },
  {
    id: 'cravada',
    level: 'intermediario',
    title: 'Cravada',
    about: 'A peça que não pode sair do lugar.',
    steps: [
      {
        text: 'Cravada: a peça atacada não pode sair do lugar, porque atrás dela está uma mais valiosa. Se atrás está o rei, ela não pode sair de jeito nenhum. Crave o cavalo no rei.',
        fen: '4k3/1p3ppp/2n5/8/8/8/5PPP/4KB2 w - - 0 1',
        task: { kind: 'move', accept: ['Bb5'], tryAgain: 'Ponha o bispo na mesma diagonal do cavalo e do rei.' },
        arrows: ['f1b5'],
      },
      {
        text: 'Agora aproveite: o cavalo cravado não pode fugir. Ataque ele com o peão.',
        fen: '4k3/1p3ppp/2n5/1B6/3P4/8/5PPP/4K3 w - - 0 1',
        task: { kind: 'move', accept: ['d5'], tryAgain: 'Trocar o bispo pelo cavalo empata a conta. O peão de d4 pode atacar o cavalo, que não tem para onde ir.' },
        done: 'Peça cravada é peça parada: bata nela com o que tiver de menor valor.',
      },
    ],
  },
  {
    id: 'espeto',
    level: 'intermediario',
    title: 'Espeto',
    about: 'Ataque à peça da frente, ganha a de trás.',
    steps: [
      {
        text: 'Espeto: o contrário da cravada. Você ataca a peça mais valiosa, ela sai, e a que estava atrás fica para você. Dê xeque com a torre e ganhe a dama.',
        fen: '4q3/8/8/4k3/8/8/8/K6R w - - 0 1',
        task: { kind: 'line', moves: ['Re1+', 'Kd4', 'Rxe8'] },
      },
    ],
  },
  {
    id: 'descoberto',
    level: 'intermediario',
    title: 'Ataque descoberto',
    about: 'Sair da frente e liberar outra peça.',
    steps: [
      {
        text: 'Ataque descoberto: uma peça sai da frente e libera o ataque de outra. Se o ataque liberado é xeque, a peça que saiu pode fazer o estrago que quiser. Ganhe a dama.',
        fen: '4k3/7q/8/8/4B3/8/8/4R1K1 w - - 0 1',
        task: { kind: 'move', accept: ['Bxh7', 'Bg6'], tryAgain: 'Esse lance dá xeque com a torre, mas a dama escapa. Tire o bispo da frente atacando a dama.' },
        done: 'Xeque da torre, e a dama não tem como se salvar.',
      },
    ],
  },
  {
    id: 'mate-dama',
    level: 'intermediario',
    title: 'Mate com dama',
    about: 'Dama e rei contra rei, contra o Stockfish.',
    steps: [
      {
        text: 'Dama e rei contra rei. A dama empurra o rei preto para a borda, sempre a um lance de cavalo de distância dele (sem afogar!). Depois o seu rei chega perto, e a dama dá o mate. O Stockfish defende. Você tem 20 lances.',
        fen: '8/8/8/4k3/8/8/8/4K2Q w - - 0 1',
        task: { kind: 'play', goal: 'mate', max: 20 },
      },
    ],
  },
  {
    id: 'mate-torre',
    level: 'intermediario',
    title: 'Mate com torre',
    about: 'Torre e rei contra rei, contra o Stockfish.',
    steps: [
      {
        text: 'Torre e rei contra rei. A torre corta o rei preto numa faixa do tabuleiro, e o seu rei vem para a frente dele. Quando os reis ficam frente a frente, a torre dá xeque e a faixa diminui. Você tem 30 lances.',
        fen: '8/8/8/4k3/8/8/8/4K2R w - - 0 1',
        task: { kind: 'play', goal: 'mate', max: 30 },
      },
    ],
  },

  // ------------------------------------------------------------- avançado --
  {
    id: 'oposicao',
    level: 'avancado',
    title: 'Oposição',
    about: 'Rei e peão contra rei.',
    steps: [
      {
        text: 'Oposição: os reis frente a frente, com uma casa no meio. Quem tem que jogar é obrigado a ceder espaço. Nos finais de rei e peão, ganhar a oposição decide a partida.',
        fen: '8/8/4k3/8/4K3/8/8/8 w - - 0 1',
        task: { kind: 'read' },
        arrows: ['e4e6'],
      },
      {
        text: 'Leve o peão até a dama. O seu rei vai na frente, abrindo caminho, e o peão vem atrás. Quando os reis ficarem frente a frente e for a sua vez, use o lance de espera do peão (andar uma casa em vez de duas) para passar a vez ao outro lado. O Stockfish defende.',
        fen: '8/8/3k4/8/3K4/8/3P4/8 w - - 0 1',
        task: { kind: 'play', goal: 'promote', max: 20 },
      },
    ],
  },
  {
    id: 'sacrificio',
    level: 'avancado',
    title: 'Sacrifício',
    about: 'Dar uma peça para ganhar a partida.',
    steps: [
      {
        text: 'Ópera de Paris, 1858: Paul Morphy contra dois nobres que se aliaram. Ele deu a dama para abrir caminho ao mate. Encontre o lance.',
        line: 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7',
        task: { kind: 'line', moves: ['Qb8+', 'Nxb8', 'Rd8#'] },
        done: 'O cavalo foi obrigado a sair de d7, e a torre entrou.',
      },
      {
        text: 'A armadilha de Légal, de 1750: as brancas deixam a própria dama ser capturada. Continue.',
        line: 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1',
        task: { kind: 'line', moves: ['Bxf7+', 'Ke7', 'Nd5#'] },
        done: 'Três peças menores contra o rei. A dama não fez falta.',
      },
    ],
  },
  {
    id: 'pensar',
    level: 'avancado',
    title: 'Como pensar um lance',
    about: 'Xeques, capturas e ameaças.',
    steps: [
      {
        text: 'Antes de cada lance, três perguntas: o que o outro lado ameaça? Quais são os meus xeques, capturas e ameaças? Qual é a minha pior peça, e como melhorar ela? Os mestres olham primeiro os lances forçados.',
        line: 'e4 e5 Nf3 Nc6 Bc4 Nd4',
        task: { kind: 'read' },
      },
      {
        text: 'Aqui as pretas acabaram de jogar Cd4 e deixaram e5 sem defesa. Mas cuidado: é uma armadilha conhecida. Encontre um lance bom. O Stockfish confere.',
        line: 'e4 e5 Nf3 Nc6 Bc4 Nd4',
        task: { kind: 'best' },
        done: 'Pegar em e5 parece bom, mas Dg5 ataca o cavalo e g2 ao mesmo tempo. O simples é melhor aqui.',
      },
    ],
  },
];

// ------------------------------------------------------------- aberturas --
export interface Opening {
  id: string;
  name: string;
  /** de que lado o repertório é: quem decora os lances */
  side: 'w' | 'b';
  about: string;
  moves: string;
  /** comentário do lance (1 = primeiro lance das brancas) */
  notes: Record<number, string>;
}

export const OPENINGS: Opening[] = [
  {
    id: 'italiana',
    name: 'Italiana',
    side: 'w',
    about: 'Peças rápidas para fora e o bispo mirando f7. Ótima para começar.',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+ Bd2 Bxd2+ Nbxd2 d5 exd5 Nxd5 Qb3 Nce7 O-O O-O',
    notes: {
      1: 'O peão do rei toma o centro e abre caminho para a dama e o bispo.',
      3: 'O cavalo ataca e5 e vem para o centro.',
      5: 'O bispo mira f7, a casa mais fraca das pretas.',
      7: 'c3 prepara d4: as brancas querem dois peões no centro.',
      9: 'Agora sim, d4 abre o jogo.',
      12: 'O xeque troca os bispos e alivia as pretas.',
      16: 'd5! As pretas também brigam pelo centro. É a defesa certa.',
      19: 'A dama pressiona d5 e b7 ao mesmo tempo.',
    },
  },
  {
    id: 'espanhola',
    name: 'Espanhola (Ruy López)',
    side: 'w',
    about: 'A abertura clássica dos campeões: pressão lenta no cavalo que defende e5.',
    moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3',
    notes: {
      5: 'O bispo ataca o cavalo que defende e5.',
      6: 'a6 pergunta ao bispo o que ele quer.',
      7: 'O bispo recua mas segue na diagonal.',
      9: 'O roque primeiro: o rei fica seguro antes de tudo.',
      11: 'A torre defende e4 e prepara o centro.',
      13: 'O bispo fica em b3, de olho em f7 de longe.',
      15: 'c3 prepara d4 e dá uma casa de fuga para o bispo.',
      17: 'h3 impede Bg4. A partir daqui, o jogo é de manobra.',
    },
  },
  {
    id: 'gambito-dama',
    name: 'Gambito da Dama',
    side: 'w',
    about: 'As brancas oferecem um peão para ganhar o centro. Sólida e ambiciosa.',
    moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 b6',
    notes: {
      3: 'c4: o gambito. Se as pretas pegarem, as brancas recuperam o peão depois.',
      4: 'e6 recusa o gambito e segura d5.',
      7: 'O bispo crava o cavalo na dama (cravada relativa).',
      9: 'e3 abre o caminho do outro bispo.',
      12: 'h6 pergunta ao bispo: troca ou recua?',
      14: 'b6 prepara o bispo em b7, de olho na grande diagonal.',
    },
  },
  {
    id: 'londres',
    name: 'Sistema Londres',
    side: 'w',
    about: 'Um esquema para jogar quase sempre igual: fácil de decorar e difícil de bater.',
    moves: 'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3 Bd6 Bg3 O-O Bd3',
    notes: {
      3: 'O bispo sai antes de e3, para não ficar preso atrás dos peões.',
      7: 'c3 segura d4 e cria a pirâmide de peões.',
      9: 'Cd2 e não Cc3: o peão de c3 já está lá.',
      13: 'O bispo recua e mantém a diagonal.',
      15: 'Peças apontadas para o roque das pretas.',
    },
  },
  {
    id: 'inglesa',
    name: 'Inglesa',
    side: 'w',
    about: 'Começa pelo lado e controla d5. Uma Siciliana com um tempo a mais.',
    moves: 'c4 e5 Nc3 Nf6 g3 d5 cxd5 Nxd5 Bg2 Nb6 Nf3 Nc6 O-O Be7',
    notes: {
      1: 'c4 controla d5 sem ocupar o centro ainda.',
      5: 'g3 e Bg2: o bispo vai morar na grande diagonal.',
      9: 'O bispo em g2 pressiona b7 e o centro.',
    },
  },
  {
    id: 'najdorf',
    name: 'Siciliana Najdorf',
    side: 'b',
    about: 'A defesa mais afiada contra 1.e4. As pretas brigam pela vitória desde o começo.',
    moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3 Be7 Qd2 O-O',
    notes: {
      2: 'c5: as pretas atacam d4 pelo lado, sem espelhar as brancas.',
      6: 'Troca o peão de c pelo de d: as pretas ganham a maioria no centro.',
      10: 'a6, o lance da Najdorf: tira b5 do cavalo e do bispo e prepara b5.',
      12: 'e5 expulsa o cavalo do centro.',
      14: 'O bispo controla d5, a casa mais importante.',
      18: 'Roque e as pretas estão prontas para atacar pela ala da dama.',
    },
  },
  {
    id: 'dragao',
    name: 'Siciliana Dragão',
    side: 'b',
    about: 'O bispo em g7 sopra fogo na grande diagonal.',
    moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O Qd2 Nc6',
    notes: {
      10: 'g6: o fianqueto. O bispo vai para g7.',
      12: 'O bispo do dragão mira d4 e b2.',
      14: 'Roque pequeno: depois as pretas atacam na ala da dama.',
      16: 'O cavalo pressiona o cavalo de d4.',
    },
  },
  {
    id: 'francesa',
    name: 'Francesa (Avanço)',
    side: 'b',
    about: 'Sólida: as pretas cedem espaço e atacam a corrente de peões pela base.',
    moves: 'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 a3 c4',
    notes: {
      2: 'e6 prepara d5.',
      5: 'As brancas avançam e ganham espaço.',
      6: 'c5: atacar a base da corrente de peões (d4).',
      10: 'A dama pressiona d4 e b2.',
      12: 'c4 fecha a ala e tira b3 das brancas.',
    },
  },
  {
    id: 'caro-kann',
    name: 'Caro-Kann',
    side: 'b',
    about: 'Muito sólida: o bispo das casas claras sai antes de e6.',
    moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7 Bd3 Bxd3 Qxd3',
    notes: {
      2: 'c6 prepara d5 sem trancar o bispo.',
      8: 'O bispo sai antes de e6: a vantagem da Caro-Kann sobre a Francesa.',
      11: 'h4 ameaça h5 e prender o bispo.',
      12: 'h6 dá uma casa ao bispo.',
      18: 'Trocar o bispo bom das brancas alivia as pretas.',
    },
  },
  {
    id: 'escandinava',
    name: 'Escandinava',
    side: 'b',
    about: 'As pretas trocam no centro já no primeiro lance. Direta e fácil de aprender.',
    moves: 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6 Bc4 Bf5 Bd2 e6',
    notes: {
      2: 'd5 ataca e4 na hora.',
      4: 'A dama recaptura, mesmo podendo ser atacada.',
      6: 'Em a5, a dama fica longe do perigo e de olho no cavalo de c3.',
      10: 'c6 dá uma casa de fuga para a dama.',
      12: 'O bispo sai antes de e6, como na Caro-Kann.',
    },
  },
  {
    id: 'eslava',
    name: 'Eslava',
    side: 'b',
    about: 'Contra o Gambito da Dama: c6 segura d5 e deixa o bispo livre.',
    moves: 'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3 e6 Bxc4 Bb4 O-O O-O',
    notes: {
      4: 'c6 segura d5 sem trancar o bispo.',
      8: 'Agora sim as pretas pegam o peão.',
      9: 'a4 impede b5, que seguraria o peão.',
      10: 'O bispo sai antes de e6.',
      14: 'O bispo crava o cavalo e apoia o roque.',
    },
  },
  {
    id: 'india-rei',
    name: 'Índia do Rei',
    side: 'b',
    about: 'As pretas deixam as brancas montarem o centro e atacam ele depois.',
    moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7',
    notes: {
      4: 'g6 e Bg7: o bispo ataca o centro de longe.',
      10: 'Roque cedo: o rei seguro antes da briga.',
      12: 'e5: a hora de atacar o centro.',
      16: 'O cavalo vai para a ala do rei, onde as pretas vão atacar com f5.',
    },
  },
  {
    id: 'pastor',
    name: 'Como se defender do Mate do Pastor',
    side: 'b',
    about: 'A dama e o bispo miram f7. Saiba fechar a porta.',
    moves: 'e4 e5 Bc4 Nc6 Qh5 g6 Qf3 Nf6',
    notes: {
      5: 'Ameaça Dxf7, mate!',
      6: 'g6 expulsa a dama e defende.',
      7: 'De novo a ameaça em f7.',
      8: 'Cf6 fecha a diagonal da dama. As pretas já estão melhores.',
    },
  },
];

// ------------------------------------------------------------ exercícios --
export interface Puzzle {
  id: string;
  title: string;
  theme: string;
  /** 1 fácil, 2 médio, 3 difícil */
  stars: 1 | 2 | 3;
  fen?: string;
  /** ou os lances desde o começo até a posição */
  line?: string;
  /** a solução: o seu lance, a resposta, o seu lance… */
  moves: string[];
}

export const PUZZLES: Puzzle[] = [
  { id: 'p-corredor', title: 'O corredor', theme: 'Mate em 1', stars: 1, fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', moves: ['Rd8#'] },
  { id: 'p-pastor', title: 'O pastor', theme: 'Mate em 1', stars: 1, line: 'e4 e5 Qh5 Nc6 Bc4 Nf6', moves: ['Qxf7#'] },
  { id: 'p-tolo', title: 'O mate do tolo', theme: 'Mate em 1', stars: 1, line: 'f3 e5 g4', moves: ['Qh4#'] },
  { id: 'p-sufocado', title: 'Sufocado', theme: 'Mate em 1', stars: 1, fen: '6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1', moves: ['Nf7#'] },
  { id: 'p-arabe', title: 'Mate árabe', theme: 'Mate em 1', stars: 1, fen: '7k/7p/5N2/8/8/8/8/6RK w - - 0 1', moves: ['Rg8#'] },
  { id: 'p-beijo', title: 'O beijo da dama', theme: 'Mate em 1', stars: 1, fen: '6k1/5p1p/5PpQ/8/8/8/8/6K1 w - - 0 1', moves: ['Qg7#'] },
  { id: 'p-anastasia', title: 'Mate de Anastácia', theme: 'Mate em 1', stars: 2, fen: '8/4Nppk/8/8/8/8/8/K3R3 w - - 0 1', moves: ['Rh1#'] },
  { id: 'p-corredor-pretas', title: 'O corredor, de pretas', theme: 'Mate em 1', stars: 1, fen: '1r4k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1', moves: ['Rb1#'] },
  { id: 'p-sufocado-pretas', title: 'Sufocado, de pretas', theme: 'Mate em 1', stars: 2, fen: '7k/8/8/8/6n1/8/6PP/6RK b - - 0 1', moves: ['Nf2#'] },
  { id: 'p-philidor', title: 'O legado de Philidor', theme: 'Mate em 2', stars: 2, fen: '4r2k/6pp/7N/8/8/1Q6/8/6K1 w - - 0 1', moves: ['Qg8+', 'Rxg8', 'Nf7#'] },
  { id: 'p-opera', title: 'A partida da ópera', theme: 'Mate em 2', stars: 3, line: 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7', moves: ['Qb8+', 'Nxb8', 'Rd8#'] },
  { id: 'p-legal', title: 'A armadilha de Légal', theme: 'Mate em 2', stars: 2, line: 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1', moves: ['Bxf7+', 'Ke7', 'Nd5#'] },
  { id: 'p-garfo-torre', title: 'Rei e torre', theme: 'Garfo', stars: 1, fen: 'r3k3/5ppp/8/1N6/8/8/5PPP/4K3 w - - 0 1', moves: ['Nc7+', 'Ke7', 'Nxa8'] },
  { id: 'p-garfo-dama', title: 'Rei e dama', theme: 'Garfo', stars: 1, fen: '2q1k3/5ppp/8/1N6/8/8/5PPP/4K3 w - - 0 1', moves: ['Nd6+', 'Kd7', 'Nxc8'] },
  { id: 'p-garfo-peao', title: 'O peão do garfo', theme: 'Garfo', stars: 1, fen: '4k3/8/2n1b3/8/2PP4/8/8/4K3 w - - 0 1', moves: ['d5'] },
  { id: 'p-garfo-pretas', title: 'Garfo de pretas', theme: 'Garfo', stars: 1, fen: '4k3/5ppp/8/8/1n6/8/5PPP/R3K3 b - - 0 1', moves: ['Nc2+', 'Kd2', 'Nxa1'] },
  { id: 'p-cravada', title: 'Cravado e atacado', theme: 'Cravada', stars: 1, fen: '4k3/1p3ppp/2n5/1B6/3P4/8/5PPP/4K3 w - - 0 1', moves: ['d5'] },
  { id: 'p-espeto', title: 'O espeto', theme: 'Espeto', stars: 2, fen: '4q3/8/8/4k3/8/8/8/K6R w - - 0 1', moves: ['Re1+', 'Kd4', 'Rxe8'] },
  { id: 'p-descoberto', title: 'O cavalo sai da frente', theme: 'Ataque descoberto', stars: 2, fen: '4k3/q4ppp/8/4N3/8/8/5PPP/4R1K1 w - - 0 1', moves: ['Nc6+', 'Kf8', 'Nxa7'] },
];

// ------------------------------------------------------- ajuda para o app --
/** A posição de um passo/exercício. */
export function startOf(x: { fen?: string; line?: string }): Position | null {
  if (x.fen) return parseFen(x.fen);
  return playSan(x.line ?? '')?.pos ?? null;
}

/** Os lances de uma abertura, já conferidos. */
export function openingMoves(o: Opening): Move[] {
  return playSan(o.moves)?.moves ?? [];
}

/** Nos passos de estrela e de captura o outro lado não joga: só as peças de quem joga andam. */
export function freeMoves(p: Position): Move[] {
  return pseudoMoves(p);
}

/** Depois do lance livre, a vez volta para a mesma pessoa. */
export function freeAfter(p: Position, m: Move): Position {
  return { ...makeMove(p, m), turn: p.turn, ep: -1 };
}

/** O lance pedido (em notação inglesa) bate com o jogado? */
export function sameMove(p: Position, san: string, m: Move): boolean {
  const want = fromSan(p, san);
  return Boolean(want && want.from === m.from && want.to === m.to && (want.promo ?? 'q') === (m.promo ?? 'q'));
}

export const isMate = (p: Position) => outcome(p) === 'mate';
export const isStalemate = (p: Position) => outcome(p) === 'stalemate';
export const givesCheck = (p: Position, m: Move) => inCheck(makeMove(p, m));
export const anyLegal = (p: Position) => legalMoves(p).length > 0;
export { START_FEN };
