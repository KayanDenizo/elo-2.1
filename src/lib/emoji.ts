// Emojis do seletor: a lista é nossa, com as palavras em português para a busca
// ("risada", "parabéns", "gambiarra"). Um por entrada: o emoji e as palavras.
// O "+" na frente marca os mais novos, que nem todo Windows sabe desenhar: só
// aparecem se a fonte do computador tiver (sem bandeira de país, que o Windows
// não desenha).

const RAW: Record<string, string> = {
  carinhas: `
😀 sorriso feliz alegre|😃 sorriso feliz|😄 sorriso feliz rindo|😁 sorriso dentes orgulho|😆 rindo gargalhada xd|😅 suor alivio sem graca nervoso|🤣 rolando de rir kkk gargalhada|😂 chorando de rir kkk lagrimas risada|🙂 sorriso leve|🙃 de cabeca para baixo ironia|+🫠 derretendo calor vergonha|😉 piscada piscando|😊 sorriso corado fofo|😇 anjo santo inocente|🥰 apaixonado coracoes amor carinho|😍 apaixonado olhos de coracao amei|🤩 estrelas uau impressionado fa|😘 beijo|😗 beijo|☺️ sorriso corado|😚 beijo corado|😙 beijo|🥲 sorriso com lagrima emocionado|😋 delicia gostoso lingua|😛 lingua|😜 lingua piscada zoeira|🤪 doido maluco zoeira|😝 lingua eca|🤑 dinheiro rico|🤗 abraco|🤭 risadinha mao na boca opa|+🫢 surpresa mao na boca|+🫣 espiando vergonha medo|🤫 silencio segredo quieto|🤔 pensando hmm duvida|+🫡 continencia sim senhor respeito|🤐 boca fechada ziper|🤨 desconfiado sobrancelha serio|😐 neutro sem reacao|😑 sem expressao|😶 sem boca mudo|+🫥 invisivel ignorado|😏 malicia safado sorrisinho|😒 sem paciencia entediado|🙄 revirando os olhos|😬 careta tenso constrangedor|🤥 mentira pinoquio|😌 aliviado paz|😔 triste pensativo|😪 com sono|🤤 babando fome|😴 dormindo sono zzz|😷 mascara doente|🤒 febre doente|🤕 machucado atadura|🤢 enjoado nojo|🤮 vomito nojo|🤧 espirro gripe lenco|🥵 calor quente suando|🥶 frio congelando|🥴 tonto bebado|😵 tonto desmaiado morto|🤯 cabeca explodindo chocado|🤠 cowboy caubói|🥳 festa aniversario parabens|🥸 disfarce bigode|😎 oculos escuros estiloso top|🤓 nerd oculos estudioso|🧐 monoculo investigando|😕 confuso|+🫤 meh indeciso|😟 preocupado|🙁 triste|☹️ muito triste|😮 surpreso boca aberta|😯 surpreso|😲 chocado espantado|😳 envergonhado corado|🥺 pidao por favor olhinhos|+🥹 segurando o choro emocionado|😦 espantado|😧 angustiado|😨 medo|😰 ansioso suor frio|😥 triste aliviado|😢 chorando triste lagrima|😭 chorando muito berrando|😱 grito medo susto|😖 agoniado|😣 sofrendo|😞 decepcionado|😓 suor cansado|😩 cansado exausto|😫 exausto|🥱 bocejo sono tedio|😤 bufando bravo orgulho|😡 raiva vermelho furioso|😠 bravo|🤬 xingando palavrao raiva|😈 diabinho malvado|👿 diabo bravo|💀 caveira morri kkk|☠️ caveira perigo morte|💩 coco merda|🤡 palhaco|👹 monstro ogro|👺 goblin|👻 fantasma halloween|👽 alien et|👾 alien jogo invasor|🤖 robo bot|😺 gato sorrindo|😸 gato feliz|😹 gato chorando de rir|😻 gato apaixonado|😼 gato malicioso|😽 gato beijo|🙀 gato assustado|😿 gato chorando|😾 gato bravo|🙈 macaco nao vejo vergonha|🙉 macaco nao ouco|🙊 macaco nao falo segredo`,
  gente: `
👋 oi tchau aceno|🤚 mao levantada|🖐️ mao aberta cinco|✋ pare mao toca aqui|🖖 vulcano spock|👌 ok perfeito certo|🤌 italiano que isso|🤏 pouquinho pequeno|✌️ paz vitoria dois|🤞 dedos cruzados sorte|+🫰 dinheiro amor dedos|🤟 te amo rock|🤘 rock metal|🤙 me liga tamo junto hang loose|👈 esquerda aponta|👉 direita aponta|👆 cima aponta|🖕 dedo do meio|👇 baixo aponta|☝️ um atencao|👍 joinha legal sim curtir|👎 nao gostei dislike|✊ punho|👊 soco|🤛 soquinho esquerda|🤜 soquinho direita|👏 palmas parabens aplauso|🙌 aleluia maos para cima comemorar|+🫶 coracao com as maos amor|👐 maos abertas|🤲 maos juntas|🤝 acordo aperto de mao fechado|🙏 por favor obrigado reza amem|✍️ escrevendo anotando|💅 unha esmalte diva|🤳 selfie|💪 forca musculo treino academia|🦾 braco mecanico|🦵 perna|🦶 pe|👂 ouvido orelha|👃 nariz|🧠 cerebro inteligente|👀 olhos olhando curioso|👁️ olho|👅 lingua|👄 boca|+🫦 mordendo o labio|👶 bebe|🧒 crianca|👦 menino|👧 menina|🧑 pessoa|👱 loiro|👨 homem|🧔 barba|👩 mulher|🧓 idoso|👴 vovo velho|👵 vovo velha|🙍 chateado|🙎 bicudo|🙅 nao proibido|🙆 ok tudo bem|💁 informacao|🙋 eu mao levantada|🙇 desculpa reverencia|🤦 mao na cara facepalm vergonha|🤷 nao sei tanto faz dar de ombros|👮 policia|🕵️ detetive|💂 guarda|🥷 ninja|👷 obra pedreiro|🤴 principe|👸 princesa|🤵 terno casamento|👰 noiva casamento|🤰 gravida|🎅 papai noel natal|🤶 mamae noel natal|🦸 heroi|🦹 vilao|🧙 mago bruxo|🧚 fada|🧛 vampiro|🧜 sereia|🧝 elfo|🧟 zumbi|💆 massagem relaxando|💇 corte de cabelo|🚶 andando|🧍 parado em pe|🏃 correndo corrida|💃 dancando danca|🕺 dancando danca balada|👯 amigas dancando|🧖 sauna spa|🧗 escalada|🏋️ academia peso|🚴 bicicleta|🤸 estrelinha ginastica|🤾 handebol|🏄 surfe|🏊 natacao nadando|🧘 meditacao ioga calma|🛀 banho banheira|🛌 dormindo cama|🧑‍💻 programador computador trabalho|🧑‍🎓 formatura estudante|🧑‍🏫 professor|🧑‍🍳 cozinheiro chef|🧑‍🎤 cantor rockstar|🧑‍🚀 astronauta|🧑‍🚒 bombeiro|🧑‍⚕️ medico saude|🧑‍🎨 artista pintor|👫 casal|👬 dois homens|👭 duas mulheres|💏 beijo casal|💑 casal apaixonado|👪 familia|🗣️ falando gritando|👤 pessoa silhueta|👥 pessoas grupo|👣 pegadas`,
  natureza: `
🐶 cachorro dog|🐕 cachorro|🐩 poodle|🐺 lobo|🦊 raposa|🦝 guaxinim|🐱 gato cat|🐈 gato|🐈‍⬛ gato preto|🦁 leao|🐯 tigre|🐅 tigre|🐆 onca leopardo|🐴 cavalo|🦄 unicornio|🦓 zebra|🦌 veado cervo|🐮 vaca|🐷 porco|🐗 javali|🐽 focinho|🐏 carneiro|🐑 ovelha|🐐 cabra bode|🐪 camelo|🦙 lhama|🦒 girafa|🐘 elefante|🦏 rinoceronte|🦛 hipopotamo|🐭 rato|🐹 hamster|🐰 coelho|🐿️ esquilo|🦔 ourico|🦇 morcego|🐻 urso|🐨 coala|🐼 panda|🦥 preguica|🦦 lontra|🦨 gamba|🦘 canguru|🐾 patinhas|🦃 peru|🐔 galinha|🐓 galo|🐣 pintinho|🐥 pintinho|🐦 passaro|🐧 pinguim linux|🕊️ pomba paz|🦅 aguia|🦆 pato|🦢 cisne|🦉 coruja|🦩 flamingo|🦚 pavao|🦜 papagaio arara|🐸 sapo|🐊 jacare|🐢 tartaruga|🦎 lagarto|🐍 cobra python|🐲 dragao|🐉 dragao|🦕 dinossauro|🦖 dinossauro trex|🐳 baleia|🐋 baleia|🐬 golfinho|🦭 foca|🐟 peixe|🐠 peixe tropical|🐡 baiacu|🦈 tubarao|🐙 polvo|🐚 concha|🐌 lesma caracol devagar|🦋 borboleta|🐛 bug lagarta|🐜 formiga|🐝 abelha|🐞 joaninha|🦗 grilo silencio|🕷️ aranha|🕸️ teia|🦂 escorpiao|🦟 mosquito dengue|🦠 virus bacteria|💐 buque flores|🌸 cerejeira flor|🌹 rosa flor|🥀 rosa murcha triste|🌺 flor hibisco|🌻 girassol|🌼 flor|🌷 tulipa|🌱 muda broto|🪴 planta vaso|🌲 pinheiro arvore|🌳 arvore|🌴 palmeira praia|🌵 cacto|🌿 erva|☘️ trevo|🍀 trevo da sorte quatro folhas|🍁 folha outono|🍂 folhas secas|🍃 folha vento|🍄 cogumelo|🌍 mundo terra|🌎 mundo america terra|🌑 lua nova|🌓 lua crescente|🌕 lua cheia|🌙 lua noite|🌚 lua cara|🌝 lua cheia cara|🌞 sol cara|☀️ sol calor|⭐ estrela|🌟 estrela brilhando|✨ brilho magia novo|🌠 estrela cadente pedido|🌌 galaxia|☁️ nuvem|⛅ sol nuvem|⛈️ tempestade|🌧️ chuva|🌩️ raio|⚡ raio energia rapido|❄️ neve floco frio|☃️ boneco de neve|⛄ boneco de neve|🌬️ vento|🌪️ tornado furacao|🌈 arco iris|☔ guarda-chuva chuva|💧 gota agua|🌊 onda mar|🔥 fogo quente brabo|☄️ cometa|🪐 planeta saturno`,
  comida: `
🍏 maca verde|🍎 maca|🍐 pera|🍊 laranja tangerina|🍋 limao|🍌 banana|🍉 melancia|🍇 uva|🍓 morango|🫐 mirtilo|🍈 melao|🍒 cereja|🍑 pessego bunda|🥭 manga|🍍 abacaxi|🥥 coco|🥝 kiwi|🍅 tomate|🍆 berinjela|🥑 abacate|🥦 brocolis|🥬 alface|🥒 pepino|🌶️ pimenta ardido|🌽 milho|🥕 cenoura|🧄 alho|🧅 cebola|🥔 batata|🍠 batata doce|🥐 croissant|🥖 baguete pao|🍞 pao de forma|🥨 pretzel|🧀 queijo|🥚 ovo|🍳 ovo frito cafe da manha|🧈 manteiga|🥞 panqueca|🧇 waffle|🥓 bacon|🥩 carne churrasco bife|🍗 coxa frango|🍖 carne osso churrasco|🌭 cachorro-quente|🍔 hamburguer lanche|🍟 batata frita|🍕 pizza|🥪 sanduiche|🥙 kebab|🌮 taco|🌯 burrito|🥗 salada|🥘 paella panela|🍝 macarrao espaguete|🍜 lamen miojo sopa|🍲 sopa panela feijoada|🍛 curry arroz|🍣 sushi japones|🍱 marmita bento|🥟 pastel guioza|🍤 camarao|🍙 oniguiri arroz|🍚 arroz|🍘 biscoito de arroz|🍥 narutomaki|🥮 bolo lunar|🍢 espetinho|🍡 dango|🍧 raspadinha|🍨 sorvete taca|🍦 sorvete casquinha|🥧 torta|🧁 cupcake|🍰 bolo fatia|🎂 bolo de aniversario parabens|🍮 pudim|🍭 pirulito|🍬 bala doce|🍫 chocolate|🍿 pipoca filme treta|🍩 rosquinha donut|🍪 cookie biscoito bolacha|🌰 castanha|🥜 amendoim|🍯 mel|🥛 leite|🍼 mamadeira|☕ cafe|🫖 bule cha|🍵 cha|🧃 suco caixinha|🥤 refrigerante refri|🧋 bubble tea|🍶 saque|🍺 cerveja breja|🍻 cervejas brinde|🥂 brinde champanhe|🍷 vinho|🥃 whisky|🍸 drink martini|🍹 drink tropical caipirinha|🧉 chimarrao mate terere|🍾 champanhe festa|🧊 gelo|🥄 colher|🍴 garfo faca|🍽️ prato jantar almoco|🧂 sal`,
  diversao: `
⚽ futebol bola gol|🏀 basquete|🏈 futebol americano|⚾ beisebol|🎾 tenis|🏐 volei|🏉 rugby|🎱 sinuca bilhar|🏓 ping pong|🏸 badminton|🥅 gol rede|🏒 hoquei|⛳ golfe|🏹 arco flecha|🎣 pescaria|🥊 boxe luta|🥋 judo karate|🛹 skate|🛼 patins|⛸️ patinacao gelo|🎿 esqui|🏂 snowboard|🏆 trofeu campeao venceu|🥇 ouro primeiro|🥈 prata segundo|🥉 bronze terceiro|🏅 medalha|🎖️ medalha honra|🎗️ fita|🎫 ingresso|🎟️ ingresso entrada|🎪 circo|🎭 teatro mascara|🎨 arte pintura|🎬 filme cinema claquete|🎤 microfone karaoke cantar|🎧 fone musica|🎼 partitura|🎹 piano teclado|🥁 bateria|🎷 saxofone|🎺 trompete|🎸 guitarra rock|🪕 banjo|🎻 violino|🎲 dado rpg sorte|♟️ xadrez peao|🎯 alvo na mosca foco|🎳 boliche|🎮 videogame controle jogar|🕹️ joystick fliperama|🎰 caca-niquel|🧩 quebra-cabeca|🃏 coringa carta|🀄 mahjong|🎴 baralho cartas|🎉 festa comemorar parabens|🎊 confete festa|🎈 balao aniversario|🎁 presente|🎀 laco|🎄 arvore de natal|🎃 abobora halloween|🎆 fogos ano novo|🎇 fogos estrelinha|🧨 bombinha|🎵 musica nota|🎶 musica notas|📻 radio sintonia|📺 tv televisao|🎞️ filme|📸 foto flash|🎥 camera filmando|🪄 varinha magica|🪅 pinhata|🧸 ursinho pelucia`,
  lugares: `
🚗 carro|🚕 taxi|🚙 carro suv|🚌 onibus|🏎️ formula 1 corrida|🚓 policia viatura|🚑 ambulancia|🚒 bombeiro|🚚 caminhao entrega|🚛 caminhao|🚜 trator|🏍️ moto|🛵 moto scooter|🚲 bicicleta bike|🛴 patinete|🚨 sirene alerta|🚦 semaforo|🚧 obra em construcao|⛽ gasolina posto|🚂 trem|🚄 trem bala|🚇 metro|✈️ aviao viagem|🛫 decolando viagem|🛬 pousando|🚁 helicoptero|🚀 foguete lancar rapido|🛸 disco voador ufo|🛰️ satelite|⛵ barco vela|🚤 lancha|🛳️ navio cruzeiro|⚓ ancora|🗺️ mapa|🧭 bussola|🏔️ montanha neve|🌋 vulcao|🏕️ acampamento|🏖️ praia|🏝️ ilha|🏜️ deserto|🏠 casa|🏡 casa jardim|🏢 predio trabalho|🏥 hospital|🏦 banco|🏨 hotel|🏪 loja mercadinho|🏫 escola|🏭 fabrica|🏰 castelo|🏟️ estadio|🗽 estatua da liberdade|🗼 torre|⛪ igreja|🕌 mesquita|🕍 sinagoga|⛩️ santuario|🎡 roda gigante|🎢 montanha-russa|🎠 carrossel|⛲ fonte|🌃 noite cidade|🌆 cidade entardecer|🌅 nascer do sol|🌉 ponte|🏁 chegada corrida bandeira|🚩 bandeira vermelha red flag|🏳️ bandeira branca paz|🏴 bandeira preta|🏳️‍🌈 bandeira arco iris orgulho lgbt|🏴‍☠️ pirata bandeira`,
  coisas: `
⌚ relogio|📱 celular|💻 notebook computador pc|⌨️ teclado|🖥️ computador monitor|🖨️ impressora|🖱️ mouse|💾 disquete salvar|💿 cd|📷 camera foto|📹 filmadora|☎️ telefone|📞 telefone ligacao|🔋 bateria cheia|🪫 bateria fraca|🔌 tomada|💡 ideia lampada|🔦 lanterna|🕯️ vela|🧯 extintor|💸 dinheiro voando gastei|💵 dinheiro nota|💰 dinheiro saco|🪙 moeda|💳 cartao|💎 diamante|⚖️ balanca justica|🔧 chave inglesa conserto|🪛 chave de fenda|🔨 martelo|🛠️ ferramentas arrumar|⛏️ picareta minecraft|🪓 machado|⚙️ engrenagem configuracao|🧲 ima|🔫 pistola dagua|💣 bomba|🔪 faca|🗡️ adaga|⚔️ espadas batalha|🛡️ escudo protecao|🏺 vaso|🔮 bola de cristal futuro|🧿 olho grego|💊 remedio|💉 injecao vacina|🩹 curativo|🩺 medico|🧬 dna|🔬 microscopio|🔭 telescopio|🧪 teste experimento|🚽 privada banheiro|🚿 chuveiro|🧼 sabonete|🧽 esponja|🧹 vassoura limpar|🧻 papel higienico|🪣 balde|🔑 chave|🗝️ chave antiga|🚪 porta|🪑 cadeira|🛋️ sofa|🛏️ cama|🖼️ quadro|🪞 espelho|🛍️ sacola compras|🛒 carrinho compras|📦 caixa pacote encomenda|✉️ carta|📧 email|📨 carta chegando|📝 anotacao lista|📄 documento|📊 grafico barras|📈 subindo crescendo grafico|📉 caindo grafico|📅 calendario data|📆 calendario|🗑️ lixo lixeira|📁 pasta|📋 prancheta|📌 alfinete fixado|📍 local alfinete|📎 clipe|✂️ tesoura|📏 regua|✏️ lapis|🖊️ caneta|🔍 lupa buscar procurar|🔒 trancado cadeado|🔓 aberto cadeado|📚 livros estudar|📖 livro lendo|🔖 marcador|📰 jornal noticia|📢 megafone aviso|📣 megafone|🔔 sino notificacao|🔕 sem som silencio|⏰ despertador|⏳ ampulheta esperando|⌛ ampulheta|🧳 mala viagem|👓 oculos|🕶️ oculos escuros|🥽 oculos protecao|🌂 guarda-chuva|👔 gravata social|👕 camiseta|👖 calca jeans|🧥 casaco|👗 vestido|👙 biquini|👟 tenis|👠 salto|🥾 bota|👑 coroa rei rainha dono|🎩 cartola|🧢 bone|🎓 formatura|💄 batom|💍 anel alianca|👜 bolsa|🎒 mochila|🗿 moai pedra serio|🛐 oracao|🚬 cigarro|⚰️ caixao morri|🪦 lapide rip`,
  simbolos: `
❤️ coracao amor vermelho|🧡 coracao laranja|💛 coracao amarelo|💚 coracao verde|💙 coracao azul|💜 coracao roxo|🖤 coracao preto|🤍 coracao branco|🤎 coracao marrom|💔 coracao partido|❤️‍🔥 coracao em chamas|❤️‍🩹 coracao curando|❣️ coracao exclamacao|💕 coracoes|💞 coracoes girando|💓 coracao batendo|💗 coracao crescendo|💖 coracao brilhando|💘 coracao flechado cupido|💝 coracao presente|💟 coracao|💋 beijo batom|💌 carta de amor|💯 cem por cento|💢 raiva|💥 explosao boom|💫 tontura estrela|💦 suor agua|💨 vento correndo|🕳️ buraco|💬 balao conversa|💭 pensamento|🗯️ balao raiva|💤 sono zzz|✅ feito check certo|☑️ check marcado|✔️ check certo|❌ errado nao x|❎ x|➕ mais|➖ menos|➗ dividir|✖️ vezes multiplicar|♾️ infinito|❓ pergunta duvida|❔ pergunta|❗ exclamacao atencao|❕ exclamacao|‼️ exclamacao dupla|⁉️ que pergunta exclamacao|⚠️ aviso cuidado|🚫 proibido|⛔ proibido pare|🛑 pare|🔞 dezoito adulto|♻️ reciclar|☢️ radioativo|☣️ biologico|☮️ paz|☯️ yin yang|✝️ cruz|☪️ lua crescente|🕉️ om|✡️ estrela de davi|♈ aries signo|♉ touro signo|♊ gemeos signo|♋ cancer signo|♌ leao signo|♍ virgem signo|♎ libra signo|♏ escorpiao signo|♐ sagitario signo|♑ capricornio signo|♒ aquario signo|♓ peixes signo|⬆️ cima seta|⬇️ baixo seta|⬅️ esquerda seta|➡️ direita seta|↩️ voltar responder|🔄 atualizar recarregar|🔁 repetir|🔀 aleatorio|▶️ play tocar|⏸️ pausa|⏹️ parar|⏭️ proxima|⏮️ anterior|🔊 som alto volume|🔇 mudo sem som|🔴 vermelho bola ao vivo|🟠 laranja bola|🟡 amarelo bola|🟢 verde bola online|🔵 azul bola|🟣 roxo bola|⚫ preto bola|⚪ branco bola|🟤 marrom bola|🟥 quadrado vermelho|🟩 quadrado verde|🟦 quadrado azul|⬛ quadrado preto|⬜ quadrado branco|🔶 losango laranja|🔷 losango azul|🔺 triangulo vermelho|0️⃣ zero|1️⃣ um|2️⃣ dois|3️⃣ tres|4️⃣ quatro|5️⃣ cinco|6️⃣ seis|7️⃣ sete|8️⃣ oito|9️⃣ nove|🔟 dez|🆗 ok|🆕 novo|🆒 legal|🆓 gratis|🆘 socorro ajuda|🔝 topo|🔜 em breve|©️ copyright|®️ registrado|™️ marca`,
};

