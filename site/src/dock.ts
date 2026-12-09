// A mini-sobreposição: quando a call sai da tela, a turma vem junto num
// cantinho, igual à sobreposição no jogo do app. Dá para arrastar (como lá)
// e dá para sair da call (eles reclamam).

import { crew, PEOPLE, type FriendId } from './crew.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const IDS: FriendId[] = ['bia', 'teo', 'duda'];

export function mountDock(dock: HTMLElement, callSection: HTMLElement) {
  dock.innerHTML = `
    <div class="dock-head">
      <span class="dock-title">Na call <span class="dock-hint">arrasta aqui</span></span>
      <button type="button" class="link-btn dock-leave">Sair</button>
    </div>
    <ul class="dock-people">
      ${IDS.map((id) => `<li data-id="${id}" style="--c:${PEOPLE[id].color}"><span class="dot-av">${esc(PEOPLE[id].name[0])}</span><span>${esc(PEOPLE[id].name)}</span></li>`).join('')}
      <li data-id="voce" style="--c:${PEOPLE.voce.color}"><span class="dot-av">V</span><span>Você</span></li>
    </ul>
    <p class="dock-say" aria-live="polite"></p>
    <button type="button" class="dock-back" hidden>Voltar pra call <span>3 pessoas</span></button>
  `;
  const say = dock.querySelector<HTMLElement>('.dock-say')!;
  const leave = dock.querySelector<HTMLButtonElement>('.dock-leave')!;
  const back = dock.querySelector<HTMLButtonElement>('.dock-back')!;
  const head = dock.querySelector<HTMLElement>('.dock-head')!;
  const items = new Map(IDS.map((id) => [id, dock.querySelector<HTMLElement>(`[data-id="${id}"]`)!]));

  let callVisible = true;
  let pastHero = false;
  let left = false;
  let sayTimer = 0;

  const update = () => {
    dock.hidden = !(pastHero && !callVisible);
  };
  new IntersectionObserver((es) => {
    callVisible = es[0].isIntersecting;
    update();
  }, { threshold: 0.12 }).observe(callSection);
  const onScroll = () => {
    const p = window.scrollY > window.innerHeight * 0.75;
    if (p !== pastHero) {
      pastHero = p;
      update();
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  crew.onSay((who, text, ms) => {
    if (left || crew.isSilenced(who)) return;
    say.innerHTML = `<b style="color:${PEOPLE[who].color}">${esc(PEOPLE[who].name)}</b> ${esc(text)}`;
    say.classList.add('is-on');
    dock.classList.add('is-talking');
    clearTimeout(sayTimer);
    sayTimer = window.setTimeout(() => {
      say.classList.remove('is-on');
      dock.classList.remove('is-talking');
    }, ms + 600);
  });

  leave.addEventListener('click', () => {
    crew.say('bia', 'Ué, já vai?');
    setTimeout(() => {
      left = true;
      dock.classList.add('is-left');
      back.hidden = false;
      back.focus({ preventScroll: true });
    }, 900);
  });
  back.addEventListener('click', () => {
    left = false;
    dock.classList.remove('is-left');
    back.hidden = true;
    crew.say('teo', 'Voltou! Sabia que não ia aguentar.');
  });

  // arrastar, igual à sobreposição do app
  let drag: { dx: number; dy: number } | null = null;
  head.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const r = dock.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    head.setPointerCapture(e.pointerId);
    dock.classList.add('is-dragging');
  });
  head.addEventListener('pointermove', (e) => {
    if (!drag) return;
    place(e.clientX - drag.dx, e.clientY - drag.dy);
  });
  const end = () => {
    if (!drag) return;
    drag = null;
    dock.classList.remove('is-dragging');
    crew.react('dock-drag', 'duda', 'Igualzinho à sobreposição do app. No jogo é Shift + aspas.');
  };
  head.addEventListener('pointerup', end);
  head.addEventListener('pointercancel', end);
  function place(x: number, y: number) {
    const r = dock.getBoundingClientRect();
    const nx = Math.max(8, Math.min(window.innerWidth - r.width - 8, x));
    const ny = Math.max(64, Math.min(window.innerHeight - r.height - 8, y));
    dock.style.left = `${nx}px`;
    dock.style.top = `${ny}px`;
    dock.style.right = 'auto';
    dock.style.bottom = 'auto';
  }
  window.addEventListener('resize', () => {
    if (dock.style.left) {
      const r = dock.getBoundingClientRect();
      place(r.left, r.top);
    }
  });

  function frame() {
    requestAnimationFrame(frame);
    if (dock.hidden) return;
    const t = performance.now();
    for (const id of IDS) items.get(id)!.style.setProperty('--lv', crew.level(id, t).toFixed(3));
  }
  requestAnimationFrame(frame);
}
