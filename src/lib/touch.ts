// Gestos de dedo:
//  - segurar abre o menu (o iPhone não avisa isso para a página, então contamos
//    o tempo aqui, igual em todo aparelho);
//  - arrastar para a direita volta, com a tela acompanhando o dedo;
//  - arrastar uma mensagem para a esquerda responde;
//  - puxar a alça de um menu ou janela para baixo fecha.
import { closeTop } from './back.ts';
import { isTouch } from './device.ts';
import { reducedMotion } from './motion.ts';

const HOLD_MS = 420;
/** aqui o toque longo é do aparelho: copiar link, salvar imagem, selecionar texto */
const NATIVE_HOLD = 'a[href], input, textarea, select, .lightbox img';
/** coisas que usam o arrasto para elas */
const OWN_DRAG = 'input, textarea, .slider, canvas, [data-own-drag]';

let onReply: ((messageId: string) => void) | null = null;
/** Quem sabe responder uma mensagem (o chat) se apresenta aqui. */
export const setSwipeReply = (fn: typeof onReply) => void (onReply = fn);

export function startTouch() {
  watchHold();
  watchDrag();
}

// ------------------------------------------------------------- segurar ---
function watchHold() {
  let timer = 0;
  let at: { x: number; y: number } | null = null;
  let opened = false;
  const stop = () => {
    clearTimeout(timer);
    at = null;
  };

  window.addEventListener(
    'touchstart',
    (e) => {
      stop();
      opened = false;
      if (!isTouch() || e.touches.length !== 1) return;
      const target = e.target as Element;
      if (!target.closest || target.closest(NATIVE_HOLD)) return;
      const { clientX, clientY } = e.touches[0];
      at = { x: clientX, y: clientY };
      timer = window.setTimeout(() => {
        const press = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY, view: window });
        target.dispatchEvent(press);
        if (!press.defaultPrevented) return; // ninguém tem menu aqui
        opened = true;
        navigator.vibrate?.(12);
      }, HOLD_MS);
    },
    { passive: true, capture: true },
  );
  window.addEventListener(
    'touchmove',
    (e) => {
      if (!at) return;
      const t = e.touches[0];
      if (Math.hypot(t.clientX - at.x, t.clientY - at.y) > 10) stop();
    },
    { passive: true, capture: true },
  );
  window.addEventListener('touchcancel', stop, { passive: true, capture: true });
  window.addEventListener(
    'touchend',
    (e) => {
      stop();
      // o menu já abriu embaixo do dedo: soltar não pode contar como um toque nele
      if (opened) e.preventDefault();
      opened = false;
    },
    { passive: false, capture: true },
  );
  // O Android também manda o dele: fica só o nosso.
  window.addEventListener(
    'contextmenu',
    (e) => {
      if (!e.isTrusted || !isTouch() || (e as PointerEvent).pointerType === 'mouse') return;
      e.stopPropagation();
      if (!(e.target as Element).closest?.(NATIVE_HOLD)) e.preventDefault();
    },
    true,
  );
}

// ------------------------------------------------------------ arrastar ---
interface Drag {
  id: number;
  x: number;
  y: number;
  t: number;
  /** o que anda junto com o dedo */
  el: HTMLElement | null;
  kind: 'back' | 'reply' | 'down' | null;
  by: number;
  target: Element;
}

/** Tem algo no caminho que ainda rola para esse lado? Então o arrasto é dele. */
function scrolls(from: Element, until: Element, dx: number) {
  for (let el: Element | null = from; el && el !== until; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth + 1) continue;
    const over = getComputedStyle(el).overflowX;
    if (over !== 'auto' && over !== 'scroll') continue;
    if (dx > 0 ? el.scrollLeft > 0 : el.scrollLeft < el.scrollWidth - el.clientWidth - 1) return true;
  }
  return false;
}

