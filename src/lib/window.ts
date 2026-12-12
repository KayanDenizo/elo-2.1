/** Traz a Sintonia para a frente: clicaram numa notificação. No app, mesmo minimizada. */
export function bringToFront() {
  window.eloDesktop?.showWindow?.();
  window.focus();
}
