// Shift segurado = apagar mensagem sem perguntar. Enquanto ele está apertado, o
// <html> leva data-shift, e o CSS acende a lixeira da mensagem embaixo do mouse.
// Quem está só escrevendo uma maiúscula não vê nada: espera um instante, e
// qualquer outra tecla cancela.
export function watchShift() {
  let timer = 0;
  const off = () => {
    clearTimeout(timer);
    delete document.documentElement.dataset.shift;
  };
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Shift' || e.ctrlKey || e.altKey || e.metaKey) return off();
      if (e.repeat) return;
      clearTimeout(timer);
      timer = window.setTimeout(() => (document.documentElement.dataset.shift = ''), 160);
    },
    true,
  );
  window.addEventListener('keyup', (e) => e.key === 'Shift' && off(), true);
  window.addEventListener('blur', off);
}
