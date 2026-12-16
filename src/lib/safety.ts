// Bloquear, denunciar, banir, moderar e cuidar da própria conta.
import {
  TERMS_VERSION,
  type DeletionPlan,
  type ID,
  type Me,
  type PublicUser,
  type Report,
  type ReportCategory,
  type ReportKind,
  type ServerBan,
  type SuspendedUser,
} from '../../shared/protocol.ts';
import { api } from './api.ts';
import { signOut } from './actions.ts';
import { get, openModal, setState, toast } from './store.ts';

export const CATEGORY_LABEL: Record<ReportCategory, string> = {
  harassment: 'Assédio, ameaça ou perseguição',
  hate: 'Ódio ou preconceito',
  violence: 'Violência ou automutilação',
  sexual: 'Conteúdo sexual ou íntimo sem permissão',
  minors: 'Coloca criança ou adolescente em risco',
  illegal: 'Golpe, venda ilegal ou vírus',
  impersonation: 'Está fingindo ser outra pessoa',
  spam: 'Spam',
  other: 'Outro motivo',
};

/** Páginas públicas do servidor em que a pessoa está. */
export const termsUrl = () => `${get().serverUrl}/termos`;
export const privacyUrl = () => `${get().serverUrl}/privacidade`;

// ------------------------------------------------------------ bloquear ----
export async function setBlocked(userId: ID, on: boolean) {
  const name = get().users[userId]?.displayName ?? 'a pessoa';
  try {
    const { blocked } = await api<{ blocked: ID[] }>(on ? 'PUT' : 'DELETE', `/blocks/${userId}`);
    setState({ blocked });
    toast(on ? `Você bloqueou ${name}. Dá para desfazer em Conta e segurança.` : `Você desbloqueou ${name}.`, 'ok');
  } catch (err: any) {
    toast(err.message, 'error');
  }
}

// ------------------------------------------------ quem cuida do serviço ---
/** Tira (ou devolve) o selo "Primeira turma" de alguém. Só para ADMIN_USERS. */
export async function setFirstWave(userId: ID, on: boolean) {
  const name = get().users[userId]?.displayName ?? 'a pessoa';
  try {
    const { user } = await api<{ user: PublicUser }>('POST', `/admin/users/${userId}/first-wave`, { on });
    setState((s) => ({ users: { ...s.users, [user.id]: user } }));
    toast(on ? `${name} tem o selo de novo.` : `Selo tirado de ${name}.`, 'ok');
  } catch (err: any) {
    toast(err.message, 'error');
  }
}

/** Pergunta antes: explica o que muda. */
export function askBlock(userId: ID) {
  const name = get().users[userId]?.displayName ?? 'esta pessoa';
  openModal({
    kind: 'confirm',
    title: `Bloquear ${name}?`,
    body: 'Vocês não trocam mais mensagem privada, o que essa pessoa escreve nos canais fica escondido e a voz dela fica muda para você. Ela não é avisada.',
    confirm: 'Bloquear',
    danger: true,
    onConfirm: () => setBlocked(userId, true),
  });
}

// ----------------------------------------------------------- denunciar ----
export function sendReport(kind: ReportKind, id: ID, category: ReportCategory, details: string) {
  return api('POST', '/reports', { kind, id, category, details });
}

// --------------------------------------------------------------- banir ----
export const listBans = (serverId: ID) => api<{ bans: ServerBan[] }>('GET', `/servers/${serverId}/bans`).then((r) => r.bans);
export const banMember = (serverId: ID, userId: ID, reason: string) =>
  api<{ bans: ServerBan[] }>('POST', `/servers/${serverId}/bans`, { userId, reason }).then((r) => r.bans);
export const unbanMember = (serverId: ID, userId: ID) =>
  api<{ bans: ServerBan[] }>('DELETE', `/servers/${serverId}/bans/${userId}`).then((r) => r.bans);

// ------------------------------------------------- quem cuida do serviço --
export const listReports = (status: 'open' | 'closed') =>
  api<{ reports: Report[]; open: number }>('GET', `/admin/reports?status=${status}`).then((r) => {
    setState({ openReports: r.open });
    return r.reports;
  });
export const resolveReport = (id: ID, input: { remove: boolean; suspend: boolean; reason: string }) =>
  api<{ open: number }>('POST', `/admin/reports/${id}/resolve`, input).then((r) => setState({ openReports: r.open }));
export const listSuspended = () => api<{ users: SuspendedUser[] }>('GET', '/admin/suspended').then((r) => r.users);
export const unsuspend = (userId: ID) => api<{ users: SuspendedUser[] }>('DELETE', `/admin/suspended/${userId}`).then((r) => r.users);

// --------------------------------------------------------- minha conta ----
function mergeMe(patch: Partial<Me>) {
  setState((s) => (s.me ? { me: { ...s.me, ...patch } } : {}));
}

export async function acceptTerms() {
  const me = await api<Me>('POST', '/me/terms', { version: TERMS_VERSION });
  mergeMe({ termsVersion: me.termsVersion });
}

export async function newRecoveryCode(password: string) {
  const { recoveryCode } = await api<{ recoveryCode: string }>('POST', '/me/recovery', { password });
  mergeMe({ hasRecovery: true });
  return recoveryCode;
}

export async function downloadMyData() {
  const data = await api<unknown>('GET', '/me/export');
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `sintonia-${get().me?.username ?? 'dados'}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const deletionPlan = () => api<DeletionPlan>('GET', '/me/deletion');

export async function deleteAccount(password: string) {
  await api('POST', '/me/delete', { password });
  await signOut(false);
  toast('Sua conta foi apagada.', 'ok');
}
