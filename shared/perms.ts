// ============================================================================
// Cargos e permissões: a conta é a mesma no servidor (que decide) e no app
// (que só esconde o que a pessoa não pode fazer).
//
// Hierarquia: o dono fica acima de tudo; depois os cargos, do mais alto
// (maior `position`) para o mais baixo; embaixo de todos, "todos" (basePerms),
// que vale para qualquer membro. Cargos só SOMAM permissões.
//
// Mexer em alguém (expulsar, banir, dar ou tirar cargo) só vale para quem está
// ABAIXO do seu cargo mais alto. Empate não vale.
// ============================================================================
import type { ID, Mentions, ServerRole } from './protocol.ts';

export const PERM = {
  admin: 1 << 0,
  manageServer: 1 << 1,
  manageRoles: 1 << 2,
  manageChannels: 1 << 3,
  invite: 1 << 4,
  kick: 1 << 5,
  ban: 1 << 6,
  send: 1 << 7,
  attach: 1 << 8,
  manageMessages: 1 << 9,
  mentionAll: 1 << 10,
  manageTasks: 1 << 11,
  connect: 1 << 12,
  moveMembers: 1 << 13,
  manageNicks: 1 << 14,
  /** tocar efeitos sonoros na sala (desde a 4.0) */
  soundboard: 1 << 15,
  /** adicionar e tirar efeitos sonoros e trocar os sons da sala (desde a 4.0) */
  manageSounds: 1 << 16,
  /** mestre do modo RPG: liga o modo, monta o modelo, mexe em qualquer ficha e na mesa (desde a 4.0) */
  rpgMaster: 1 << 17,
} as const;

export type PermKey = keyof typeof PERM;
export const ALL_PERMS = Object.values(PERM).reduce((a, b) => a | b, 0);

/** O que "todos" já pode num servidor novo: o de sempre de um grupo de amigos. */
export const DEFAULT_BASE_PERMS = PERM.invite | PERM.send | PERM.attach | PERM.mentionAll | PERM.connect | PERM.soundboard;

/** Permissões que o app antigo (até a 3.10) entendia como "admin". */
export const LEGACY_ADMIN =
  PERM.admin | PERM.manageServer | PERM.manageRoles | PERM.manageChannels | PERM.kick | PERM.ban | PERM.manageMessages | PERM.moveMembers;

/** Texto de cada permissão, na ordem em que aparece no editor de cargos. */
export const PERM_GROUPS: { title: string; perms: { key: PermKey; label: string; hint: string }[] }[] = [
  {
    title: 'Servidor',
    perms: [
      { key: 'admin', label: 'Administrador', hint: 'Pode tudo, menos mexer em quem está acima na hierarquia. Dê com cuidado.' },
      { key: 'manageServer', label: 'Editar o servidor', hint: 'Muda o nome, o ícone e a cor do servidor.' },
      { key: 'manageRoles', label: 'Cuidar dos cargos', hint: 'Cria e edita cargos abaixo do seu e dá esses cargos para as pessoas.' },
      { key: 'manageChannels', label: 'Cuidar dos canais', hint: 'Cria, edita, apaga e reorganiza canais.' },
      { key: 'invite', label: 'Convidar pessoas', hint: 'Gera links de convite.' },
      { key: 'manageNicks', label: 'Mudar apelidos', hint: 'Troca o apelido de quem está abaixo na hierarquia. O próprio apelido todo mundo muda.' },
      { key: 'kick', label: 'Expulsar', hint: 'Tira pessoas do servidor. Elas voltam se ganharem outro convite.' },
      { key: 'ban', label: 'Banir', hint: 'Tira a pessoa e impede que ela volte.' },
    ],
  },
  {
    title: 'Conversa',
    perms: [
      { key: 'send', label: 'Escrever', hint: 'Manda mensagens nos canais e no chat das salas, e adiciona tarefas.' },
      { key: 'attach', label: 'Mandar imagens', hint: 'Anexa imagens nas mensagens.' },
      { key: 'mentionAll', label: 'Chamar todo mundo', hint: 'Usa @todos e @online, e marca cargos que estão fechados para marcação.' },
      { key: 'manageMessages', label: 'Apagar mensagens dos outros', hint: 'Remove qualquer mensagem dos canais.' },
      { key: 'manageTasks', label: 'Organizar tarefas', hint: 'Edita, apaga e muda de lugar tarefas criadas por outras pessoas.' },
    ],
  },
  {
    title: 'Voz',
    perms: [
      { key: 'connect', label: 'Entrar nas salas', hint: 'Entra nas salas de voz.' },
      { key: 'moveMembers', label: 'Mover pessoas', hint: 'Arrasta quem está numa sala para outra.' },
      { key: 'soundboard', label: 'Tocar efeitos sonoros', hint: 'Toca os efeitos sonoros do servidor para todo mundo da sala.' },
      { key: 'manageSounds', label: 'Cuidar dos sons', hint: 'Adiciona e tira efeitos sonoros e troca os sons de entrar, sair e mutar do servidor.' },
    ],
  },
  {
    title: 'RPG',
    perms: [
      { key: 'rpgMaster', label: 'Mestre do RPG', hint: 'Liga o modo RPG, monta o modelo de ficha, mexe em qualquer ficha, controla a mesa e vê o que está escondido.' },
    ],
  },
];