export interface Emoji {
  char: string;
  words: string;
  /** aceita tom de pele */
  tone: boolean;
}
export interface EmojiGroup {
  id: string;
  label: string;
  items: Emoji[];
}

const LABEL: Record<string, string> = {
  carinhas: 'Carinhas',
  gente: 'Gente',
  natureza: 'Bichos e natureza',
  comida: 'Comida',
  diversao: 'Diversão',
  lugares: 'Lugares',
  coisas: 'Coisas',
  simbolos: 'Símbolos',
};

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** A fonte deste computador desenha o emoji? (compara com o quadradinho de "não tenho") */
function drawable() {
  const c = document.createElement('canvas');
  c.width = c.height = 20;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return () => true;
  g.font = '16px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
  g.textBaseline = 'top';
  const paint = (t: string) => {
    g.clearRect(0, 0, 20, 20);
    g.fillText(t, 0, 0);
    return g.getImageData(0, 0, 20, 20).data.join();
  };
  const missing = paint('\u{1FFFE}');
  return (t: string) => paint(t) !== missing;
}

let cache: EmojiGroup[] | null = null;
export function emojiGroups(): EmojiGroup[] {
  if (cache) return cache;
  const ok = drawable();
  cache = Object.entries(RAW).map(([id, raw]) => ({
    id,
    label: LABEL[id],
    items: raw
      .trim()
      .split('|')
      .flatMap((entry): Emoji[] => {
        const fresh = entry.startsWith('+');
        const at = entry.indexOf(' ');
        const char = entry.slice(fresh ? 1 : 0, at);
        if (fresh && !ok(char)) return [];
        return [{ char, words: fold(entry.slice(at + 1)), tone: /^\p{Emoji_Modifier_Base}/u.test(char) }];
      }),
  }));
  return cache;
}

