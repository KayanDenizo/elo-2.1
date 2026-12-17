// ============================================================================
// Contrato entre o app (src/) e o servidor (server/).
// Só tipos e constantes — importado pelos dois lados.
// ============================================================================

import type { ChatRoll } from './commands.ts';
import type { BotLevel } from './chessBot.ts';
import type { BoardRule, BoardState, Stroke } from './board.ts';
import type { SnakeDir, SnakeGame, SnakeTick } from './snake.ts';
import type { RpgCast, RpgConfig, RpgScene, RpgSheet, RpgToken } from './rpg.ts';

export type ID = string;

/** Muda quando as regras de uso mudam de verdade: quem já tem conta aceita de novo. */
export const TERMS_VERSION = 1;
/** Idade mínima das regras de uso. */
export const MIN_AGE = 18;

export const LIMITS = {
  usernameMin: 3,
  usernameMax: 24,
  displayNameMax: 32,
  /** apelido dentro de um servidor */
  nickMax: 32,
  /** partidas contra o robô que ficam guardadas */
  botGames: 100,
  passwordMin: 8,
  serverNameMax: 48,
  channelNameMax: 32,
  topicMax: 160,
  messageMax: 2000,
  /** quanto da mensagem original aparece em cima da resposta */
  replySnippet: 180,
  bioMax: 190,
  statusTextMax: 60,
  imageBytesMax: 96 * 1024,
  serversPerUser: 50,
  channelsPerServer: 60,
  voicePerChannel: 8,
  /** imagem enviada no chat (depois de o app comprimir) */
  attachmentBytesMax: 8 * 1024 * 1024,
  /** enquete: pergunta, de 2 a 10 opções e por quanto tempo fica aberta */
  pollQuestionMax: 200,
  pollOptionMax: 80,
  pollOptions: 10,
  pollHoursMax: 24 * 7,
  /** mensagens fixadas por canal ou conversa */
  pinsPerChannel: 50,
  /** recado de voz: até 3 minutos (Opus a 32 kbps dá uns 700 KB) */
  voiceSeconds: 180,
  voiceBytesMax: 3 * 1024 * 1024,
  /** barrinhas da forma do recado de voz */
  voicePeaks: 48,
  /** o trecho de música do edit do xeque-mate (WAV feito pelo app) */
  /** o trecho do edit (12 s) em WAV de 48 kHz, estéreo, cabe com folga */
  mateMusicBytesMax: 3 * 1024 * 1024,
  mateMusicSeconds: 13,
  /** um som do servidor (entrar, sair, mutar…) ou dos efeitos sonoros: WAV mono feito pelo app */
  soundBytesMax: 1024 * 1024,
  soundSeconds: 5,
  /** quantos efeitos sonoros cabem num servidor */
  soundboardMax: 40,
  soundNameMax: 32,
  /** emojis diferentes numa mensagem (cada um com quantas pessoas quiser) */
  reactionsPerMessage: 20,
  attachmentsPerMessage: 10,
  pinsPerUser: 30,
  reportDetailsMax: 500,
  blocksPerUser: 500,
  taskMax: 300,
  tasksPerChannel: 500,
  rolesPerServer: 30,
  roleNameMax: 24,
  /** GIF (ou WebP/PNG animado) de foto ou banner, guardado do jeito que veio */
  profileAnimBytesMax: 6 * 1024 * 1024,
  /** banner parado, já recortado pelo app */
  bannerBytesMax: 1024 * 1024,
} as const;

/** Banner do perfil: largura ÷ altura. O recorte é sempre nesse formato. */
export const BANNER_RATIO = 3;
/** Tamanho em que o app grava o banner parado (já recortado). */
export const BANNER_SIZE = { width: 960, height: 320 } as const;

/** Pedaço escolhido de uma imagem, em frações dela (0 a 1). */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Imagem do perfil guardada no servidor (banner, ou a foto animada).
 * O arquivo fica inteiro; o recorte é aplicado na hora de mostrar — é o
 * único jeito de cortar um GIF sem perder a animação.
 */
export interface ProfileMedia {
  /** id do upload */
  id: ID;
  url: string;
  width: number;
  height: number;
  crop: Crop;
  animated: boolean;
}

/** Motivos de denúncia, na ordem em que aparecem. */
export const REPORT_CATEGORIES = ['harassment', 'hate', 'violence', 'sexual', 'minors', 'illegal', 'impersonation', 'spam', 'other'] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];
export type ReportKind = 'message' | 'user' | 'server';

/**
 * Efeito de entrada/saída da sala de voz — cada pessoa escolhe o seu, e todo
 * mundo vê.
 *   portal      → o portal verde (com a cor escolhida)
 *   sandevistan → tempo desacelera, rastro de imagens coloridas
 *   roadrunner  → túnel pintado na parede; alguém passa reto por ele (bip-bip!)
 *   vergil      → cortes no espaço; a pessoa sai (e volta) por um rasgo
 */
