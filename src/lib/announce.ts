// Avisos para leitor de tela (NVDA, Narrador, VoiceOver): uma região "ao
// vivo" invisível no fim da página. Quem enxerga não vê nada; quem usa
// leitor ouve "Fulano entrou na sala", sem precisar procurar.

import { settings } from './settings.ts';

let region: HTMLElement | null = null;
let timer = 0;

export function announce(text: string, kind: 'voice' | 'general' = 'general') {
  if (kind === 'voice' && !settings().announceVoice) return;
  if (!region) {
    region = document.createElement('div');
    region.className = 'sr-only';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.appendChild(region);
  }
  // esvazia e escreve de novo: o mesmo aviso duas vezes também é lido
  region.textContent = '';
  clearTimeout(timer);
  const el = region;
  timer = window.setTimeout(() => (el.textContent = text), 80);
}
