// Abre o cartão de perfil ao lado de quem você clicou, sem escurecer o app: a
// foto sai da lista, o cartão se abre em volta dela, e por último o carimbo bate.
// Ao fechar, faz o caminho de volta.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useBack } from '../../lib/back.ts';
import { isPhone, useSheets } from '../../lib/device.ts';
import { EXIT_MS, reducedMotion, useLeaving } from '../../lib/motion.ts';
import { lastOrigin, type Origin } from '../../lib/origin.ts';
import { useFocusTrap } from '../ui/index.tsx';

const GAP = 12;

export function CardPopover({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [from] = useState(lastOrigin);
  const leaving = useLeaving();
  const close = useRef(onClose);
  close.current = onClose;
  useFocusTrap(ref, true, true);
  const sheet = useSheets();
  useBack(!leaving, onClose);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => putBeside(el, from);
    place();
    if (!reducedMotion()) unfold(el, from);
    // dar um cargo ou entrar numa sala muda a altura: continua cabendo na janela
    const ro = new ResizeObserver(place);
    ro.observe(el);
    window.addEventListener('resize', place);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [from]);

  // Depois do useFocusTrap: ele precisa anotar antes quem tinha o foco, para devolver.
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);

  useLayoutEffect(() => {
    if (leaving && ref.current && !reducedMotion()) fold(ref.current, from);
  }, [leaving, from]);

  useEffect(() => {
    if (leaving) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close.current();
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element;
      if (ref.current?.contains(t) || t.closest('.menu')) return;
      // Clicar de novo na mesma pessoa só fecha (senão o clique abriria outra vez).
      if (e.button === 0 && from?.trigger.contains(t)) {
        const swallow = (ev: Event) => (ev.stopPropagation(), ev.preventDefault());
        window.addEventListener('click', swallow, { capture: true, once: true });
        window.addEventListener('pointerup', () => setTimeout(() => window.removeEventListener('click', swallow, true), 60), { once: true });
      }
      close.current();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [leaving, from]);

  return (
    <>
      {/* no celular o toque de fora só fecha: não pode cair no que está atrás */}
      {sheet && <div className={`postcard-dim${leaving ? ' is-leaving' : ''}`} />}
      <div ref={ref} className="postcard" role="dialog" aria-label={label} tabIndex={-1}>
        {children}
      </div>
    </>
  );
}

/** Do lado em que cabe, com a foto do cartão na altura da foto clicada. */
function putBeside(el: HTMLElement, from: Origin | null) {
  const titlebar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--titlebar')) || 0;
  const top = titlebar + GAP;
  const room = window.innerHeight - top - GAP;
  el.style.maxHeight = `${room}px`;
  const w = el.offsetWidth;
  const h = Math.min(el.scrollHeight, room);
  el.classList.toggle('is-tall', el.scrollHeight > room + 1);

  // Celular: não existe "do lado". O cartão fica embaixo, perto do polegar.
  const phone = isPhone();
  const box = phone ? null : from?.box;
  let x = (window.innerWidth - w) / 2;
  let y = phone ? window.innerHeight - h - GAP : (window.innerHeight - h) / 2;
  if (box) {
    const toRight = box.right + GAP;
    const toLeft = box.left - GAP - w;
    const fitsRight = toRight + w <= window.innerWidth - GAP;
    x = fitsRight && (box.left < window.innerWidth / 2 || toLeft < GAP) ? toRight : Math.max(GAP, toLeft);
    const pic = el.querySelector<HTMLElement>('.stamp-pic');
    const at = from?.face ?? box;
    y = at.top + at.height / 2 - (pic ? spot(el, pic).y + pic.offsetHeight / 2 : 40);
  }
  el.style.left = `${Math.round(Math.max(GAP, Math.min(x, window.innerWidth - w - GAP)))}px`;
  el.style.top = `${Math.round(Math.max(top, Math.min(y, window.innerHeight - h - GAP)))}px`;
}