export const VOICE_EFFECTS = ['portal', 'sandevistan', 'roadrunner', 'vergil'] as const;
export type VoiceEffect = (typeof VOICE_EFFECTS)[number];

/**
 * Os sons da sala que o servidor pode trocar pelos dele: entrar, sair, mutar,
 * desmutar e a entrada e a saída de cada efeito (quem usa Sandevistan entra
 * com o som de Sandevistan do servidor). Sem som escolhido, toca o da Sintonia.
 */
export const SERVER_SOUND_SLOTS = [
  'join',
  'leave',
  'mute',
  'unmute',
  'sandevistanJoin',
  'sandevistanLeave',
  'roadrunnerJoin',
  'roadrunnerLeave',
  'vergilJoin',
  'vergilLeave',
] as const;
export type ServerSoundSlot = (typeof SERVER_SOUND_SLOTS)[number];
export type ServerSounds = Partial<Record<ServerSoundSlot, { url: string; name: string }>>;

/** Um efeito sonoro do servidor: quem está na sala toca e todo mundo da sala ouve. */
export interface BoardSound {
  id: ID;
  name: string;
  emoji: string;
  /** relativa ao servidor (/uploads/…) */
  url: string;
  seconds: number;
  by: ID | null;
}

/** Cores de destaque que a pessoa pode escolher. Quentes e frias, nada neon. */
export const ACCENTS = [
  '#FFB020', // âmbar
  '#F2784B', // tijolo
  '#E5484D', // sinal
  '#D6409F', // magenta
  '#8E7CF0', // lavanda
  '#4C8DF6', // cobalto
  '#2FB7C4', // petróleo
  '#3DDC97', // fósforo
  '#9BC53D', // musgo
  '#C9B68C', // areia
] as const;

/**
 * Cores do portal de cada pessoa — é dele que ela "sai" quando entra numa
 * sala de voz. Verde portal é o padrão.
 */
export const PORTAL_COLORS = [
  '#8BE04E', // verde portal
  '#45D4C8', // ciano
  '#4C8DF6', // azul
  '#8E7CF0', // roxo
  '#D6409F', // magenta
  '#E5484D', // vermelho
  '#F2784B', // laranja
  '#FFB020', // âmbar
] as const;
export const DEFAULT_PORTAL_COLOR = PORTAL_COLORS[0];

/** Selo "Primeira turma": quem criou a conta até o fim de 2026, quando a Sintonia estava começando. */
export const FIRST_WAVE_UNTIL = Date.parse('2027-01-01T00:00:00-03:00');
export function isFirstWave(createdAt?: number) {
  return typeof createdAt === 'number' && createdAt > 0 && createdAt < FIRST_WAVE_UNTIL;
}
/** Mostra o selo: criou a conta a tempo e ninguém tirou. */
export function hasFirstWave(u: { createdAt?: number; firstWave?: boolean }) {
  return u.firstWave ?? isFirstWave(u.createdAt);
}

export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'offline';
/** tasks: lista de tarefas (marca, risca, como no Notion). No banco é um canal de texto com kind = 'tasks'. */
export type ChannelType = 'text' | 'voice' | 'tasks';
/**
 * Papel "de antes" (até a 3.10): o app antigo ainda decide o que mostrar por
 * ele. O servidor calcula a partir dos cargos (shared/perms.ts › legacyRole).
 */
export type Role = 'owner' | 'admin' | 'member';

/** Cargo do servidor. Quanto maior `position`, mais alto na hierarquia (1 = logo acima de "todos"). */
export interface ServerRole {
  id: ID;
  name: string;
  /** cor em hex, ou '' (sem cor) */
  color: string;
  position: number;
  /** permissões somadas (shared/perms.ts › PERM) */
  perms: number;
  /** aparece separado na lista de membros */
  hoist: boolean;
  /** qualquer membro pode marcar @Cargo (sem isso, só quem pode "chamar todo mundo") */
  mentionable: boolean;
}

/** Quem a mensagem chama de verdade (o servidor confere se o autor podia). */
export interface Mentions {
  users: ID[];
  roles: ID[];
  /** @todos */
  everyone: boolean;
  /** @online */
  online: boolean;
}