function watchDrag() {
  let drag: Drag | null = null;
  const REPLY_AT = 56;

  const move = (el: HTMLElement, kind: Drag['kind'], by: number) => {
    el.style.transform = kind === 'down' ? `translateY(${by}px)` : `translateX(${by}px)`;
    if (kind === 'reply') el.style.setProperty('--pull', String(Math.min(1, -by / REPLY_AT)));
  };
  const letGo = (d: Drag) => {
    const { el, kind } = d;
    if (!el) return;
    const from = el.style.transform;
    el.style.transform = '';
    el.classList.remove('is-dragged');
    el.style.removeProperty('--pull');
    if (kind && !reducedMotion()) el.animate([{ transform: from }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
  };

  window.addEventListener(
    'pointerdown',
    (e) => {
      // segundo dedo: era pinça, não arrasto. (Um primeiro dedo novo com um arrasto
      // ainda aberto é só o fim que não chegou: a linha tocada saiu da tela.)
      if (drag) letGo(drag);
      drag = null;
      if (e.pointerType !== 'touch' || !e.isPrimary) return;
      const target = e.target as Element;
      if (!target.closest || target.closest(OWN_DRAG)) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, el: null, kind: null, by: 0, target };
    },
    { passive: true, capture: true },
  );

  window.addEventListener(
    'pointermove',
    (e) => {
      const d = drag;
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.kind) {
        if (Math.hypot(dx, dy) < 12) return;
        const sideways = Math.abs(dx) > Math.abs(dy) * 1.5;
        const page = d.target.closest<HTMLElement>('[data-swipe-back]');
        const sheet = d.target.closest('[data-grip]')?.closest<HTMLElement>('[data-sheet]');
        const msg = d.target.closest<HTMLElement>('[data-can-reply]');
        if (!sideways && dy > 0 && sheet) (d.kind = 'down'), (d.el = sheet);
        else if (sideways && dx > 0 && page && !scrolls(d.target, page, dx)) (d.kind = 'back'), (d.el = page);
        else if (sideways && dx < 0 && msg && onReply && !scrolls(d.target, msg, dx)) (d.kind = 'reply'), (d.el = msg);
        else return void (drag = null);
        d.x = e.clientX;
        d.y = e.clientY;
        d.el.classList.add('is-dragged');
        return;
      }
      // responder vai até um ponto e fica duro, como um elástico
      const raw = d.kind === 'down' ? dy : dx;
      d.by = d.kind === 'reply' ? Math.max(-REPLY_AT * 1.5, Math.min(0, raw < -REPLY_AT ? -REPLY_AT + (raw + REPLY_AT) * 0.3 : raw)) : Math.max(0, raw);
      move(d.el!, d.kind, d.by);
    },
    { passive: true, capture: true },
  );

  const end = (e: PointerEvent, canceled: boolean) => {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    drag = null;
    if (!d.kind || !d.el) return;
    const speed = d.by / Math.max(1, e.timeStamp - d.t); // px por ms
    const size = d.kind === 'down' ? d.el.offsetHeight : d.el.offsetWidth;
    if (!canceled && d.kind === 'reply' && d.by <= -REPLY_AT) {
      const id = d.el.dataset.mid;
      navigator.vibrate?.(8);
      letGo(d);
      if (id) onReply?.(id);
      return;
    }
    if (canceled || d.kind === 'reply' || !(d.by > size * 0.35 || (d.by > 40 && speed > 0.45))) return letGo(d);
    // a saída continua de onde o dedo largou (ver --from no phone.css)
    d.el.style.setProperty('--from', `${d.by}px`);
    d.el.style.transform = '';
    d.el.classList.remove('is-dragged');
    if (closeTop()) return;
    d.el.style.removeProperty('--from');
    move(d.el, d.kind, d.by);
    letGo(d);
  };
  window.addEventListener('pointerup', (e) => end(e, false), { passive: true, capture: true });
  window.addEventListener('pointercancel', (e) => end(e, true), { passive: true, capture: true });
}
