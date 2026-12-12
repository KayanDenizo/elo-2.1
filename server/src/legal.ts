// ============================================================================
// Regras de uso e política de privacidade (/termos e /privacidade).
//
// Cada frase daqui descreve o que o código faz hoje. Mudou o que é guardado,
// por quanto tempo ou quem recebe? Muda aqui também; se a mudança for para as
// regras, suba TERMS_VERSION em shared/protocol.ts (todo mundo aceita de novo).
// ============================================================================

import { MIN_AGE } from '../../shared/protocol.ts';
import { config } from './config.ts';

const UPDATED = '12 de dezembro de 2026';

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

function contact(subject: string) {
  if (!config.contactEmail) return 'use o botão Denunciar dentro da Sintonia';
  const mail = esc(config.contactEmail);
  return `escreva para <a href="mailto:${mail}?subject=${encodeURIComponent(subject)}">${mail}</a>`;
}

const operator = () => (config.operatorName ? esc(config.operatorName) : 'quem mantém este servidor da Sintonia');

function page(title: string, other: { href: string; label: string }, content: string) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="robots" content="noindex">
<title>${title} · Sintonia</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #101311; color: #b5beb6; font: 16px/1.65 'Segoe UI', system-ui, sans-serif; }
  header { border-bottom: 1px solid rgba(228,237,229,.1); }
  header, main, footer { padding: 24px max(24px, calc(50vw - 340px)); }
  header { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; }
  .mark { color: #e4ede5; font-weight: 700; font-size: 20px; text-decoration: none; letter-spacing: -.02em; }
  h1 { color: #e4ede5; font-size: 34px; line-height: 1.15; letter-spacing: -.02em; margin: 16px 0 4px; }
  h2 { color: #e4ede5; font-size: 18px; margin: 36px 0 8px; }
  p, ul { margin: 0 0 12px; }
  ul { padding-left: 20px; }
  li { margin-bottom: 6px; }
  li::marker { color: #8be04e; }
  b, strong { color: #e4ede5; font-weight: 600; }
  a { color: #8be04e; }
  .when { color: #7f897f; font-size: 14px; }
  footer { color: #7f897f; font-size: 14px; border-top: 1px solid rgba(228,237,229,.1); margin-top: 48px; }
</style>
</head>
<body>
<header><a class="mark" href="/">sintonia</a><a href="${other.href}">${other.label}</a></header>
<main>
<h1>${title}</h1>
<p class="when">Atualizada em ${UPDATED}</p>
${content}
</main>
<footer>Sintonia é mantida por ${operator()}. Para falar com a gente, ${contact('Sintonia')}.</footer>
</body>
</html>`;
}

export function termsPage() {
  return page(
    'Regras de uso',
    { href: '/privacidade', label: 'Política de privacidade' },
    `
<p>Ao criar uma conta, você concorda com estas regras. Elas valem para tudo que você publica ou transmite na Sintonia:
mensagens, imagens, nome, foto, recado, voz, câmera e tela.</p>

<h2>Quem pode usar</h2>
<p>Você precisa ter <b>${MIN_AGE} anos ou mais</b>.</p>

<h2>O que não pode</h2>
<ul>
  <li>Assediar, ameaçar, perseguir ou humilhar alguém.</li>
  <li>Atacar pessoas por raça, cor, etnia, religião, origem, deficiência, gênero ou orientação sexual.</li>
  <li>Qualquer conteúdo sexual que envolva menores de 18 anos. A conta é suspensa e o caso vai para as autoridades.</li>
  <li>Publicar imagem íntima de alguém sem a permissão da pessoa.</li>
  <li>Incentivar violência, automutilação ou terrorismo.</li>
  <li>Vender ou divulgar coisa ilegal, aplicar golpe ou espalhar programa malicioso.</li>
  <li>Expor dados pessoais de outra pessoa, como endereço, documento ou telefone.</li>
  <li>Fingir ser outra pessoa ou empresa.</li>
  <li>Mandar spam, criar contas em série ou tentar derrubar o serviço.</li>
  <li>Publicar ou transmitir conteúdo que você não tem direito de usar.</li>
</ul>

<h2>Denunciar e se proteger</h2>
<ul>
  <li><b>Denunciar:</b> clique com o botão direito numa mensagem, pessoa ou servidor e escolha Denunciar. Quem cuida do serviço recebe, avalia e pode apagar o conteúdo ou suspender a conta. A pessoa denunciada não fica sabendo quem denunciou.</li>
  <li><b>Bloquear:</b> a pessoa bloqueada não manda mais mensagem privada para você, as mensagens dela ficam escondidas e a voz dela é silenciada para você.</li>
  <li><b>Banir:</b> donos e administradores podem remover e banir pessoas dos servidores que cuidam.</li>
</ul>
<p>Para pedir a retirada de um conteúdo sem ter conta, ${contact('Retirada de conteúdo')}.</p>

<h2>O que acontece com quem descumpre</h2>
<p>Dependendo da gravidade, apagamos o conteúdo, removemos o servidor ou suspendemos a conta. Se você achar que erramos, ${contact('Contestar suspensão')}.</p>

<h2>Seu conteúdo</h2>
<p>O que você publica continua seu. Você só permite que a Sintonia guarde e mostre isso às pessoas com quem você compartilhou.</p>

<h2>O serviço</h2>
<p>A Sintonia é oferecida de graça e como está. Pode sair do ar, perder dados ou acabar. Quando as regras mudarem de verdade, o app pede para você aceitar de novo.</p>
<p>Você pode apagar sua conta quando quiser, em Configurações, Conta e segurança.</p>
`,
  );
}

export function privacyPage() {
  const turn = config.turn.urls.length > 0;
  return page(
    'Política de privacidade',
    { href: '/termos', label: 'Regras de uso' },
    `
<p>O que a Sintonia guarda, por quê, quem recebe e como você controla. Responsável pelos dados: ${operator()}.</p>

<h2>O que fica guardado no servidor</h2>
<ul>
  <li><b>Conta:</b> nome de usuário, nome de exibição, data de criação e um resumo criptográfico da senha (scrypt). A senha em si não é guardada. Não pedimos e-mail nem telefone.</li>
  <li><b>Perfil:</b> o que você preencher, como foto, recado, texto sobre você, cores e efeito de entrada.</li>
  <li><b>Mensagens e imagens</b> que você manda em canais e conversas privadas, com data e hora.</li>
  <li><b>Servidores</b> de que você participa, seu papel neles, canais fixados, bloqueios e banimentos.</li>
  <li><b>Suas escolhas de privacidade:</b> quem pode te ver e te chamar, e até quando vai a pausa.</li>
  <li><b>Partidas de xadrez</b> que você terminou: os lances, o resultado e com quem foi. Só quem jogou consegue rever. Contra o robô, ficam as últimas 100.</li>
  <li><b>Quadros de ideias</b> das salas de voz: os desenhos e textos, e quem fez cada um, até alguém apagar.</li>
  <li><b>Sessões:</b> quando você entrou, quando usou por último e o tipo de aparelho ou navegador.</li>
  <li><b>Avisos com a Sintonia fechada</b>, só se você ligar: o endereço que o seu navegador cria para entregar notificações naquele aparelho. Some ao desligar ou sair da conta.</li>
  <li><b>Denúncias</b> que você faz, com uma cópia do conteúdo denunciado.</li>
</ul>
<p>As mensagens viajam criptografadas até o servidor (HTTPS), mas <b>não são criptografadas de ponta a ponta</b>: quem mantém o servidor tem acesso técnico ao banco de dados.
No app, quem cuida das denúncias só vê o conteúdo que foi denunciado. As imagens ficam em endereços longos e aleatórios: quem tiver o link de uma imagem consegue abri-la.</p>

<h2>O que não fica guardado</h2>
<ul>
  <li><b>Voz, câmera e transmissão de tela</b> não são gravadas.</li>
  <li>O <b>endereço IP</b> é usado na memória, por alguns minutos, para limitar abuso. Ele não vai para o banco de dados da Sintonia.</li>
  <li>Não há anúncios, rastreadores nem venda de dados.</li>
</ul>

<h2>Nas chamadas, as outras pessoas podem ver seu IP</h2>
<p>A voz e o vídeo vão direto entre os computadores de quem está na sala. Por isso, <b>quem está na mesma sala de voz consegue descobrir o seu endereço IP</b>, que indica sua região aproximada. Entre em salas só com quem você confia.</p>

<h2>Quem mais recebe dados</h2>
<ul>
  <li><b>As pessoas</b> dos seus servidores e conversas veem seu perfil, se você está on-line e o que você publica para elas.</li>
  <li><b>Fly.io</b> hospeda o servidor, em São Paulo. Ela processa o tráfego e mantém cópias de segurança do disco por alguns dias.</li>
  <li><b>Servidores de conexão de voz</b> ${turn ? '(STUN do Google e o TURN configurado neste servidor)' : '(STUN do Google)'} recebem seu IP para montar a chamada${turn ? '. O TURN repassa a voz criptografada quando a conexão direta não funciona' : ''}.</li>
  ${config.spotifyClientId ? '<li><b>Spotify:</b> as buscas de música vão para o Spotify. Se você conectar sua conta, o acesso fica guardado só no seu computador e pode ser desfeito em Configurações.</li>' : ''}
  ${config.klipyKey ? '<li><b>Klipy:</b> a busca de GIFs vai direto do seu aparelho para o serviço Klipy, com um código sorteado no lugar do seu nome. Ver um GIF no chat também baixa a imagem de lá. Com isso, a Klipy vê seu endereço IP e o que você buscou.</li>' : ''}
  <li><b>O serviço de notificações do seu navegador</b> (Google, Apple, Mozilla ou Microsoft), só se você ligar os avisos com a Sintonia fechada. O aviso vai cifrado para o seu aparelho: o serviço sabe que chegou um, e quando, mas não consegue ler.</li>
  <li><b>Autoridades</b>, quando a lei obrigar.</li>
</ul>

<h2>Por que usamos</h2>
<p>Para fazer o serviço funcionar (executar o que você pediu ao criar a conta) e para segurança: evitar abuso, avaliar denúncias e cumprir a lei.</p>

<h2>Por quanto tempo</h2>
<ul>
  <li>Conta, mensagens e imagens: até você apagar.</li>
  <li>Sessão sem uso: perde a validade depois de ${config.sessionDays} dias.</li>
  <li>Denúncia respondida: 180 dias.</li>
  <li>Imagem de mensagem apagada: some do disco em seguida. Se tiver sido denunciada, fica até alguém avaliar.</li>
</ul>

<h2>O que você controla</h2>
<p>Tudo em Configurações, Conta e segurança:</p>
<ul>
  <li><b>Baixar seus dados</b> em um arquivo.</li>
  <li><b>Apagar a conta.</b> Na hora, somem sua conta, suas mensagens, suas imagens e suas conversas privadas, para todo mundo. Denúncias já feitas ficam até o prazo acima. Cópias de segurança da hospedagem se apagam sozinhas em alguns dias.</li>
  <li><b>Corrigir</b> o perfil e <b>apagar ou editar</b> cada mensagem.</li>
  <li><b>Bloquear</b> pessoas.</li>
</ul>
<p>Microfone, câmera e tela só são usados quando você liga. Para qualquer outro direito da LGPD, ${contact('Meus dados')}.</p>

<h2>Menores de idade</h2>
<p>A Sintonia é para quem tem ${MIN_AGE} anos ou mais. Se souber de uma conta de menor, avise: ${contact('Conta de menor')}.</p>
`,
  );
}