export interface PublicUser {
  id: ID;
  username: string;
  displayName: string;
  accent: string;
  avatar: string | null;
  /** Foto animada (GIF): roda quando abrem o perfil. `avatar` fica com o 1º quadro. */
  avatarAnim?: ProfileMedia | null;
  /** Banner do topo do perfil (parado ou animado). */
  banner?: ProfileMedia | null;
  bio: string;
  /** Recado curto ao lado do nome ("jogando CS", "de volta às 22h"). Vazio = nenhum. */
  statusText: string;
  /** Cor do portal de onde a pessoa sai ao entrar numa sala de voz (PORTAL_COLORS). */
  portalColor: string;
  /** Efeito de entrada/saída da sala de voz. */
  voiceEffect: VoiceEffect;
  createdAt: number;
  /** Elo do xadrez (shared/elo.ts); servidor antigo não manda */
  chessElo?: number;
  /** tem o selo "Primeira turma" (servidor antigo não manda: vale a data da conta) */
  firstWave?: boolean;
}

export interface Me extends PublicUser {
  /** cuida das denúncias deste servidor (ADMIN_USERS) */
  isAdmin: boolean;
  /** tem código de recuperação guardado */
  hasRecovery: boolean;
  /** última versão das regras de uso que aceitou (0 = nenhuma) */
  termsVersion: number;
}

/**
 * Até onde vai o meu sinal. all = todo mundo dos meus servidores; known = só
 * quem já recebeu mensagem minha no privado; none = ninguém.
 */
export type Reach = 'all' | 'known' | 'none';

/** Quem pode me ver e me chamar. Só eu recebo; para os outros, o servidor já aplica. */
export interface Privacy {
  /** quem me vê no ar */
  seen: Reach;
  /** quem pode me ligar */
  call: Reach;
  /** quem pode me mandar mensagem no privado (quem eu chamei sempre pode responder) */
  dm: Exclude<Reach, 'none'>;
  /** pausa total: apareço offline e nada me chama até esta hora (null = sem pausa) */
  pausedUntil: number | null;
}

/** Sem nada escolhido: tudo aberto, como sempre foi. */
export const OPEN_PRIVACY: Privacy = { seen: 'all', call: 'all', dm: 'all', pausedUntil: null };
/** A pausa mais curta e a mais longa que o servidor aceita. */
export const PAUSE_MS = { min: 60_000, max: 7 * 86_400_000 } as const;

export interface Channel {
  id: ID;
  serverId: ID;
  name: string;
  type: ChannelType;
  topic: string;
  position: number;
  lastMessageId: ID | null;
  /**
   * Canal fechado: só quem tem um destes cargos enxerga (e o dono e os
   * administradores, sempre). Sem o campo, é aberto para todos do servidor.
   * Quem não enxerga não recebe nada dele: nem o nome.
   */
  roles?: ID[];
}

/** Uma tarefa de um canal de lista de tarefas. */
export interface Task {
  id: ID;
  channelId: ID;
  text: string;
  done: boolean;
  doneBy: ID | null;
  doneAt: number | null;
  createdBy: ID | null;
  createdAt: number;
  position: number;
}

export interface Server {
  id: ID;
  name: string;
  ownerId: ID;
  accent: string;
  icon: string | null;
  createdAt: number;
  channels: Channel[];
  role: Role;
  /** cargos, do mais alto para o mais baixo (servidor antigo não manda) */
  roles?: ServerRole[];
  /** o que "todos" pode */
  basePerms?: number;
  /** a música e a imagem que o dono escolheu para o edit do xeque-mate */
  mate?: ServerMate;
  /** os sons da sala trocados pelo servidor (desde a 4.0) */
  sounds?: ServerSounds;
  /** os efeitos sonoros do servidor (desde a 4.0) */
  soundboard?: BoardSound[];
  /** o modo RPG (desde a 4.0). null = nunca foi ligado */
  rpg?: RpgConfig | null;
}

/** Onde fica o rosto na imagem do edit, em % do quadro: centro e raio. */
export interface MateFace {
  x: number;
  y: number;
  r: number;
}
/** O edit do xeque-mate do servidor. null = o da Sintonia. */
export interface ServerMate {
  music: { url: string; name: string } | null;
  /** a cena da mesa */
  image: { url: string; face: MateFace } | null;
  /** a cena da lousa (desde a 3.17.2; servidor antigo não manda) */
  wall?: { url: string; face: MateFace } | null;
  /** as cenas 3 e 4 (desde a 3.18.1) */
  shot3?: { url: string; face: MateFace } | null;
  shot4?: { url: string; face: MateFace } | null;
}

export interface Member {
  serverId: ID;
  userId: ID;
  role: Role;
  joinedAt: number;
  /** ids dos cargos da pessoa */
  roles?: ID[];
  /** apelido só deste servidor (aparece no lugar do nome) */
  nick?: string;
  /** o efeito sonoro que toca quando a pessoa entra numa sala deste servidor */
  entrySound?: ID;
}