/** Começo de palavra vale mais que o meio: "gol" acha o gol antes do "golfinho"... e ele também. */
export function searchEmoji(query: string): Emoji[] {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const scored: { e: Emoji; score: number }[] = [];
  for (const group of emojiGroups()) {
    for (const e of group.items) {
      const words = e.words.split(/[\s-]+/);
      let score = 0;
      for (const t of terms) {
        const hit = words.includes(t) ? 3 : words.some((w) => w.startsWith(t)) ? 2 : t.length > 2 && e.words.includes(t) ? 1 : 0;
        if (!hit) {
          score = 0;
          break;
        }
        score += hit;
      }
      if (score) scored.push({ e, score });
    }
  }
  return scored.sort((a, b) => b.score - a.score).map((x) => x.e);
}

// ------------------------------------------------------------ tom de pele --
export const TONES = ['', '\u{1F3FB}', '\u{1F3FC}', '\u{1F3FD}', '\u{1F3FE}', '\u{1F3FF}'] as const;
export const TONE_LABEL = ['Amarelo', 'Claro', 'Claro médio', 'Médio', 'Escuro médio', 'Escuro'] as const;

/** Põe o tom logo depois da pessoa (antes do que vier grudado, como a profissão). */
export function withTone(e: Pick<Emoji, 'char' | 'tone'>, tone: number): string {
  if (!e.tone || !TONES[tone]) return e.char;
  const [first, ...rest] = [...e.char];
  return first + TONES[tone] + rest.join('').replace(/^️/, '');
}

