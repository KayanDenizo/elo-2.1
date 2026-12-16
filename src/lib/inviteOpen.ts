// Chegou por um link de convite: abre o "Entrar com convite" já com o código.
//
//   navegador: /app/#convite=K7Q2X9MB (o botão "Entrar pelo navegador" da página)
//   app do PC: sintonia://convite/K7Q2X9MB (o botão "Abrir na Sintonia")
//
// O código fica guardado até a pessoa estar dentro da conta: quem ainda não
// tem conta cria, entra, e o convite aparece em seguida.
import { cleanInviteCode, INVITE_CODE_LENGTH } from '../../shared/invite.ts';
import { get, openModal, useStore } from './store.ts';

const KEY = 'sintonia-convite';
let pending: string | null = null;

function keep(code: string) {
  const clean = cleanInviteCode(code);
  if (clean.length !== INVITE_CODE_LENGTH) return;
  pending = clean;
  try {
    sessionStorage.setItem(KEY, clean);
  } catch {}
  tryOpen();
}

function tryOpen() {
  const s = get();
  if (!pending || !s.token || !s.me || s.connection === 'connecting') return;
  // outra janela aberta por cima: espera ela fechar
  if (s.modal && s.modal.kind !== 'join-server') return;
  const code = pending;
  pending = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
  openModal({ kind: 'join-server', code });
}

/** Tem convite esperando a pessoa entrar na conta? (a tela de entrar avisa) */
export const hasPendingInvite = () => Boolean(pending);

export function startInviteOpen() {
  try {
    pending = sessionStorage.getItem(KEY);
  } catch {}
  const m = /[#&?]convite=([A-Za-z0-9-]{8,9})/.exec(location.hash + location.search);
  if (m) {
    keep(m[1]!);
    // tira o código do endereço (recarregar não abre de novo)
    history.replaceState(history.state, '', location.pathname);
  }
  window.eloDesktop?.onOpenInvite?.((code) => keep(code));
  useStore.subscribe(() => pending && tryOpen());
  tryOpen();
}