/** Imagem enviada no chat. `url` é relativa ao servidor (/uploads/…). */
export interface Attachment {
  id: ID;
  url: string;
  mime: string;
  size: number;
  width: number;
  height: number;
  name: string;
  /** recado de voz: quanto dura */
  seconds?: number;
  /** recado de voz: a forma da onda, uma barrinha por byte (0–255), em base64 */
  peaks?: string;
}

/**
 * GIF da busca. O arquivo fica no serviço de GIFs; a mensagem guarda o endereço
 * do jeito que veio. `content` repete o endereço (o app antigo mostra o link).
 */
export interface Gif {
  url: string;
  width: number;
  height: number;
  title: string;
}

/** Registro de uma ligação no privado (quem ligou é quem "escreveu"). */
export interface CallLog {
  answered: boolean;
  /** quanto durou; 0 = ninguém atendeu */
  seconds: number;
}

/**
 * A mensagem que esta responde, do jeito que ela está agora (só o começo).
 * `authorId` nulo = a original foi apagada.
 */
export interface ReplyRef {
  id: ID;
  authorId: ID | null;
  text: string;
  /** quando não tem texto para mostrar */
  kind?: 'gif' | 'image' | 'call' | 'voice';
  /** quem escreveu a original foi avisado */
  ping?: boolean;
}

export interface Message {
  id: ID;
  /** canal do servidor ou conversa privada (DmThread.id) */
  channelId: ID;
  authorId: ID;
  content: string;
  createdAt: number;
  editedAt: number | null;
  attachments: Attachment[];
  /** só quando a mensagem chama alguém */
  mentions?: Mentions;
  gif?: Gif;
  call?: CallLog;
  reply?: ReplyRef;
  /** veio de um comando (/dado, /moeda...): o servidor sorteou */
  roll?: ChatRoll;
  /** reações, na ordem em que o primeiro de cada emoji chegou (servidor antigo não manda) */
  reactions?: Reaction[];
  /** fixada no canal ou na conversa */
  pinned?: Pinned;
  /** enquete: a pergunta e as opções (o texto da mensagem repete a pergunta) */
  poll?: Poll;
}

export interface Poll {
  question: string;
  options: { text: string; votes: ID[] }[];
  /** dá para marcar mais de uma */
  multi: boolean;
  /** fecha sozinha nessa hora (null = só quando quem criou encerrar) */
  closesAt: number | null;
  /** quem criou (ou a moderação) encerrou antes */
  closedAt: number | null;
}

/** A enquete já não aceita voto? */
export const pollClosed = (p: Pick<Poll, 'closesAt' | 'closedAt'>, now = Date.now()) => Boolean(p.closedAt || (p.closesAt && now >= p.closesAt));

/** Um emoji na mensagem e quem reagiu com ele, do primeiro ao último. */
export interface Pinned {
  /** quem fixou (null = a conta não existe mais) */
  by: ID | null;
  at: number;
}

export interface Reaction {
  emoji: string;
  users: ID[];
}

/** Conversa privada entre duas pessoas. `userId` é sempre a OUTRA pessoa. */
export interface DmThread {
  id: ID;
  userId: ID;
  createdAt: number;
  lastMessageId: ID | null;
}

export interface Invite {
  code: string;
  serverId: ID;
  uses: number;
  maxUses: number | null;
  expiresAt: number | null;
}

export interface InvitePreview {
  code: string;
  server: { id: ID; name: string; accent: string; icon: string | null; memberCount: number };
  alreadyMember: boolean;
}

/** Pessoa banida de um servidor. */
export interface ServerBan {
  user: PublicUser;
  reason: string;
  createdAt: number;
}

/** Denúncia como o admin vê. `snapshot` é o conteúdo na hora em que denunciaram. */
export interface Report {
  id: ID;
  kind: ReportKind;
  category: ReportCategory;
  details: string;
  createdAt: number;
  status: 'open' | 'removed' | 'suspended' | 'removed_suspended' | 'dismissed';
  resolvedAt: number | null;
  reporter: { id: ID; username: string; displayName: string } | null;
  target: { id: ID; username: string; displayName: string; suspended: boolean; isAdmin: boolean } | null;
  /** quantas denúncias abertas são sobre a mesma coisa */
  count: number;
  snapshot: {
    content?: string;
    attachments?: Attachment[];
    where?: string;
    createdAt?: number;
    displayName?: string;
    username?: string;
    bio?: string;
    statusText?: string;
    avatar?: string | null;
    avatarAnim?: string | null;
    banner?: string | null;
    serverName?: string;
    serverIcon?: string | null;
    memberCount?: number;
  };
  /** o conteúdo denunciado ainda existe */
  live: boolean;
}

export interface SuspendedUser {
  user: PublicUser;
  reason: string;
  suspendedAt: number;
}

