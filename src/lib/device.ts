// Em que tipo de tela a Sintonia está rodando agora. É a única resposta para
// "é celular?": o código pergunta aqui e o CSS usa as classes que isto põe no
// <html> (phone, flat, touch, narrow). Girar o aparelho ou arrastar a borda da janela
// muda na hora.
import { create } from 'zustand';

const QUERIES = {
  /** uma tela por vez: a lista, ou a conversa */
  phone: '(max-width: 760px)',
  /** dedo, e não mouse */
  touch: '(hover: none) and (pointer: coarse)',
  /** não cabe a coluna de membros ao lado: ela vira gaveta */
  narrow: '(max-width: 1180px)',
} as const;

type Query = keyof typeof QUERIES;
/** `flat`: celular deitado. É celular do mesmo jeito, só que o que falta é altura. */
type Device = Record<Query | 'flat', boolean>;

const lists = Object.fromEntries(Object.entries(QUERIES).map(([k, q]) => [k, window.matchMedia(q)])) as Record<Query, MediaQueryList>;
const read = (): Device => {
  const { phone, touch, narrow } = lists;
  // pela tela, e não pela janela: num tablet o teclado aberto também deixa pouca altura
  const small = touch.matches && Math.min(screen.width, screen.height) <= 500;
  return { phone: phone.matches || small, flat: small && innerWidth > 500, touch: touch.matches, narrow: narrow.matches };
};

export const useDevice = create<Device>(read);

export const isPhone = () => useDevice.getState().phone;
export const isTouch = () => useDevice.getState().touch;
export const isNarrow = () => useDevice.getState().narrow;
/** Menus e janelas sobem da beirada de baixo, ao alcance do polegar. */
export const useSheets = () => useDevice((s) => s.phone || s.touch);

/** Aberta como app, pelo ícone na tela de início. */
export const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** iPhone e iPad (o iPad se apresenta como Mac, mas com tela de toque). */
export const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function startDevice() {
  const root = document.documentElement;
  const apply = () => {
    const now = read();
    for (const [k, on] of Object.entries(now)) root.classList.toggle(k, on);
    useDevice.setState(now);
  };
  apply();
  for (const list of Object.values(lists)) list.addEventListener('change', apply);
  window.addEventListener('resize', apply);

  // No iPhone o teclado cobre a página em vez de encolhê-la: a altura que sobra
  // vai para --app-h, e o campo de escrever continua logo acima dele.
  const vv = window.visualViewport;
  if (!vv || window.eloDesktop) return;
  const fit = () => {
    const covered = isTouch() && vv.scale < 1.05 && window.innerHeight - vv.height > 120;
    if (covered) {
      root.style.setProperty('--app-h', `${Math.round(vv.height)}px`);
      if (window.scrollY) window.scrollTo(0, 0);
    } else root.style.removeProperty('--app-h');
    root.classList.toggle('keyboard', covered);
  };
  vv.addEventListener('resize', fit);
  vv.addEventListener('scroll', fit);
}

/** Dá para transmitir a tela daqui? No celular o navegador não deixa (o Android finge que sim). */
export const canShareScreen = () =>
  Boolean(window.eloDesktop) || (typeof navigator.mediaDevices?.getDisplayMedia === 'function' && !isApple() && !/Android/i.test(navigator.userAgent));