/** Onde um pedaço está dentro do cartão, sem contar a animação que estiver rodando. */
function spot(el: HTMLElement, part: HTMLElement) {
  let x = 0;
  let y = 0;
  for (let at: HTMLElement | null = part; at && at !== el; at = at.offsetParent as HTMLElement | null) {
    x += at.offsetLeft;
    y += at.offsetTop;
  }
  return { x, y };
}

/** As medidas da viagem: da foto clicada até o selo do cartão. */
function journey(el: HTMLElement, from: Origin | null) {
  const card = el.querySelector<HTMLElement>('.pcard');
  const stamp = el.querySelector<HTMLElement>('.pcard-stamp');
  const pic = el.querySelector<HTMLElement>('.stamp-pic');
  if (!card || !stamp || !pic) return null;
  const c = { x: parseFloat(el.style.left), y: parseFloat(el.style.top), width: card.offsetWidth, height: card.offsetHeight };
  const s = spot(el, stamp);
  const p = spot(el, pic);
  const half = pic.offsetWidth / 2;
  const start = from?.face ?? from?.box;
  const size = from?.face?.width ?? 26;
  // centro da foto dentro do cartão
  const px = p.x + half;
  const py = p.y + half;
  const dx = start ? start.x + start.width / 2 - (c.x + px) : 0;
  const dy = start ? start.y + start.height / 2 - (c.y + py) : 0;
  const r = size / 2;
  return {
    card,
    stamp,
    away: `translate(${dx}px, ${dy}px)`,
    /** só a bolinha da foto aparece */
    shut: `inset(${py - r}px ${c.width - px - r}px ${c.height - py - r}px ${px - r}px round ${r}px)`,
    open: 'inset(0px 0px 0px 0px round 5px)',
    small: size / pic.offsetWidth,
    pivot: `${px - s.x}px ${py - s.y}px`,
  };
}

function unfold(el: HTMLElement, from: Origin | null) {
  const j = journey(el, from);
  if (!j) return;
  const out = 'cubic-bezier(0.2, 0.9, 0.25, 1)';
  el.classList.add('is-moving');
  el.animate([{ transform: j.away }, { transform: 'none' }], { duration: 340, easing: out });
  j.stamp.style.transformOrigin = j.pivot;
  j.stamp.animate([{ transform: `scale(${j.small})` }, { transform: getComputedStyle(j.stamp).transform }], { duration: 380, easing: out });
  // a foto já saiu do lugar quando o cartão começa a abrir em volta dela
  j.card
    .animate(
      [
        { clipPath: j.shut, offset: 0 },
        { clipPath: j.shut, offset: 0.16, easing: 'cubic-bezier(0.3, 0.75, 0.2, 1)' },
        { clipPath: j.open, offset: 1 },
      ],
      { duration: 430 },
    )
    .finished.then(
      () => el.classList.remove('is-moving'),
      () => {},
    );
  const mark = el.querySelector('.postmark');
  if (!mark) return;
  const rest = getComputedStyle(mark).transform;
  mark.animate(
    [
      { opacity: 0, transform: `${rest} scale(1.5)` },
      { opacity: 1, transform: rest },
    ],
    { duration: 110, delay: 400, easing: 'cubic-bezier(0.6, 0, 0.9, 0.5)', fill: 'backwards' },
  );
  // a mesa sente a batida
  j.card.animate([{ translate: '0 0' }, { translate: '0 2px' }, { translate: '0 0' }], { duration: 130, delay: 500, easing: 'ease-out' });
}

function fold(el: HTMLElement, from: Origin | null) {
  const j = journey(el, from);
  if (!j) return;
  const timing = { duration: EXIT_MS, easing: 'cubic-bezier(0.5, 0, 0.6, 0.6)', fill: 'forwards' } as const;
  el.classList.add('is-moving');
  el.animate([{ transform: 'none' }, { transform: j.away }], timing);
  j.stamp.style.transformOrigin = j.pivot;
  j.stamp.animate([{ transform: getComputedStyle(j.stamp).transform }, { transform: `scale(${j.small})` }], timing);
  j.card.animate([{ clipPath: j.open }, { clipPath: j.shut }], { ...timing, easing: 'cubic-bezier(0.3, 0, 0.4, 1)' });
}