/** O que acontece com cada servidor meu se eu apagar a conta. `heir` null = o servidor some. */
export interface DeletionPlan {
  servers: { id: ID; name: string; heir: string | null }[];
  messages: number;
  conversations: number;
}

export interface VoiceState {
  sessionId: ID;
  userId: ID;
  /** '' = ligação no privado (channelId é a conversa, DmThread.id) */
  serverId: ID;
  channelId: ID;
  muted: boolean;
  deafened: boolean;
  camera: boolean;
  streaming: boolean;
  joinedAt: number;
  /** o app desta pessoa sabe jogar pedra, papel e tesoura (apps antigos não mandam isto) */
  rps?: true;
  /** o app desta pessoa sabe jogar xadrez */
  chess?: true;
  /** o app desta pessoa tem a cobrinha */
  snake?: true;
  /** o app desta pessoa tem o quadro de ideias */
  board?: true;
}

// ----------------------------------------------- ligação no privado -----
// A conversa privada é a "sala": ligar é entrar nela pedindo para chamar a
// outra pessoa; atender é entrar também. A mídia vai direto entre as duas.

/** quanto tempo chama antes de desistir (ms) */
export const CALL_RING_MS = 40_000;

/**
 * Por que parou de chamar.
 * answered: atendeu · declined: recusou · cancelled: quem ligou desistiu · missed: não atendeu
 * offline: fora do ar · outdated: o app dela ainda não recebe ligação · unavailable: não dá para ligar para ela
 * ended: já em ligação, alguém desligou (ou caiu e não voltou)
 */
export type CallEnd = 'answered' | 'declined' | 'cancelled' | 'missed' | 'offline' | 'outdated' | 'unavailable' | 'ended';

// ------------------------------------------- pedra, papel e tesoura -----
// Duelo entre duas pessoas da MESMA sala de voz. O servidor é o juiz: guarda
// as jogadas e só mostra quando as duas chegaram (ou o tempo acabou).

export const RPS_MOVES = ['rock', 'paper', 'scissors'] as const;
export type RpsMove = (typeof RPS_MOVES)[number];
/** rodada única, melhor de 3 ou melhor de 5 */
export const RPS_FORMATS = [1, 3, 5] as const;
export type RpsFormat = (typeof RPS_FORMATS)[number];
/** quanto dura cada fase (ms) */
export const RPS_TIMES = { invite: 30_000, pick: 15_000, reveal: 3800, over: 25_000 } as const;

export interface RpsGame {
  id: ID;
  serverId: ID;
  channelId: ID;
  /** [quem desafiou, quem foi desafiado] */
  players: [ID, ID];
  bestOf: RpsFormat;
  /** esperando aceitar → escolhendo → mostrando a rodada → acabou (dá para pedir revanche) */
  phase: 'invite' | 'pick' | 'reveal' | 'over';
  round: number;
  /** muda a cada vez que se escolhe de novo (o round volta a 1 na revanche; este não) */
  turn: number;
  score: [number, number];
  /** quem já escolheu, sem dizer o quê */
  ready: [boolean, boolean];
  /** as jogadas: só em reveal e over. null = não jogou a tempo */
  picks: [RpsMove | null, RpsMove | null] | null;
  /** quem levou a rodada (reveal) ou a partida (over); null = empate */
  winner: 0 | 1 | null;
  /** quem pediu revanche */
  again: [boolean, boolean];
  /** fim da fase, no relógio do servidor */
  until: number;
}

/** declined: não quis · cancelled: quem chamou desistiu · expired: não respondeu · left: saiu no meio · idle: ninguém jogou · closed: já tinha acabado */
export type RpsEnd = 'declined' | 'cancelled' | 'expired' | 'left' | 'idle' | 'closed';

// -------------------------------------------------------------- xadrez -----
// Partida entre duas pessoas da MESMA sala de voz. O servidor confere cada
// lance com as regras (shared/chess.ts) e cuida do relógio; a sala assiste.

/** minutos para cada um; 0 = sem relógio */
export const CHESS_CLOCKS = [0, 3, 5, 10] as const;
export type ChessClock = (typeof CHESS_CLOCKS)[number];
/** convite, tela do resultado e quanto tempo sem lance (sem relógio) até a partida cair */
export const CHESS_TIMES = { invite: 30_000, over: 60_000, idle: 15 * 60_000 } as const;

export type ChessResult = 'mate' | 'resign' | 'time' | 'stalemate' | 'material' | 'fifty' | 'repetition' | 'agreement' | 'left' | 'idle';

/** Uma partida que acabou e ficou guardada, para rever. */
export interface ChessRecord {
  id: ID;
  endedAt: number;
  minutes: number;
  /** null = o robô (se tem `level`) ou uma conta que foi apagada */
  white: ID | null;
  black: ID | null;
  level: BotLevel | null;
  winner: 'w' | 'b' | null;
  reason: ChessResult;
  moves: string[];
}

