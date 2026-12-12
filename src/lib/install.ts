// Sintonia na tela de início do celular. No Android o navegador oferece a
// instalação e nós guardamos a oferta para o botão; no iPhone não existe botão
// para isso, só o caminho pelo menu Compartilhar, então a tela explica.
import { create } from 'zustand';
import { isApple, isInstalled, isTouch } from './device.ts';

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let offer: InstallPrompt | null = null;
export const useInstall = create<{ how: 'button' | 'share' | null }>(() => ({ how: null }));

export async function install() {
  const o = offer;
  if (!o) return;
  offer = null; // o navegador só deixa usar uma vez
  await o.prompt();
  useInstall.setState({ how: null });
}

export function startInstall() {
  if (window.eloDesktop || isInstalled()) return;
  if (isApple()) useInstall.setState({ how: 'share' });
  window.addEventListener('beforeinstallprompt', (e) => {
    if (!isTouch()) return; // no computador existe o aplicativo de verdade
    e.preventDefault();
    offer = e as InstallPrompt;
    useInstall.setState({ how: 'button' });
  });
  window.addEventListener('appinstalled', () => useInstall.setState({ how: null }));
}
