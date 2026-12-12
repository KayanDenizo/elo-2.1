// O botão Voltar do celular. Cada coisa que abre por cima (conversa, menu,
// janela, gaveta) entra numa pilha e ganha uma entrada no histórico do
// navegador; voltar fecha a de cima, em vez de sair da Sintonia. Fechando pelo
// X, a entrada é devolvida, para o Voltar não ficar com passos sobrando.
import { useEffect, useRef } from 'react';
import { isPhone, isTouch } from './device.ts';

/** Devolve false para dizer "ainda não" (ex.: alterações sem salvar). */
type Close = () => unknown;
interface Layer {
  close: Close;
}

const stack: Layer[] = [];
/** esperando o navegador terminar um history.go() que nós pedimos */
let going = false;
let waiting: ReturnType<typeof setTimeout> | undefined;
let queued = false;

const enabled = () => !window.eloDesktop && (isPhone() || isTouch());
const here = () => Number(history.state?.layer ?? 0);

function sync() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    if (going) return;
    const want = enabled() ? stack.length : 0;
    const have = here();
    for (let i = have + 1; i <= want; i++) history.pushState({ layer: i }, '');
    if (want < have) {
      going = true;
      waiting = setTimeout(settled, 500);
      history.go(want - have);
    }
  });
}

function settled() {
  clearTimeout(waiting);
  going = false;
  sync();
}

/** Fecha o que está mais por cima. Devolve false se não havia nada, ou se não quis fechar. */
export function closeTop(): boolean {
  const top = stack.pop();
  if (!top) return false;
  if (top.close() === false) {
    stack.push(top);
    sync();
    return false;
  }
  sync();
  return true;
}

export const hasLayers = () => stack.length > 0;

export function startBack() {
  window.addEventListener('popstate', () => {
    if (going) return settled();
    for (let extra = stack.length - here(); extra > 0; extra--) if (!closeTop()) break;
    sync();
  });
  sync();
}

/** Enquanto `active`, o Voltar do aparelho (ou arrastar para a direita) chama `close`. */
export function useBack(active: boolean, close: Close) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!active) return;
    const layer: Layer = { close: () => latest.current() };
    stack.push(layer);
    sync();
    return () => {
      const i = stack.indexOf(layer);
      if (i >= 0) stack.splice(i, 1);
      sync();
    };
  }, [active]);
}