export interface ChessGame {
  id: ID;
  serverId: ID;
  channelId: ID;
  /** [quem desafiou, quem foi desafiado] */
  players: [ID, ID];
  /** quem joga de brancas (0 ou 1); troca na revanche */
  white: 0 | 1;
  minutes: ChessClock;
  /** esperando aceitar → jogando → acabou (dá para pedir revanche) */
  phase: 'invite' | 'play' | 'over';
  fen: string;
  /** os lances em UCI ("e2e4", "e7e8q"), do primeiro ao último */
  moves: string[];
  /** tempo que sobrava para cada um (ms) quando começou a vez atual; null = sem relógio */
  clock: [number, number] | null;
  /** quando começou a vez de quem joga agora, no relógio do servidor */
  turnSince: number;
  /** quem ofereceu empate e espera resposta */
  drawOffer: 0 | 1 | null;
  /** como acabou: quem ganhou (null = empate) e por quê */
  result: { winner: 0 | 1 | null; reason: ChessResult } | null;
  /** quem pediu revanche */
  again: [boolean, boolean];
  /** fim do convite ou da tela de resultado */
  until: number;
  /** Elo de cada um quando começou e, se a partida valeu, depois do fim */
  elo?: { before: [number, number]; after: [number, number] | null } | null;
}

/** declined: não quis · cancelled: quem chamou desistiu · expired: não respondeu · left: saiu antes de começar · closed: fechou o resultado */
export type ChessEnd = 'declined' | 'cancelled' | 'expired' | 'left' | 'closed';

// ------------------------------------------------------------- rádio -----
// Música na sala de voz: a FILA é compartilhada (vive no servidor do Elo). O
// SOM sai de um destes dois jeitos:
//   · ouvir junto → cada pessoa com Premium ouve no próprio Spotify,
//     sincronizado (o app manda o Spotify dela tocar a mesma faixa);
//   · DJ          → o Spotify de UMA pessoa toca a fila e o app dela manda só
//     o som do Spotify pela chamada, numa trilha própria. Quem não tem
//     Premium (nem Spotify) ouve assim.

export type RepeatMode = 'off' | 'all' | 'one';

export interface Track {
  /** spotify:track:<22 caracteres> */
  uri: string;
  name: string;
  artists: string;
  album: string;
  image: string | null;
  durationMs: number;
}

export interface QueueItem extends Track {
  qid: ID;
  addedBy: ID;
}

export interface MusicState {
  channelId: ID;
  serverId: ID;
  queue: QueueItem[];
  /** posição na fila do que está tocando; -1 = nada */
  index: number;
  playing: boolean;
  /** posição da faixa no instante `at` (relógio do servidor) */
  positionMs: number;
  at: number;
  repeat: RepeatMode;
  /** quem é o DJ (o som vem pela chamada); null = cada um ouve no próprio Spotify */
  dj: ID | null;
}

export type MusicAction =
  | { action: 'play' }
  | { action: 'pause' }
  | { action: 'next' }
  | { action: 'prev' }
  | { action: 'seek'; positionMs: number }
  | { action: 'jump'; qid: ID }
  | { action: 'remove'; qid: ID }
  | { action: 'move'; qid: ID; to: number }
  | { action: 'repeat'; repeat: RepeatMode }
  | { action: 'clear' };

export const MUSIC_LIMITS = { queueMax: 100 } as const;

export interface IceConfig {
  iceServers: { urls: string | string[]; username?: string; credential?: string }[];
}

// ---------------------------------------------------------------- REST -----

export interface AuthResponse {
  token: string;
  user: Me;
  /** código de recuperação novo: só aparece esta vez */
  recoveryCode?: string;
}

export interface ApiError {
  error: string;
  message: string;
  field?: string;
}

// --------------------------------------------------------- WebSocket -------