/** Pontos de partida do botão "Novo cargo". */
export const ROLE_PRESETS: { key: string; name: string; color: string; perms: number; hint: string }[] = [
  {
    key: 'mod',
    name: 'Moderação',
    color: '#E5484D',
    perms: PERM.kick | PERM.ban | PERM.manageMessages | PERM.moveMembers | PERM.manageTasks | PERM.mentionAll | PERM.manageNicks,
    hint: 'expulsa, bane, apaga mensagens',
  },
  { key: 'org', name: 'Organização', color: '#4C8DF6', perms: PERM.manageChannels | PERM.manageTasks, hint: 'canais e tarefas' },
  { key: 'tag', name: 'Destaque', color: '#FFB020', perms: 0, hint: 'só a cor e o lugar na lista' },
  { key: 'blank', name: 'Cargo novo', color: '', perms: 0, hint: 'sem cor e sem permissão' },
];

export interface PermContext {
  ownerId: ID;
  basePerms: number;
  roles: ServerRole[];
}

export const hasPerm = (perms: number, key: PermKey) => (perms & PERM.admin) !== 0 || (perms & PERM[key]) !== 0;

/** Tudo que alguém pode no servidor (o dono e o Administrador podem tudo). */
export function permsOf(ctx: PermContext, userId: ID, roleIds: readonly ID[]): number {
  if (userId === ctx.ownerId) return ALL_PERMS;
  let p = ctx.basePerms;
  for (const r of ctx.roles) if (roleIds.includes(r.id)) p |= r.perms;
  return p & PERM.admin ? ALL_PERMS : p & ALL_PERMS;
}

/** A pessoa enxerga este canal? (aberto, ou fechado com um cargo dela, ou dono/administrador) */
export function canSeeChannel(ctx: PermContext, channel: { roles?: readonly ID[] }, userId: ID, roleIds: readonly ID[]): boolean {
  if (!channel.roles) return true;
  return channel.roles.some((r) => roleIds.includes(r)) || hasPerm(permsOf(ctx, userId, roleIds), 'admin');
}

/** Altura na hierarquia: o maior cargo da pessoa (0 = só "todos"; dono = infinito). */
export function topOf(ctx: PermContext, userId: ID, roleIds: readonly ID[]): number {
  if (userId === ctx.ownerId) return Infinity;
  let top = 0;
  for (const r of ctx.roles) if (roleIds.includes(r.id) && r.position > top) top = r.position;
  return top;
}

/** O papel que o app antigo entende: dono, admin (quem cuida de algo) ou membro. */
export function legacyRole(ctx: PermContext, userId: ID, roleIds: readonly ID[]): 'owner' | 'admin' | 'member' {
  if (userId === ctx.ownerId) return 'owner';
  return permsOf(ctx, userId, roleIds) & LEGACY_ADMIN ? 'admin' : 'member';
}

