// Novidades: toda versão nova da Sintonia conta aqui o que mudou, em português
// simples e do ponto de vista de quem usa. Aparece uma vez por versão, e só
// para quem já usava antes (conta nova não precisa saber o que mudou).
//
// Versão nova = um item no TOPO desta lista, no mesmo trabalho que sobe o
// "version" do package.json. Sem nome de marca de outra empresa: o mesmo texto
// vai para a edição da Microsoft Store.
import type { Me } from '../../shared/protocol.ts';
import { newer } from './updates.ts';

export interface ReleaseItem {
  kind: 'new' | 'better' | 'fix';
  title: string;
  text: string;
}

export interface Release {
  version: string;
  /** quando saiu: quem criou a conta depois disso já chegou com ela */
  at: number;
  items: ReleaseItem[];
}

export const RELEASES: Release[] = [
  {
    version: '3.12.0',
    at: Date.parse('2026-12-10T20:00:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Banner no perfil',
        text: 'Agora dá para pôr uma imagem no topo do seu perfil. Você escolhe o pedaço da foto que quer mostrar, e pode ser um GIF animado. Vá em Configurações > Meu perfil, ou clique no topo da prévia.',
      },
      {
        kind: 'new',
        title: 'Foto em GIF',
        text: 'Pode usar GIF como foto. Ele roda quando alguém abre o seu perfil; na lista e no chat fica o primeiro quadro, parado.',
      },
      {
        kind: 'better',
        title: 'Recorte da foto',
        text: 'A foto não é mais cortada sempre no meio: arraste e dê zoom para escolher o pedaço. Na hora do banner, um círculo mostra onde a sua foto fica por cima.',
      },
    ],
  },
  {
    version: '3.11.2',
    at: Date.parse('2026-12-10T19:00:00-03:00'),
    items: [
      {
        kind: 'better',
        title: 'Botões de rádio',
        text: 'Os botões viraram teclas de rádio antigo: sobem quando o mouse passa e afundam quando você clica. Os de ícone viraram botões de volume, com uma escala que acende quando você passa o mouse. Na chamada, o que está ligado (mudo, câmera, tela) fica afundado, para dar para ver de longe. Carregando, um ponteiro procura estação.',
      },
    ],
  },
  {
    version: '3.11.1',
    at: Date.parse('2026-12-10T15:00:00-03:00'),
    items: [
      {
        kind: 'better',
        title: 'Destaques com cara de rádio',
        text: 'O que está escolhido ou chamando sua atenção agora acende, como as luzes de um painel de rádio. A mensagem que te chama vira um painel verde com "@ você" no canto, e quem você vai marcar ganha um anel na cor da pessoa ou do cargo. A seção aberta nas configurações e os avisos de erro ganharam uma luzinha. Citações agora começam com aspas.',
      },
    ],
  },
  {
    version: '3.11.0',
    at: Date.parse('2026-12-10T12:00:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Marcar pessoas com @',
        text: 'Digite @ na mensagem e escolha: uma pessoa, um cargo inteiro, @todos (todo mundo do servidor) ou @online (só quem está no ar). Antes de mandar, uma faixa mostra quantas pessoas vão ser chamadas, com o rosto delas.',
      },
      {
        kind: 'new',
        title: 'Te chamaram? Você fica sabendo',
        text: 'Quem é marcado ouve um toque diferente, vê a mensagem destacada e um selo vermelho com @ no canal e no servidor, até abrir. Clicar num @cargo mostra quem tem ele.',
      },
      {
        kind: 'new',
        title: 'Cargos',
        text: 'Nas configurações do servidor, aba Cargos: crie cargos com nome e cor, escolha o que cada um pode (convidar, apagar mensagens, cuidar dos canais, expulsar, banir, mover gente na voz e mais) e arraste para montar a hierarquia. O mais alto fica no topo e só mexe em quem está abaixo.',
      },
      {
        kind: 'better',
        title: 'Cargos em todo lugar',
        text: 'A lista de membros se organiza pelos cargos, o cargo aparece do lado do nome no chat e dá para dar ou tirar cargo pelo botão direito na pessoa ou no perfil dela. Quem era admin virou o cargo Admin, com tudo liberado.',
      },
    ],
  },
  {
    version: '3.10.0',
    at: Date.parse('2026-12-10T02:00:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Lista de tarefas',
        text: 'Um tipo novo de canal: em vez de mensagens, uma lista. Clique na caixinha e a tarefa fica riscada, com quem fez e quando. Clique no texto para editar. Todo mundo do servidor vê o check na hora.',
      },
      {
        kind: 'new',
        title: 'Transformar canal em lista',
        text: 'Tem um canal de texto cheio de afazeres? Botão direito nele e "Transformar em lista de tarefas". Cada mensagem (ou cada item de uma lista dentro dela) vira uma tarefa, e o que estava riscado ou com [x] já vem marcado.',
      },
    ],
  },
  {
    version: '3.9.0',
    at: Date.parse('2026-12-10T01:00:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Xadrez na call',
        text: 'Chame alguém da sala para uma partida de xadrez, com relógio de 3, 5 ou 10 minutos ou sem relógio. O tabuleiro aparece no palco e quem está na sala assiste. Tem empate, desistência e revanche com as cores trocadas.',
      },
      {
        kind: 'new',
        title: 'Aba de jogos',
        text: 'O botão Jogos, nos controles da sala de voz, junta os jogos num lugar só: escolha xadrez ou pedra, papel e tesoura e convide quem quiser. Lá também aparecem as partidas rolando, para assistir.',
      },
      {
        kind: 'better',
        title: 'Xadrez sem trapaça e sem mouse',
        text: 'O servidor confere cada lance e cuida do relógio. Dá para jogar só pelo teclado: setas andam pelo tabuleiro e Enter escolhe a peça e a casa.',
      },
    ],
  },
  {
    version: '3.8.0',
    at: Date.parse('2026-12-09T19:35:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Página de Acessibilidade',
        text: 'Nas Configurações tem uma página nova: letras pequenas maiores, links sublinhados, alto contraste com um clique, menos movimento e, no app baixado, o tamanho da interface inteira, de 80% a 150%.',
      },
      {
        kind: 'better',
        title: 'Texto mais fácil de ler',
        text: 'Horários, dicas e contadores, que eram cinza-escuro demais, ficaram mais claros. Todo texto do app agora passa no teste de contraste para leitura.',
      },
      {
        kind: 'better',
        title: 'Leitor de tela e teclado',
        text: 'O leitor de tela agora lê as mensagens novas e avisa quem entra e sai da sua sala. Os botões da barra lateral ganharam nome, e o Tab não escapa mais das janelas abertas.',
      },
    ],
  },
  {
    version: '3.7.0',
    at: Date.parse('2026-12-09T19:00:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Cores do seu jeito',
        text: 'Em Configurações, Aparência, escolha um dos seis temas (tem um claro e um de alto contraste) ou monte o seu com cinco cores. O resto do app acompanha sozinho, inclusive a sobreposição no jogo.',
      },
      {
        kind: 'new',
        title: 'Passe seu tema para os amigos',
        text: 'Cada tema vira um código. Copie, mande para a galera, e quem colar no mesmo lugar fica com as mesmas cores.',
      },
      {
        kind: 'better',
        title: 'Texto sempre legível',
        text: 'Ao montar um tema, o app mostra o contraste do texto com o fundo e avisa quando alguma cor quase some.',
      },
      {
        kind: 'better',
        title: 'Um rádio no lugar da corrente',
        text: 'A corrente 3D da tela de entrada e do início virou um radinho: a agulha procura estação, o botão gira junto e a antena manda ondas, tudo na cor do seu tema.',
      },
    ],
  },
  {
    version: '3.6.3',
    at: Date.parse('2026-12-08T22:30:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Selo da Primeira turma',
        text: 'Quem criou a conta até o fim de 2026 ganhou um selo no perfil, por ter chegado quando a Sintonia estava começando.',
      },
      {
        kind: 'fix',
        title: 'Transmitir jogo',
        text: 'Escolher a janela de um jogo para transmitir ficou mais firme. Se não der certo, o app avisa em vez de não fazer nada. E se a imagem chegar preta, ele explica o que fazer, como deixar o jogo em modo janela.',
      },
      {
        kind: 'new',
        title: 'Apagar canal pelo botão direito',
        text: 'Donos e admins agora apagam um canal clicando nele com o botão direito. Antes só dava pela tela de editar.',
      },
      {
        kind: 'better',
        title: 'Som novo ao mutar',
        text: 'Mutar e desmutar agora soam como o botão de um rádio, com um chiadinho quando você muta.',
      },
      {
        kind: 'better',
        title: 'Cadastro sem nome de exemplo',
        text: 'A tela de criar conta não mostra mais um nome pronto dentro dos campos, que parecia já preenchido.',
      },
    ],
  },
  {
    version: '3.6.2',
    at: Date.parse('2026-12-05T01:00:00-03:00'),
    items: [
      {
        kind: 'fix',
        title: 'A música da rádio toca para todo mundo',
        text: 'Antes, dar play na rádio tocava só para você. Agora quem dá play numa sala sem DJ vira o DJ sozinho, e a música vai pela chamada para a sala inteira. Use fone, senão o microfone pega a música também.',
      },
      {
        kind: 'new',
        title: 'Chat da sala sem entrar na call',
        text: 'Passe o mouse numa sala de voz na lista: aparecem os botões de abrir o chat dela e de convidar. Dá para ler e escrever sem entrar na voz.',
      },
      {
        kind: 'new',
        title: 'Arraste a sobreposição do jogo',
        text: 'Com a sobreposição na tela, aperte Shift + " (a tecla do lado do 1) e arraste para onde quiser. Aperte de novo para fixar. Também dá pelo botão Mover em Configurações, Sobreposição no jogo.',
      },
      {
        kind: 'better',
        title: 'Transmissão sem moldura',
        text: 'O cartão da transmissão na chamada perdeu o contorno colorido. No app baixado pelo site, transmitir uma janela também não desenha mais a borda amarela em volta dela.',
      },
    ],
  },
  {
    version: '3.6.1',
    at: Date.parse('2026-12-04T22:00:00-03:00'),
    items: [
      {
        kind: 'fix',
        title: 'Chamada presa em "conectando"',
        text: 'Às vezes uma pessoa da sala ficava conectando para sempre e só saindo e entrando resolvia. Agora o app percebe e refaz a ligação sozinho em poucos segundos.',
      },
      {
        kind: 'new',
        title: 'Volume de alguém até 200%',
        text: 'Amigo falando baixinho? Clique com o botão direito nele na chamada (ou abra o perfil) e aumente a voz até o dobro. O risquinho marca os 100%.',
      },
    ],
  },
  {
    version: '3.6.0',
    at: Date.parse('2026-12-03T23:59:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Pedra, papel e tesoura na chamada',
        text: 'Numa sala de voz, clique na mãozinha e escolha com quem jogar. Vale rodada única, melhor de 3 ou melhor de 5, tem revanche, e quem está na sala assiste.',
      },
      {
        kind: 'new',
        title: 'Novidades a cada atualização',
        text: 'Quando a Sintonia mudar, esta caixa conta o quê. Para ver de novo, abra as Configurações e clique em "novidades", lá embaixo.',
      },
      {
        kind: 'fix',
        title: 'Cartões da chamada',
        text: 'Com várias pessoas na sala e a rádio ou o chat abertos, um cartão cobria o outro. Agora todos aparecem inteiros.',
      },
    ],
  },
  {
    version: '3.5.0',
    at: Date.parse('2026-12-02T12:00:00-03:00'),
    items: [
      { kind: 'new', title: 'Bloquear e denunciar', text: 'Clique com o botão direito numa pessoa, mensagem ou servidor. Donos e admins também podem banir.' },
      { kind: 'new', title: 'Recuperar a senha', text: 'Crie um código de recuperação em Configurações, Conta e segurança, e guarde ele fora do app.' },
      { kind: 'new', title: 'Seus dados são seus', text: 'Dá para baixar tudo o que é seu ou apagar a conta, também em Conta e segurança.' },
    ],
  },
];

const KEY = 'sintonia.seenVersion';

/** O que esta pessoa ainda não viu (vazio = nada a mostrar). */
export function pendingReleases(me: Me): Release[] {
  const seen = localStorage.getItem(KEY);
  return RELEASES.filter((r) => !newer(r.version, __APP_VERSION__) && r.at > me.createdAt && (!seen || newer(r.version, seen)));
}

export const markReleasesSeen = () => localStorage.setItem(KEY, __APP_VERSION__);