/** O que o app manda para o servidor. */
export type ClientOp =
  /** features: o que este app sabe fazer (o servidor não oferece o resto a quem não sabe) */
  | { op: 'auth'; token: string; features?: string[] }
  | { op: 'ping' }
  | { op: 'presence'; status: Exclude<PresenceStatus, 'offline'> }
  /** a pessoa está olhando para esta janela? Se nenhuma estiver, a mensagem vai também como notificação */
  | { op: 'attention'; here: boolean }
  | { op: 'typing'; channelId: ID }
  /** call: só no privado. ring = chama a outra pessoa; answer = estou atendendo. */
  | { op: 'voice.join'; channelId: ID; call?: 'ring' | 'answer' }
  /** Recusar a ligação que está chamando. */
  | { op: 'call.decline'; threadId: ID }
  | { op: 'voice.leave' }
  | { op: 'voice.update'; muted: boolean; deafened: boolean; camera: boolean; streaming: boolean }
  /** Mover alguém (ou eu mesmo, em outra janela) para outra sala de voz do mesmo servidor. */
  | { op: 'voice.move'; sessionId: ID; channelId: ID }
  | { op: 'rtc.signal'; to: ID; data: RtcSignal }
  /** A conexão com essa pessoa travou: os dois lados jogam fora e ligam de novo. */
  | { op: 'rtc.reset'; to: ID }
  | { op: 'music.add'; channelId: ID; track: Track; next?: boolean }
  | ({ op: 'music.control'; channelId: ID } & MusicAction)
  | { op: 'music.dj'; channelId: ID; on: boolean }
  | { op: 'rps.challenge'; to: ID; bestOf: RpsFormat }
  | { op: 'rps.answer'; id: ID; accept: boolean }
  | { op: 'rps.pick'; id: ID; move: RpsMove }
  | { op: 'rps.again'; id: ID }
  | { op: 'rps.quit'; id: ID }
  | { op: 'chess.challenge'; to: ID; minutes: ChessClock }
  | { op: 'chess.answer'; id: ID; accept: boolean }
  | { op: 'chess.move'; id: ID; uci: string }
  | { op: 'chess.resign'; id: ID }
  /** true: oferece (ou aceita a oferta do outro) · false: recusa (ou retira a sua) */
  | { op: 'chess.draw'; id: ID; offer: boolean }
  | { op: 'chess.again'; id: ID }
  | { op: 'chess.quit'; id: ID }
  /** abre a arena da sala ou entra na que está aberta */
  | { op: 'snake.enter' }
  /** começa, ou joga outra rodada */
  | { op: 'snake.start' }
  | { op: 'snake.turn'; dir: SnakeDir }
  | { op: 'snake.quit' }
  /** abre o quadro de ideias da sala */
  | { op: 'board.open' }
  | { op: 'board.close' }
  | { op: 'board.rule'; rule: BoardRule; allowed: ID[] }
  | { op: 'board.add'; stroke: Omit<Stroke, 'by'> }
  /** o traço que ainda está sendo feito: só passa adiante, não fica guardado */
  | { op: 'board.live'; stroke: Omit<Stroke, 'by'> }
  | { op: 'board.erase'; ids: ID[] }
  | { op: 'board.clear' }
  /** toca um efeito sonoro para todo mundo da sala */
  | { op: 'soundboard.play'; soundId: ID };

/** Mensagens de sinalização WebRTC — o servidor só repassa. */
export type RtcSignal =
  | { kind: 'description'; description: { type: 'offer' | 'answer' | 'pranswer' | 'rollback'; sdp?: string } }
  | { kind: 'candidate'; candidate: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null } }
  | { kind: 'media'; voice: string | null; screen: string | null; radio?: string | null }
  /** quem mandou travou e recomeçou do zero: faça o mesmo */
  | { kind: 'reset' };