/** Cargos do mais alto para o mais baixo. */
export const byHierarchy = (roles: readonly ServerRole[]) => [...roles].sort((a, b) => b.position - a.position);

// ------------------------------------------------------------- menções --
// No texto da mensagem:
//   @nome-de-usuário   uma pessoa
//   @todos / @online   todo mundo do servidor / quem está no ar
//   <@&id>             um cargo (o app mostra "@Nome do cargo" enquanto escreve)

export const SPECIAL_MENTIONS = ['todos', 'online'] as const;
/** Nomes que não podem virar usuário: seriam confundidos com as menções especiais. */
export const RESERVED_USERNAMES = ['todos', 'online', 'everyone', 'here'];

const ROLE_TOKEN = /<@&([A-Za-z0-9_-]{1,64})>/g;
const SPECIAL = /(^|[^\w@&])@(todos|online)(?!\w|\.\w)/gi;
const USER = /(^|[^\w@&<])@([a-z0-9_.]{3,24})/gi;

/** Menção dentro de `código` ou ```bloco``` não chama ninguém. */
export function stripCode(text: string) {
  return text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]+`/g, ' ');
}

/** O que o texto tenta chamar (o servidor ainda confere quem existe e quem pode). */
export function parseMentions(text: string) {
  const clean = stripCode(text);
  const roles = new Set<ID>();
  for (const m of clean.matchAll(ROLE_TOKEN)) roles.add(m[1]);
  let everyone = false;
  let online = false;
  for (const m of clean.matchAll(SPECIAL)) {
    if (m[2].toLowerCase() === 'todos') everyone = true;
    else online = true;
  }
  const usernames = new Set<string>();
  for (const m of clean.replace(ROLE_TOKEN, ' ').matchAll(USER)) {
    const name = m[2].toLowerCase();
    if ((SPECIAL_MENTIONS as readonly string[]).includes(name)) continue;
    usernames.add(name);
    // "@kayan." no fim da frase: o ponto pode ser só pontuação
    const trimmed = name.replace(/\.+$/, '');
    if (trimmed !== name && trimmed.length >= 3) usernames.add(trimmed);
  }
  return { usernames: [...usernames], roles: [...roles], everyone, online };
}

export const hasMentions = (m: Mentions | undefined | null) =>
  Boolean(m && (m.everyone || m.online || m.users.length || m.roles.length));

/** A mensagem chama esta pessoa? (@online conta para quem está vendo agora) */
export function mentionsUser(m: Mentions | undefined | null, userId: ID, roleIds: readonly ID[]) {
  if (!m) return false;
  return m.everyone || m.online || m.users.includes(userId) || m.roles.some((r) => roleIds.includes(r));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Enquanto escreve, o cargo aparece como "@Nome"; na hora de mandar vira <@&id>. */
export function encodeRoleMentions(text: string, roles: readonly Pick<ServerRole, 'id' | 'name'>[], usernames: readonly string[] = []) {
  const taken = new Set(usernames.map((u) => u.toLowerCase()));
  const sorted = [...roles].filter((r) => r.name.trim()).sort((a, b) => b.name.length - a.name.length);
  let out = text;
  for (const r of sorted) {
    // nome de cargo igual a um @usuário: fica a pessoa
    if (taken.has(r.name.toLowerCase())) continue;
    const re = new RegExp(`(^|[^\\p{L}\\p{N}_@&])@${escapeRe(r.name)}(?![\\p{L}\\p{N}_])`, 'giu');
    out = out.replace(re, (_all, pre: string) => `${pre}<@&${r.id}>`);
  }
  return out;
}

/** O contrário: para editar uma mensagem, o cargo volta a ser "@Nome". */
export function decodeRoleMentions(text: string, roles: readonly Pick<ServerRole, 'id' | 'name'>[]) {
  return text.replace(ROLE_TOKEN, (all, id: string) => {
    const r = roles.find((x) => x.id === id);
    return r ? `@${r.name}` : all;
  });
}

/** Nome de cargo: sem @ e sem < >, para não virar menção sem querer. */
export function cleanRoleName(name: string) {
  return name.replace(/[@<>]/g, '').replace(/\s+/g, ' ').trim();
}