// ---------------------------------------------------------------- recentes --
const LS_RECENT = 'elo:emoji-recent';
const LS_TONE = 'elo:emoji-tone';
const RECENT_MAX = 24;
const FIRST = ['😂', '❤️', '👍', '😭', '🔥', '🙏', '👀', '💀'];

export function recentEmoji(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(LS_RECENT) ?? '[]');
    return Array.isArray(list) && list.length ? list.filter((x) => typeof x === 'string').slice(0, RECENT_MAX) : FIRST;
  } catch {
    return FIRST;
  }
}
export function rememberEmoji(char: string) {
  localStorage.setItem(LS_RECENT, JSON.stringify([char, ...recentEmoji().filter((x) => x !== char)].slice(0, RECENT_MAX)));
}
export const savedTone = () => Math.min(TONES.length - 1, Math.max(0, Number(localStorage.getItem(LS_TONE)) || 0));
export const saveTone = (tone: number) => localStorage.setItem(LS_TONE, String(tone));

// -------------------------------------------------------- mensagem só de emoji --
let only: RegExp | null | undefined;
/** Só emoji (até 12): a mensagem aparece grande. */
export function isJumbo(text: string): boolean {
  if (text.length > 160) return false;
  if (only === undefined) {
    try {
      only = new RegExp('^(?:\\p{RGI_Emoji}\\s*){1,12}$', 'v');
    } catch {
      only = null; // navegador antigo: mostra do tamanho normal
    }
  }
  return Boolean(only?.test(text.trim()));
}