/** O que o servidor manda para o app. */
export type ServerEvent =
  | {
      t: 'ready';
      sessionId: ID;
      user: Me;
      servers: Server[];
      members: Member[];
      users: PublicUser[];
      presence: Record<ID, PresenceStatus>;
      voice: VoiceState[];
      ice: IceConfig;
      music: MusicState[];
      /** relógio do servidor, para alinhar a posição das músicas */
      now: number;
      /**
       * client id público do app do Spotify (null = rádio desligada neste servidor).
       * search: o servidor busca no catálogo (quem só põe música não precisa conectar).
       */
      spotify: { clientId: string; search: boolean } | null;
      /** versão do app publicada em /updates (null = nenhuma) */
      latestApp: string | null;
      /** conversas privadas da pessoa */
      dms: DmThread[];
      /** canais fixados no topo da lista (por pessoa), na ordem dela */
      pins: ID[];
      /** o canal de novidades da Sintonia, se a pessoa está no servidor dele (aparece com outra cor) */
      updatesChannel?: ID | null;
      /** quem eu bloqueei */
      blocked: ID[];
      /** quem pode me ver e me chamar (servidor antigo não manda) */
      privacy?: Privacy;
      /** denúncias esperando (só para quem é admin do servidor) */
      openReports: number;
      /** busca de GIFs: a chave do serviço (o app fala direto com ele); null = desligada */
      gifs?: { key: string } | null;
    }
  | { t: 'pong' }
  | { t: 'error'; message: string }
  | { t: 'message.create'; message: Message; author: PublicUser }
  | { t: 'message.update'; message: Message }
  | { t: 'message.delete'; channelId: ID; id: ID }
  | { t: 'typing'; channelId: ID; userId: ID }
  | { t: 'channel.create'; channel: Channel }
  | { t: 'channel.update'; channel: Channel }
  | { t: 'channel.delete'; serverId: ID; channelId: ID }
  | { t: 'task.upsert'; serverId: ID; task: Task }
  | { t: 'task.delete'; serverId: ID; channelId: ID; taskId: ID }
  | { t: 'server.create'; server: Server; members: Member[]; users: PublicUser[] }
  | { t: 'server.update'; server: Omit<Server, 'channels' | 'role' | 'roles' | 'basePerms'> }
  /** Cargos mudaram (criou, editou, apagou, reordenou ou mexeu em "todos"): a lista inteira. */
  | { t: 'roles.update'; serverId: ID; roles: ServerRole[]; basePerms: number }
  | { t: 'server.delete'; serverId: ID }
  | { t: 'member.add'; member: Member; user: PublicUser }
  | { t: 'member.update'; member: Member }
  | { t: 'soundboard.play'; channelId: ID; soundId: ID; userId: ID }
  | { t: 'member.remove'; serverId: ID; userId: ID }
  | { t: 'user.update'; user: PublicUser }
  | { t: 'presence'; userId: ID; status: PresenceStatus }
  | { t: 'voice.state'; state: VoiceState }
  | { t: 'voice.leave'; sessionId: ID; userId: ID; channelId: ID }
  | { t: 'voice.kicked'; reason: 'moved' | 'removed' }
  /** Alguém (dono/admin) me arrastou para outra sala: o app entra nela. */
  | { t: 'voice.move'; channelId: ID; by: ID }
  | { t: 'rtc.signal'; from: ID; fromUser: ID; data: RtcSignal }
  | { t: 'music.state'; state: MusicState; now: number; by?: ID; did?: string }
  | { t: 'music.clear'; channelId: ID }
  | { t: 'app.update'; version: string }
  | { t: 'dm.create'; thread: DmThread; user: PublicUser }
  /** Está chamando numa conversa privada (vai para quem ligou e para quem é chamado). */
  | { t: 'call.ring'; threadId: ID; from: ID; until: number }
  | { t: 'call.end'; threadId: ID; reason: CallEnd }
  | { t: 'pins.update'; pins: ID[] }
  | { t: 'blocks.update'; blocked: ID[] }
  | { t: 'privacy.update'; privacy: Privacy }
  /** Conta apagada: some com a pessoa, as mensagens e as conversas dela. */
  | { t: 'user.delete'; userId: ID }
  | { t: 'reports.update'; open: number }
  | { t: 'rps.state'; game: RpsGame }
  | { t: 'rps.end'; id: ID; channelId: ID; players: [ID, ID]; reason: RpsEnd; by: ID | null }
  | { t: 'chess.state'; game: ChessGame }
  | { t: 'chess.end'; id: ID; channelId: ID; players: [ID, ID]; reason: ChessEnd; by: ID | null }
  | { t: 'snake.state'; game: SnakeGame }
  | { t: 'snake.tick'; id: ID; step: SnakeTick }
  | { t: 'snake.end'; id: ID; channelId: ID }
  | { t: 'board.state'; board: BoardState }
  | { t: 'board.rule'; channelId: ID; host: ID; rule: BoardRule; allowed: ID[] }
  | { t: 'board.add'; channelId: ID; stroke: Stroke }
  | { t: 'board.live'; channelId: ID; stroke: Stroke }
  | { t: 'board.erase'; channelId: ID; ids: ID[] }
  | { t: 'board.clear'; channelId: ID }
  | { t: 'board.end'; channelId: ID }
  /** Modo RPG: uma ficha nova ou mudada (só chega para quem pode ver). */
  | { t: 'rpg.sheet'; serverId: ID; sheet: RpgSheet }
  | { t: 'rpg.sheet.delete'; serverId: ID; id: ID }
  /** Uma cena da mesa inteira (o mestre vê todas; os jogadores, a que está na mesa). */
  | { t: 'rpg.scene'; serverId: ID; scene: RpgScene }
  | { t: 'rpg.scene.delete'; serverId: ID; id: ID }
  /** Uma peça que andou ou mudou. */
  | { t: 'rpg.token'; serverId: ID; sceneId: ID; token: RpgToken }
  | { t: 'rpg.token.delete'; serverId: ID; sceneId: ID; id: ID }
  /** a biblioteca de personagens mudou (só vai para o mestre) */
  | { t: 'rpg.cast'; serverId: ID; cast: RpgCast[] }
  /** Alguém apontou um lugar do mapa. */
  | { t: 'rpg.ping'; serverId: ID; sceneId: ID; x: number; y: number; userId: ID };
