// Novidades: toda versão nova da Sintonia conta aqui o que mudou, em português
// simples e do ponto de vista de quem usa. A mesma lista serve para:
//   - a caixinha de novidades do app (src/lib/whatsNew.ts), uma vez por versão;
//   - o "O que mudou" do site (site/src/releases.ts);
//   - o anúncio no canal de novidades (server/src/announce.ts), postado sozinho
//     quando o servidor sobe com uma versão que ainda não foi anunciada.
//
// Versão nova = um item no TOPO desta lista, no mesmo trabalho que sobe o
// "version" do package.json. Sem nome de marca de outra empresa: o mesmo texto
// vai para a edição da Microsoft Store.
//
// Sem dependências: o servidor (Node, sem bundler) e o site importam direto.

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
  /**
   * O anúncio no canal de novidades, mais detalhado (markdown do chat: **negrito**,
   * *itálico*, links; até 2000 caracteres). Sem ele, o servidor monta o anúncio
   * com os itens acima.
   */
  post?: string;
}

export const RELEASES: Release[] = [
  {
    version: '4.0.2',
    at: Date.parse('2026-12-17T13:05:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Personagens na Mesa',
        text: 'O mestre sobe as imagens dos personagens, monstros e objetos uma vez só e arrasta para o mapa em qualquer cena. Os jogadores não veem a lista.',
      },
      {
        kind: 'new',
        title: 'Soltar imagens no mapa',
        text: 'Arraste imagens do computador direto para a Mesa: viram personagens onde você soltou. Numa cena sem mapa, o app pergunta se a imagem é o mapa.',
      },
      {
        kind: 'better',
        title: 'Peças com a arte inteira',
        text: 'A peça de um personagem mostra a imagem inteira, sem cortar em círculo. Dá para mudar o nome dela e pôr outra igual do lado com um clique.',
      },
    ],
    post: `**Sintonia 4.0.2 · Personagens na Mesa**

**Para o mestre**
• Na Mesa, o botão **Personagens** abre a sua biblioteca: suba as imagens dos personagens, monstros, NPCs e objetos (várias de uma vez) e elas ficam guardadas para todas as cenas.
• Arraste da biblioteca para o mapa, ou clique para pôr no meio da tela. Marque *entram escondidos* para preparar a emboscada antes de mostrar.
• Também dá para arrastar imagens do computador direto para o mapa. Numa cena sem mapa, o app pergunta se a imagem é o mapa ou um personagem.
• Clique numa peça para mudar o nome dela ("Goblin 2") ou pôr outra igual do lado.
• Só o mestre vê a biblioteca. Tirar alguém dela não tira as peças que já estão nas cenas.

**Para todo mundo**
• As peças dos personagens aparecem com a arte inteira, sem cortar em círculo.

A aba **Fichas** continua lá, para pôr as peças das fichas dos jogadores.`,
  },
  {
    version: '4.0.1',
    at: Date.parse('2026-12-17T00:55:00-03:00'),
    items: [
      {
        kind: 'fix',
        title: 'Chamada presa em "conectando"',
        text: 'Quando a ligação com alguém empaca, o app refaz sozinho e não desiste mais. Enquanto isso, o quadro da pessoa mostra "tentando de novo". Não precisa sair e entrar.',
      },
      {
        kind: 'better',
        title: 'Internet que piscou',
        text: 'Se a internet cair e voltar, ou trocar do Wi-Fi para o 4G no meio da chamada, o app procura outra rota na hora.',
      },
      {
        kind: 'new',
        title: 'Ficha do RPG Energia',
        text: 'O modelo padrão do modo RPG agora é a ficha do Energia: seis atributos, as perícias agrupadas por atributo, Vida, Energia vital e Estamina.',
      },
      {
        kind: 'new',
        title: 'Topo da ficha',
        text: 'Jogador, idade, origem, classe, elemento e pontos de patente embaixo do nome. O mestre escolhe os campos no modelo.',
      },
      {
        kind: 'better',
        title: 'Habilidades com descrição',
        text: 'Cada ação mostra na ficha o que ela faz, com espaço para o texto inteiro da habilidade.',
      },
    ],
    post: `**Sintonia 4.0.1 · Chamada mais firme e a ficha do Energia**

**Chamada**
• Quando a ligação com alguém empaca em "conectando", o app refaz sozinho, quantas vezes precisar. O quadro da pessoa mostra "tentando de novo" enquanto isso. Não precisa mais sair e entrar, nem arrastar ninguém de sala.
• Se a internet piscar ou trocar do Wi-Fi para o 4G, o app procura outra rota na hora.

**Modo RPG**
• O modelo padrão agora é a ficha do Energia: Força, Agilidade, Intelecto, Presença, Resistência e Energia vital, com as perícias de cada um agrupadas, e as barras de Vida, Energia vital e Estamina.
• O topo da ficha ganhou campos de texto: jogador, idade, altura, origem, classe, elemento e pontos de patente. O mestre escolhe os campos em **Configurações do servidor > Modo RPG**.
• As ações mostram a descrição inteira da habilidade, direto na ficha.
• Ao importar uma ficha, o app avisa se algum campo dela não existe no modelo do servidor.

Quem já ligou o modo RPG continua com o modelo antigo. Para trocar, o mestre clica em **Modelo padrão** e depois em **Salvar modelo**.`,
  },
  {
    version: '4.0.0',
    at: Date.parse('2026-12-16T22:15:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Sintonia no celular',
        text: 'Abra pelo navegador, ponha na tela de início e ela vira um app. Uma tela por vez: arraste para voltar e segure o dedo em qualquer coisa para ver as opções.',
      },
      {
        kind: 'new',
        title: 'Modo RPG',
        text: 'Em Configurações do servidor, Modo RPG: o servidor perde o sinal, cai numa frequência proibida e volta com cara de mesa de terror, com fichas, a Mesa e dado direto no chat.',
      },
      {
        kind: 'new',
        title: 'Dado sem comando',
        text: 'No modo RPG, é só escrever d20, 2d6+3 ou 1d20+FOR ataque no chat. Os dados aparecem no formato de cada um, e crítico e falha vêm em destaque.',
      },
      {
        kind: 'new',
        title: 'Fichas que gastam sozinhas',
        text: 'O mestre monta o modelo: barras como Vida e Energia, atributos, perícias e ações com custo. Clicar numa ação rola e já tira a energia. O mestre dá dano, cura, manda descansar, esconde e trava fichas. Elas também saem e entram em arquivo.',
      },
      {
        kind: 'new',
        title: 'A Mesa',
        text: 'Suba qualquer mapa, ajuste a grade e ponha as peças das fichas. Cada um arrasta a sua ao vivo; o mestre esconde peças, pinta a névoa e escolhe a cena que vai para o grupo. Clique duplo aponta um lugar para todo mundo.',
      },
      {
        kind: 'new',
        title: 'Reações',
        text: 'Passe o mouse numa mensagem e reaja com um emoji (no celular, segure o dedo nela). Os que você mais usa ficam à mão.',
      },
      {
        kind: 'new',
        title: 'Busca nas conversas',
        text: 'Ctrl+F ou a lupa no alto procura em todos os canais do servidor ou no privado, mesmo sem acento. Filtre por quem mandou, canal, imagem, link, GIF ou recado de voz.',
      },
      {
        kind: 'new',
        title: 'Recado de voz',
        text: 'O microfone do lado do campo grava até 3 minutos. Quem recebe vê a forma da onda, pula para qualquer ponto e ouve em 1,5× ou 2×.',
      },
      {
        kind: 'new',
        title: 'Enquetes',
        text: 'No + do campo de mensagem (ou com /enquete), faça a pergunta e dê até 10 opções. Depois de votar, o resultado aparece em barras.',
      },
      {
        kind: 'new',
        title: 'Mensagens fixadas',
        text: 'Fixe regras, horários e links pelo menu da mensagem. O alfinete no alto do canal ou do privado mostra todas.',
      },
      {
        kind: 'new',
        title: 'Efeitos sonoros',
        text: 'Quem cuida do servidor sobe os sons (até 5 segundos cada). Na sala, o botão de efeitos (na barra de baixo ou ao lado de Transmitir) toca um deles e todo mundo da sala ouve.',
      },
      {
        kind: 'new',
        title: 'Os sons do seu servidor',
        text: 'Troque o som de entrar, sair, mutar e desmutar, e o dos efeitos de entrada, pelo que quiser. Vale para todo mundo do servidor. Cada pessoa ainda pode escolher um efeito sonoro para tocar quando ela entra.',
      },
      {
        kind: 'new',
        title: 'Convite com link',
        text: 'O convite agora é um link. Quem clica vê o servidor e entra pelo app ou pelo navegador. Colado no chat, ele vira um cartão com botão de entrar.',
      },
      {
        kind: 'new',
        title: 'Aviso com tudo fechado',
        text: 'Mensagem no privado, alguém te chamando e ligação chegam no celular mesmo com a Sintonia fechada. Ligue em Configurações, Notificações.',
      },
      {
        kind: 'new',
        title: 'Cada pessoa é uma estação',
        text: 'Clique em alguém e o perfil abre do lado, sem cobrir a conversa. No alto, um mostrador de rádio na cor da pessoa, com a agulha na frequência que é só dela.',
      },
      {
        kind: 'better',
        title: 'Trocar a transmissão sem parar',
        text: 'Ao vivo, o botão de setas troca a janela ou a tela que vai na transmissão. Quem está assistindo não cai.',
      },
      {
        kind: 'better',
        title: 'Cara nova',
        text: 'O painel virou grafite, uma agulha corre até o canal aberto e o Início é um rádio-relógio, com um rádio de verdade para girar e sintonizar.',
      },
      {
        kind: 'better',
        title: 'Janela do tamanho que quiser',
        text: 'O aplicativo encolhe até o tamanho de um celular, para ficar num canto enquanto você faz outra coisa.',
      },
      {
        kind: 'better',
        title: 'Configurações do servidor paradas',
        text: 'A janela não muda mais de tamanho a cada aba: as seções ficam numa coluna, como nas suas configurações.',
      },
      {
        kind: 'better',
        title: 'Som de mutar e desmutar',
        text: 'Desmutar é sintonizar a estação; mutar é perder o sinal e desligar a chave.',
      },
      {
        kind: 'fix',
        title: 'Mover a sobreposição',
        text: 'Com Shift + aspas, a caixinha anda com as setas (Ctrl anda mais) e Enter fixa. Nas configurações dá para arrastar ela num desenho da tela.',
      },
      {
        kind: 'fix',
        title: 'Esc fecha o chat da sala',
        text: 'Não precisa mais clicar no chat antes: Esc fecha ele de qualquer lugar da sala.',
      },
      {
        kind: 'fix',
        title: 'Tema claro',
        text: 'As iniciais de quem está sem foto e o painel de pedra, papel e tesoura quase sumiam no fundo claro. Agora dá para ler.',
      },
    ],
    post: `**Sintonia 4.0 · A maior atualização até agora**

**Conversa**
• **Reações**: passe o mouse na mensagem (no celular, segure o dedo) e reaja com um emoji.
• **Busca**: Ctrl+F ou a lupa procura no servidor todo ou no privado, mesmo sem acento, com filtros.
• **Recado de voz**: o microfone do campo grava até 3 minutos, que tocam em 1,5× ou 2×.
• **Enquetes**: no **+** do campo ou com /enquete. O resultado aparece depois de votar.
• **Fixadas**: fixe regras e links pelo menu da mensagem; o alfinete no alto mostra todas.

**Modo RPG**
• Ligue em **Configurações do servidor, Modo RPG** e o servidor muda de cara.
• **Dado direto no chat**: d20, 2d6+3, 1d20+FOR ataque.
• **Fichas** no modelo do mestre: ações rolam e **gastam a energia sozinhas**; o mestre dá dano, cura e manda descansar.
• **Mesa**: mapa, grade, peças ao vivo e **névoa** que o mestre pinta.

**Efeitos sonoros**
• Quem cuida do servidor sobe os sons em **Configurações do servidor, Sons** (até 5 segundos).
• O **botão de efeitos** fica na barra da sala e ao lado de Transmitir: **todo mundo da sala ouve**.
• Cada pessoa escolhe um som para quando entra, e o servidor pode trocar os de **entrar, sair, mutar e desmutar**.

**Transmissão**
• Ao vivo, o botão de **setas troca a janela ou a tela** sem parar a transmissão.

**Convite com link**
• Quem clica vê o servidor e entra pelo app ou pelo navegador. No chat, vira um cartão com botão de entrar.

**No celular**
• Abra no navegador e ponha na **tela de início**: vira um app. Privado e ligação chegam mesmo com tudo fechado.

**Cara nova**
• Painel **grafite**, uma **agulha** que corre até o canal aberto e o **Início rádio-relógio**, com um rádio para girar.
• O **perfil** abre do lado, com a frequência que é só da pessoa.

**Consertado**
• **Sobreposição no jogo**: Shift + aspas, as **setas** movem (Ctrl anda mais) e **Enter** fixa.
• **Esc fecha o chat da sala** sem clicar nele.
• No tema claro, as iniciais e o pedra, papel e tesoura voltaram a aparecer.`,
  },
  {
    version: '3.18.1',
    at: Date.parse('2026-12-16T02:05:00-03:00'),
    items: [
      {
        kind: 'better',
        title: 'O edit do mate dura mais',
        text: 'Depois da lousa e da mesa vêm mais duas cenas, e a música vai junto até o fim: quase 12 segundos.',
      },
      {
        kind: 'new',
        title: 'Imagem nas quatro cenas',
        text: 'Em Configurações do servidor > Xeque-mate, o dono pode pôr uma imagem em cada cena e marcar onde fica o rosto.',
      },
      {
        kind: 'fix',
        title: 'Sempre o Elo de quem ganhou',
        text: 'A frase do edit mostra o Elo de quem deu o mate, mesmo em partida que veio sem Elo.',
      },
    ],
    post: `**Sintonia 3.18.1 · Um edit de xeque-mate mais comprido**

**Quatro cenas**
• Depois do gráfico, o edit passa por quatro cenas: a lousa, a mesa e mais duas novas. Em cada uma a câmera anda de um jeito.
• A música acompanha até o fim: o edit agora tem quase 12 segundos.

**As suas imagens**
• Em **Configurações do servidor > Xeque-mate**, o dono escolhe uma imagem para cada cena e marca onde fica o rosto. Quem ganhar aparece ali, com a foto de perfil.
• Sem imagem, as cenas 3 e 4 mostram a foto de quem ganhou num foco de luz e atrás do tabuleiro.
• O trecho de música do servidor agora tem 12 segundos. Quem já tinha escolhido uma música pode escolher de novo para pegar o trecho maior.

**Correção**
• A frase "Odeio xadrez..." mostra sempre o Elo de quem deu o mate.`,
  },
  {
    version: '3.18.0',
    at: Date.parse('2026-12-16T01:25:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Canais só para certos cargos',
        text: 'Ao criar ou editar um canal, escolha quem enxerga. Para o resto, ele não aparece nem no nome.',
      },
      {
        kind: 'better',
        title: 'Texto, voz e lista de tarefas',
        text: 'Vale para todos os tipos de canal. Um cadeado mostra quais são fechados.',
      },
      {
        kind: 'new',
        title: 'Quadro de ideias na call',
        text: 'Desenhem juntos numa folha, na sala de voz. Quem abre escolhe quem desenha, e o desenho fica guardado.',
      },
      {
        kind: 'fix',
        title: 'Avisos fora do caminho',
        text: 'Na chamada, os avisos não tapam mais os botões de baixo.',
      },
    ],
    post: `**Sintonia 3.18.0 · Canais fechados e quadro de ideias**

**Só quem você quiser enxerga**
• Ao criar ou editar um canal, escolha **Só alguns cargos** e marque quais. Vale para texto, sala de voz e lista de tarefas.
• Para quem não tem o cargo, o canal não existe: não aparece o nome, nem as mensagens, nem quem está na sala.
• O dono e os administradores sempre enxergam.

**Muda na hora**
• Deu o cargo para alguém, o canal aparece para a pessoa. Tirou, ele some, e se ela estava na sala de voz, sai dela.
• Canais fechados têm um cadeado na lista. Dentro deles, a lista de membros mostra só quem enxerga.

**Bom saber**
• Se o cargo de um canal fechado for apagado, o canal continua fechado.
• Todo servidor fica com pelo menos um canal de texto aberto para todos.

**Quadro de ideias**
• Na sala de voz, clique no **lápis**, embaixo. Abre uma folha para a sala desenhar junto: caneta, marca-texto, texto e borracha.
• Quem abriu manda: deixa todo mundo desenhar ou escolhe quem pode.
• Cada um apaga os próprios traços. Quem abriu apaga qualquer um.
• O desenho fica guardado na sala até alguém limpar. Dá para salvar como imagem.`,
  },
  {
    version: '3.17.2',
    at: Date.parse('2026-12-16T01:00:00-03:00'),
    items: [
      {
        kind: 'fix',
        title: 'O mate aparece para a call toda',
        text: 'Os dois jogadores e quem está na call veem e ouvem o edit, mesmo olhando o chat. A música ficou mais baixa.',
      },
      {
        kind: 'better',
        title: 'O gráfico mostra o seu Elo',
        text: 'No edit do xeque-mate, cada linha vai do Elo de antes da partida ao de depois.',
      },
      {
        kind: 'new',
        title: 'A cena da lousa',
        text: 'Antes da mesa, quem ganhou aparece sentado no chão, embaixo da lousa, com a frase em cima.',
      },
      {
        kind: 'better',
        title: 'Uma imagem para cada cena',
        text: 'Os desenhos foram refeitos, e o dono do servidor pode trocar cada cena por uma imagem dele.',
      },
    ],
    post: `**Sintonia 3.17.2 · O edit do xeque-mate, mais perto dos edits de verdade**

**Para a call inteira**
• No mate, os dois jogadores e todo mundo que está na call veem e ouvem o edit juntos.
• Quem está no chat, nas configurações ou na call sem assistir a partida vê o edit numa janela por cima. Um clique fecha.
• A música do edit ficou mais baixa.

**O gráfico mostra o seu Elo**
• Cada linha começa no Elo de antes da partida e termina no de depois. Quem ganhou dispara no mate; quem perdeu cai.
• O gráfico acompanha quem ganhou. Quem está muito acima ou muito abaixo fica preso na borda, com o número de verdade.
• O robô tem Elo fixo, então a linha dele fica reta.

**Duas cenas em vez de uma**
• Primeiro, quem ganhou aparece sentado no chão, encostado na parede, embaixo da lousa, com a frase em cima.
• Depois, corta para a mesa, e o zoom vai chegando no rosto.
• Os dois desenhos foram refeitos, com cara de foto antiga em preto e branco.

**Uma imagem para cada cena**
• Em **Configurações do servidor > Xeque-mate**, o dono pode trocar a lousa e a mesa por imagens dele e marcar onde fica o rosto em cada uma.
• Cena sem imagem continua com o desenho da Sintonia.`,
  },
  {
    version: '3.17.1',
    at: Date.parse('2026-12-15T23:55:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Elo no xadrez',
        text: 'Começa em 1200 e muda a cada partida, contra pessoas e contra o robô. Aparece embaixo do seu nome na partida.',
      },
      {
        kind: 'better',
        title: 'Xeque-mate virou edit de verdade',
        text: 'O gráfico subindo, depois a sua foto no enxadrista sentado, com a frase e o seu Elo.',
      },
      {
        kind: 'new',
        title: 'O edit do seu servidor',
        text: 'Em Configurações do servidor, Xeque-mate, o dono escolhe a música e a imagem que todo mundo vê.',
      },
    ],
    post: `**Sintonia 3.17.1 · Elo e o edit do xeque-mate**

**Elo no xadrez**
• Todo mundo começa em 1200. Ganhou, sobe; perdeu, cai. Ganhar de quem tem mais vale mais.
• Vale contra pessoas e contra o robô (fácil 800, médio 1200, difícil 1600). Voltar lance tira a partida do Elo.
• O Elo aparece embaixo do nome na partida, com quanto mudou no fim.

**O edit do xeque-mate, refeito**
• Primeiro, o gráfico subindo, com a foto e o nome de cada um, até quem deu o mate passar todo mundo.
• Depois, o enxadrista sentado à mesa com a foto de quem ganhou no rosto, e a frase com o Elo dele. No segundo corte, close no rosto.
• Clique em qualquer lugar para pular.

**O edit do seu servidor**
• O dono vai em **Configurações do servidor > Xeque-mate** e escolhe a música (marca de onde começa, toca 8 segundos) e a imagem (marca onde fica o rosto).
• Todo mundo do servidor vê e ouve esse edit. Sem nada escolhido, vale o da Sintonia.
• Quer outra música só para você? **Configurações > Notificações > Música do xeque-mate**.`,
  },
  {
    version: '3.17.0',
    at: Date.parse('2026-12-15T20:53:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Pausar tudo',
        text: 'Suma por 1, 3 ou 8 horas, ou até as 8h. Você aparece offline, nada toca, e volta sozinho na hora.',
      },
      {
        kind: 'new',
        title: 'Quem te vê e quem te chama',
        text: 'Em Configurações, Privacidade, escolha quem te vê no ar, quem pode te ligar e quem pode te mandar mensagem.',
      },
      {
        kind: 'new',
        title: 'Xadrez contra o robô',
        text: 'Jogue com o Chiado no Início ou em Jogos, na sala de voz. Tem três níveis, e dá para voltar o lance.',
      },
      {
        kind: 'new',
        title: 'Reveja suas partidas',
        text: 'As partidas que você termina ficam guardadas. Assista de novo, lance por lance.',
      },
      {
        kind: 'better',
        title: 'Peças que deslizam',
        text: 'Os lances andam até a casa, dá para arrastar e soltar, e o botão direito desenha setas no tabuleiro.',
      },
      {
        kind: 'better',
        title: 'Xeque-mate de cinema',
        text: 'No mate, a tela vira um edit em preto e branco, com zoom no rei que caiu e o nome de quem ganhou.',
      },
    ],
    post: `**Sintonia 3.17.0 · Privacidade, pausa e xadrez com o robô**

**Pausar tudo**
• Clique no seu nome, lá embaixo, e escolha **1 h**, **3 h**, **8 h** ou **até 8:00**.
• Você aparece offline para todo mundo, nada toca e nada aparece na tela.
• As mensagens chegam em silêncio e as ligações ficam registradas na conversa. Quem ligou só vê que você está offline.
• Volta sozinho na hora marcada, ou quando você apertar **voltar agora**. Vale para todos os seus aparelhos.

**Quem te vê e quem te chama**
• Em **Configurações → Privacidade**, escolha até onde vai o seu sinal: *Todo mundo*, *Conhecidos* ou *Ninguém*.
• Dá para escolher separado quem te vê no ar, quem pode te ligar e quem pode te mandar mensagem no privado.
• *Conhecido* é quem já recebeu uma mensagem sua no privado. Quem você chamar primeiro sempre pode responder.
• Quem fica de fora não é avisado.

**Bom saber**
• Entrando numa sala de voz ou escrevendo num canal, quem está no servidor te vê ali.
• Se você não mexer em nada, continua tudo aberto como antes.

**Xadrez**
• Jogue contra o **Chiado**, o robô da casa, no nível fácil, médio ou difícil. Fica no **Início** e em **Jogos**, na sala de voz. Dá para voltar o lance, fechar e continuar depois.
• As partidas terminadas, na sala ou contra o robô, ficam em **Minhas partidas**. Reveja lance por lance.
• As peças deslizam até a casa. Dá para arrastar e soltar, e o botão direito desenha setas e círculos para pensar em voz alta.
• No xeque-mate, a tela vira um **edit**: preto e branco, zoom no rei que tombou, três batidas e o nome de quem ganhou. Clique para pular.`,
  },
  {
    version: '3.16.1',
    at: Date.parse('2026-12-15T20:00:00-03:00'),
    items: [
      {
        kind: 'fix',
        title: 'Shift + aspas move a sobreposição',
        text: 'Com a sobreposição em "Sempre fora da Sintonia", o atalho não fazia nada. Agora funciona com o jogo em tela cheia ou em janela sem bordas.',
      },
    ],
    post: `**Sintonia 3.16.1 · Correção na sobreposição**

• Com a sobreposição no modo **Sempre fora da Sintonia**, o \`Shift\` + \`"\` não movia a caixa de quem está na call. Agora move.
• Vale com o jogo em **tela cheia** ou em **janela sem bordas**. Aperte uma vez para arrastar e de novo para fixar.
• Fora do jogo, o atalho continua escrevendo aspas normalmente. Para mover nessa hora, use **Configurações → Sobreposição no jogo → Mover**.
• Só no aplicativo. Atualize quando aparecer o aviso.`,
  },
  {
    version: '3.16.0',
    at: Date.parse('2026-12-15T16:39:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Mutar no meio do jogo',
        text: 'No app, o atalho de silenciar vale com outra janela na frente ou com a Sintonia minimizada.',
      },
      {
        kind: 'new',
        title: 'Escolha seus atalhos',
        text: 'Em Configurações, Atalhos, clique num atalho e aperte a combinação que você quer.',
      },
      {
        kind: 'new',
        title: 'Atalhos para sair e para a câmera',
        text: 'Dá para escolher uma tecla para sair da chamada e outra para ligar a câmera.',
      },
      {
        kind: 'new',
        title: 'Cobrinha na call',
        text: 'Abra em Jogos, na sala de voz. Cabem até 6 pessoas na mesma arena, e quem ficar por último ganha.',
      },
    ],
    post: `**Sintonia 3.16.0 · Atalhos do seu jeito e cobrinha na call**

**Mutar no meio do jogo (no aplicativo)**
• Em chamada, \`Ctrl+Shift+M\` silencia e \`Ctrl+Shift+D\` ensurdece mesmo com o jogo na frente ou com a Sintonia minimizada.
• Você ouve o som de mutar, então não precisa voltar para conferir.
• Fora da chamada, as teclas ficam livres para os outros programas. Se preferir, dá para desligar isso em **Configurações, Atalhos**.

**Escolha as teclas**
• Em **Configurações, Atalhos**, clique num atalho e aperte a combinação nova. Teclas como \`F8\` servem sozinhas; letras precisam de Ctrl ou Alt junto.
• Se a tecla já era de outro atalho, a Sintonia avisa e troca.
• Dá para deixar um atalho sem tecla, ou voltar todos ao padrão.

**Novos**
• Uma tecla para sair da chamada e outra para ligar ou desligar a câmera. Elas vêm vazias: você escolhe.

No site, os atalhos valem com a aba da Sintonia na frente.

**Cobrinha**
• Na sala de voz, clique em **Jogos → Cobrinha**. A arena abre no palco e quem está na sala entra, até 6 pessoas, ou só assiste.
• Setas ou \`WASD\` para virar. Coma para crescer; bateu na parede ou em alguém, caiu e virou comida.
• Quem ficar por último ganha. Sozinho também dá: o jogo guarda seu recorde.
• Todo mundo da sala precisa estar na versão nova para jogar.`,
  },
  {
    version: '3.15.0',
    at: Date.parse('2026-12-13T13:28:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Títulos e listas no chat',
        text: 'Comece a linha com # para um título (## e ### são menores) ou com - para um item de lista.',
      },
      {
        kind: 'better',
        title: 'Apagar direto, sem susto',
        text: 'Segure Shift em cima da mensagem: a lixeira fica vermelha e avisa que vai apagar sem perguntar.',
      },
      {
        kind: 'new',
        title: 'Esc sai da conversa',
        text: 'Aperte Esc para sair do canal ou do privado. Em chamada, ele leva de volta para a sala.',
      },
      {
        kind: 'new',
        title: 'Comandos no chat',
        text: 'Digite / no campo de mensagem: /dado, /moeda, /sortear e /eu. Todo mundo vê o resultado, e ninguém escolhe a sorte.',
      },
      {
        kind: 'new',
        title: 'Limpar o canal de uma vez',
        text: 'Quem pode apagar mensagens usa /limpar 20 para tirar as 20 últimas, ou /limpar 20 @pessoa.',
      },
    ],
    post: `**Sintonia 3.15.0 · Chat mais esperto, com comandos**

**Títulos e listas**
• Comece a linha com \`# \` para um título grande. \`## \` e \`### \` fazem os menores.
• Comece com \`- \` para um item de lista. Com dois espaços antes, ele vira um subitem.

**Apagar sem perguntar**
• Segure **Shift** com o mouse em cima da sua mensagem. A lixeira vira um botão vermelho, *Apagar já*, e a mensagem fica marcada para você ter certeza de qual é.

**Esc sai da conversa**
• Aperte **Esc** no canal ou no privado para sair dele. Se você está em chamada, volta para a sala; se não, vai para o Início.
• Se tiver algo aberto por cima (menu, GIFs, uma resposta pela metade), o primeiro Esc só fecha isso.
• O que você estava escrevendo fica guardado.

**Comandos**
• Digite \`/\` no campo de mensagem e escolha na lista. Vale nos canais, no chat da sala e no privado.
• \`/dado 2d6+1\` rola os dados, \`/moeda\` dá cara ou coroa, e \`/eu foi buscar café\` conta o que você está fazendo.
• \`/sortear pizza, sushi, lanche\` escolhe por vocês. Sem opções, sorteia alguém que está online.
• Quem sorteia é o servidor, então ninguém escolhe o próprio resultado.

**Moderação**
• \`/limpar 20\` apaga as 20 últimas mensagens do canal, e \`/limpar 20 @pessoa\` só as dela (até 100 por vez). Precisa do cargo que apaga mensagens dos outros.`,
  },
  {
    version: '3.14.0',
    at: Date.parse('2026-12-12T22:20:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Responder mensagem',
        text: 'Passe o mouse na mensagem e aperte a seta. A resposta leva junto o começo da original, e clicar nela vai até lá.',
      },
      {
        kind: 'better',
        title: 'Transmissão de tela nítida',
        text: 'A 60 quadros a imagem ficava borrada mesmo com internet boa. Agora chega em 1080p em uns 2 segundos, e não trava se a internet apertar.',
      },
      {
        kind: 'better',
        title: 'Notificação vai direto à mensagem',
        text: 'Clicou na notificação, a Sintonia abre a conversa já na mensagem que chegou, acesa para você achar.',
      },
      {
        kind: 'fix',
        title: 'Parar e transmitir de novo',
        text: 'Quem assistia ficava em "Esperando imagem" na segunda transmissão. Agora ela aparece na hora.',
      },
      {
        kind: 'new',
        title: 'Novidades sempre à mão',
        text: 'O jornalzinho no alto da tela abre esta caixa de novo, com as versões antigas também.',
      },
    ],
    post: `**Sintonia 3.14.0 · Responder mensagem e transmissão nítida**

**Responder**
• Passe o mouse na mensagem e aperte a seta, ou clique com o botão direito → **Responder**. Vale nos canais, no chat da sala e no privado.
• A resposta mostra o começo da original e acompanha se ela mudar ou for apagada. Clique na citação para ir até ela, mesmo que seja bem antiga.
• Quem escreveu a original é avisado. Não quer avisar? Desligue o sininho em cima do campo antes de mandar.
• Dá para responder com texto, imagem ou GIF. Esc desiste.

**Transmissão de tela**
• A 60 quadros, a imagem era cortada para 270 ou 360 linhas e ficava assim, mesmo com internet sobrando. Agora ela chega em **1080p** em uns 2 segundos.
• Cada pessoa recebe o tamanho que cabe na conexão dela. Se a internet apertar, a imagem diminui um pouco e continua fluida; quando melhora, ela volta.
• Parar e começar de novo deixava quem assiste em *Esperando imagem*. Agora a segunda transmissão aparece na hora, com som.
• Vale no site e no aplicativo. Quem transmite precisa estar na versão nova.

**Notificação**
• Clicar numa notificação abre direto na mensagem que chegou. No aplicativo, funciona até com a janela minimizada.

**Novidades à mão**
• O jornalzinho no alto da tela abre de novo o que mudou na versão de agora. Lá dentro dá para ver as anteriores.

**Dica:** para jogo, transmita em *1080p · 60*. Para texto ou código, *1080p · 30* gasta menos internet.`,
  },
  {
    version: '3.13.4',
    at: Date.parse('2026-12-12T20:10:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Foto animada roda quando você fala',
        text: 'Quem tem GIF na foto: ele roda enquanto a pessoa fala na call, e também quando você passa o mouse nela.',
      },
    ],
    post: `**Sintonia 3.13.4 · Foto animada ganha vida**

**Foto com GIF**
• Sua foto de perfil é um GIF? Agora ele roda **enquanto você fala** na call, e todo mundo da sala vê. Vale na lista da esquerda e no palco da sala.
• **Passar o mouse** na pessoa também faz rodar: na lista de membros, na sala e nas mensagens do chat.
• Parou de falar, a foto volta a ficar parada.

**Bom saber**
• Para usar: **Configurações → Meu perfil** e escolha um GIF como foto.
• Com *menos movimento* ligado, as fotos continuam paradas.`,
  },
  {
    version: '3.13.3',
    at: Date.parse('2026-12-12T19:52:00-03:00'),
    items: [
      {
        kind: 'fix',
        title: 'Som de outros programas no microfone',
        text: 'Em chamada em outro app ao mesmo tempo, as vozes de lá vazavam do fone e a sala ouvia. Agora a Sintonia percebe que não é você e não abre o microfone.',
      },
    ],
    post: `**Sintonia 3.13.3 · O microfone abre só para você**

**Conserto**
• Quem estava em chamada em outro programa ao mesmo tempo acabava mandando as vozes de lá para a Sintonia: quando alguém falava alto, o som vazava do fone, entrava no microfone e a sala ouvia.
• Agora a Sintonia compara o que entra no microfone com o que o PC está tocando. Se o som veio do PC, o microfone **continua fechado**. Vale para outra chamada, jogo e música.
• A sua voz não muda: ela segue pelo mesmo caminho de antes.

**Bom saber**
• Já vem ligado. **Quem vaza é quem precisa atualizar**, porque o conserto acontece no microfone de cada um.
• Ela leva alguns segundos de vazamento para perceber. Depois disso, segura.
• Enquanto você fala, o microfone está aberto, então um pouco do som de fundo ainda pode passar junto.
• Para desligar: Configurações, Voz e vídeo, *Barrar o som de outros programas*. No site, depende do navegador.`,
  },
  {
    version: '3.13.2',
    at: Date.parse('2026-12-12T18:00:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Colunas do tamanho que você quiser',
        text: 'Passe o mouse na divisa e arraste: lista de canais, membros, chat da sala e rádio. Dois cliques na divisa voltam ao tamanho normal.',
      },
      {
        kind: 'fix',
        title: 'Campo de mensagem no chat da sala',
        text: 'Com o nome da sala um pouco maior, o texto quebrava em duas linhas e saía do lugar. Agora fica sempre em uma.',
      },
    ],
    post: `**Sintonia 3.13.2 · Colunas do tamanho que você quiser**

**Redimensionar**
• Passe o mouse na divisa entre duas colunas: ela acende. É só **arrastar**.
• Funciona na **lista de canais**, na **lista de membros**, no **chat da sala de voz** e na **rádio da sala**.
• **Dois cliques** na divisa voltam ao tamanho normal.
• Os botões da chamada ficam sempre à vista, mesmo com o chat bem largo.
• O tamanho fica guardado neste aparelho.

**Conserto**
• No chat da sala de voz, o campo de mensagem quebrava em duas linhas e saía do lugar. Agora fica sempre em uma, e a caixa se ajusta quando a coluna muda de largura.`,
  },
  {
    version: '3.13.1',
    at: Date.parse('2026-12-12T02:20:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'GIFs no chat',
        text: 'O botão GIF, do lado da carinha, abre a busca: GIFs em alta, assuntos prontos e os seus favoritos. Clicou, mandou.',
      },
      {
        kind: 'fix',
        title: 'Site parado na versão antiga',
        text: 'Às vezes o navegador continuava abrindo a versão de antes depois de uma atualização. Agora ele sempre confere se tem uma nova.',
      },
    ],
    post: `**Sintonia 3.13.1 · GIFs no chat**

**Mandar GIF**
• Aperte **GIF** no campo de mensagem, do lado da carinha. Funciona nos canais, no chat da sala de voz e no privado.
• Dá para buscar em português, ver os que estão em alta ou escolher um assunto pronto, como *olá*, *amor* e *parabéns*.
• Clicou no GIF, ele já vai para a conversa, animado.
• Gostou de um? Passe o mouse nele e aperte a estrela. Ele fica em Favoritos, inclusive os que outras pessoas mandaram. Os favoritos ficam guardados neste aparelho.

**Conserto**
• No site, às vezes o navegador continuava abrindo a versão antiga depois de uma atualização. Agora ele sempre confere.
• Se o botão GIF ainda não apareceu para você no site, recarregue a página uma vez (F5).`,
  },
  {
    version: '3.13.0',
    at: Date.parse('2026-12-12T01:50:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Ligação no privado',
        text: 'Abra a conversa com a pessoa e aperte o telefone. Dá para falar, ligar a câmera e transmitir a tela, só vocês dois.',
      },
      {
        kind: 'new',
        title: 'Emojis',
        text: 'O botão de carinha no campo de mensagem abre mais de 900 emojis, com busca em português e tom de pele.',
      },
      {
        kind: 'new',
        title: 'Apelidos',
        text: 'Cada servidor pode ter um nome diferente para você. Clique com o botão direito em alguém e escolha Mudar apelido.',
      },
      {
        kind: 'better',
        title: 'Tarefas na ordem que você quiser',
        text: 'Na lista de tarefas, arraste pela alça da esquerda para mudar a ordem. Todo mundo vê na hora.',
      },
    ],
    post: `**Sintonia 3.13.0 · Ligação no privado, emojis e apelidos**

**Ligação no privado**
• Abra a conversa com a pessoa e aperte o telefone, lá em cima. Também dá pelo perfil ou clicando com o botão direito nela.
• Com câmera e transmissão de tela, e a conversa continua embaixo.
• Quem recebe vê um cartão para atender ou recusar, esteja onde estiver no app. Em Não perturbe, não toca.
• Se a internet cair, a outra pessoa espera meio minuto: é só apertar Voltar.
• Fica registrado na conversa quanto durou, ou que a ligação foi perdida.
• Os dois precisam estar na versão nova.

**Emojis**
• O botão de carinha no campo de mensagem abre mais de 900, com busca em português: tente "risada" ou "parabéns".
• Guarda os últimos que você usou e o seu tom de pele.
• Segure Shift para pôr vários sem fechar.
• Mensagem só de emoji aparece grande.

**Apelidos**
• Cada servidor pode ter um nome diferente para cada pessoa: botão direito nela → Mudar apelido.
• O seu, você mesmo muda. O dos outros, quem tem o cargo com a permissão *Mudar apelidos*.

**Lista de tarefas**
• Arraste pela alça que aparece na esquerda para mudar a ordem. Pelo teclado: foco na alça e Alt+Shift+↑ ou ↓.

**Conserto**
• Alt+Shift+↑ ou ↓ num canal mudava ele de lugar e trocava de canal junto. Agora só muda de lugar.`,
  },
  {
    version: '3.12.1',
    at: Date.parse('2026-12-10T21:00:00-03:00'),
    items: [
      {
        kind: 'new',
        title: 'Fixados na sua ordem',
        text: 'Arraste os canais fixados para mudar a ordem. A ordem é só sua: cada pessoa arruma os próprios fixados.',
      },
      {
        kind: 'better',
        title: 'Canal de novidades',
        text: 'O canal onde saem as novidades da Sintonia ganhou cor própria e um megafone no lugar do #.',
      },
      {
        kind: 'fix',
        title: 'Banner em GIF parado',
        text: 'GIF grande no banner ou na foto ficava parado. Agora a Sintonia diminui o GIF para caber, e ele continua animado. Se o seu ficou parado, é só escolher de novo.',
      },
    ],
    post: `**Sintonia 3.12.1 · Fixados na sua ordem e banner animado de verdade**

**Fixados do seu jeito**
• Arraste os canais fixados para mudar a ordem. Vale para canais de texto e de voz.
• A ordem é só sua: cada pessoa arruma os próprios fixados.
• Pelo teclado também dá: foco no canal e Alt+Shift+↑ ou ↓.

**Canal de novidades**
• Este canal ganhou cor própria e um megafone no lugar do #, para ninguém perder o que mudou.

**Banner e foto em GIF**
• GIF grande (mais de 6 MB) ficava parado no primeiro quadro. Agora a Sintonia recorta o pedaço que você escolheu, diminui e monta um GIF novo, que continua animado.
• Se o seu banner em GIF ficou parado, é só escolher ele de novo em Configurações → Meu perfil.`,
  },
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
    post: `**Sintonia 3.12.0 · Banner e foto em GIF**

Seu perfil ficou bem mais a sua cara.

**Banner no perfil**
• Coloque uma imagem no topo do perfil, no formato 3 por 1. Pode ser foto ou GIF animado.
• Ao escolher, abre uma janela de recorte: arraste para escolher o pedaço e dê zoom pela rodinha do mouse, pelo controle deslizante ou com + e −.
• Um círculo tracejado mostra onde a sua foto fica por cima do banner, para você não esconder a parte boa.

**Foto em GIF**
• Pode usar GIF como foto. Ele roda quando alguém abre o seu perfil.
• Na lista de membros e no chat fica o primeiro quadro, parado, para a tela não virar um pisca-pisca.
• GIF de até 6 MB. Maior que isso, ele entra parado (só o primeiro quadro) e o app avisa.

**Recorte da foto**
• A foto não é mais cortada sempre no meio: arraste e dê zoom para escolher o pedaço.
• Enquanto estiver editando, *Ajustar recorte* refaz o corte sem precisar escolher o arquivo de novo.

**Onde fica:** Configurações → Meu perfil, ou clique direto no topo da prévia do seu perfil.

Quem liga *Menos movimento* (em Acessibilidade) vê os GIFs parados.`,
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
    post: `**Sintonia 3.11.2 · Botões de rádio**

Os botões do app inteiro ganharam cara de rádio antigo:

• **Teclas:** os botões com texto viraram teclas. Sobem quando o mouse passa e afundam quando você clica.
• **Botões de volume:** os botões de ícone ganharam uma escala em volta, que acende no sentido do relógio quando o mouse passa.
• **Botões discretos:** ganham uma régua de sintonia embaixo quando o mouse passa.
• **Na chamada:** o que está ligado (mudo, câmera, tela) fica afundado, para dar para ver de longe como você está.
• **Carregando:** um ponteiro varre o dial, procurando estação.
• **Desativado:** botão que não dá para usar agora fica com um hachurado leve.

Os botões de enviar mensagem, de anexar e de convite também entraram no visual novo.`,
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
    post: `**Sintonia 3.11.1 · Destaques com cara de rádio**

Tudo o que está escolhido ou pedindo a sua atenção agora *acende*, como as luzes de um painel de rádio. Saiu a barrinha colorida na borda das coisas; entrou o painel aceso.

• **Mensagem que te chama:** vira um painel verde, com "@ você" no canto.
• **Quem você vai marcar:** ganha um anel na cor da pessoa ou do cargo enquanto você escreve.
• **Configurações:** a seção aberta ganhou uma luzinha acesa.
• **Avisos de erro:** também acendem, para não passarem batido.
• **Citações:** agora começam com aspas.`,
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
    post: `**Sintonia 3.11.0 · Cargos e menções**

O servidor agora tem hierarquia, e dá para chamar a galera pelo nome.

**Marcar com @**
• Digite \`@\` na mensagem e escolha: uma pessoa, um cargo inteiro, \`@todos\` (todo mundo do servidor) ou \`@online\` (só quem está no ar).
• Antes de mandar, uma faixa mostra quantas pessoas vão ser chamadas, com o rosto delas. Nada de chamar o servidor inteiro sem querer.

**Quando te chamam**
• Toque diferente, mensagem destacada e um selo vermelho com @ no canal e no servidor, até você abrir.
• Clicar num cargo marcado mostra quem tem ele.

**Cargos**
• Configurações do servidor → aba *Cargos*: crie cargos com nome e cor.
• Escolha o que cada um pode: convidar, apagar mensagens, cuidar dos canais, expulsar, banir, mover gente na voz e mais.
• Arraste para montar a hierarquia: o mais alto fica no topo e só mexe em quem está abaixo.

**Cargos em todo lugar**
• A lista de membros se organiza pelos cargos, e o cargo aparece do lado do nome no chat.
• Botão direito na pessoa (ou no perfil dela) para dar ou tirar cargo.
• Quem era admin virou o cargo *Admin*, com tudo liberado.`,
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
