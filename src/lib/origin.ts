// De onde saiu o último clique. O cartão de perfil nasce da foto em que você
// clicou e volta para ela ao fechar, então ele precisa saber onde ela estava.
// Fica aqui (e não em cada botão) para valer em qualquer lugar que abra um perfil.

export interface Origin {
  /** o botão clicado */
  trigger: Element;
  box: DOMRect;
  /** a foto da pessoa ali perto, se houver */
  face: DOMRect | null;
}

let last: Origin | null = null;

function note(el: Element | null) {
  // Clique dentro do menu do botão direito: vale onde o menu foi aberto.
  if (!el || el.closest('.menu, .postcard')) return;
  const trigger = el.closest('button, a, [role="button"]') ?? el;
  // O nome no chat não tem a foto dentro, mas ela está na mesma mensagem.
  // (Numa menção, a foto da mensagem é de outra pessoa.)
  const around = trigger.matches('.msg-author') ? trigger.closest('.msg') : trigger.closest('.me-pop');
  const face = trigger.querySelector('.avatar') ?? around?.querySelector('.avatar') ?? null;
  last = { trigger, box: trigger.getBoundingClientRect(), face: face?.getBoundingClientRect() ?? null };
}

window.addEventListener('pointerdown', (e) => note(e.target as Element), true);
window.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Enter' || e.key === ' ') note(document.activeElement);
  },
  true,
);

export const lastOrigin = () => last;
