// Atalhos: cada tecla pode ser trocada aqui, e no app alguns valem mesmo com o
// jogo na frente.
import { ArrowCounterClockwise, Prohibit, Warning } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { useSettings } from '../../lib/settings.ts';
import { SHORTCUTS, comboFrom, comboKeys, comboOf, comboProblem, setRecording, type ShortcutId } from '../../lib/shortcuts.ts';
import { toast, useStore } from '../../lib/store.ts';
import { useVoice } from '../../lib/voice/engine.ts';
import { IconButton, Kbd, Switch } from '../ui/index.tsx';
import { Page } from './parts.tsx';

const FIXED: [string, string[]][] = [
  ['Editar sua última mensagem', ['↑']],
  ['Mudar canal, fixado ou tarefa de lugar', ['Alt', 'Shift', '↑ ↓']],
  ['Apagar mensagem sem perguntar', ['Shift', 'clique na lixeira']],
  ['Fechar o que está aberto, ou sair da conversa', ['Esc']],
];

export function KeysPage() {
  const keys = useSettings((s) => s.keys);
  const background = useSettings((s) => s.keysBackground);
  const set = useSettings((s) => s.set);
  const busy = useStore((s) => s.busyKeys);
  const calling = useVoice((v) => v.status !== 'idle');
  const [rec, setRec] = useState<ShortcutId | null>(null);
  const desktop = Boolean(window.eloDesktop?.globalKeys);
  const changed = Object.keys(keys).length > 0;

  const choose = (id: ShortcutId, combo: string | null) => {
    const next = { ...keys, [id]: combo };
    const other = combo && SHORTCUTS.find((s) => s.id !== id && comboOf(s.id, keys) === combo);
    if (other) {
      next[other.id] = null;
      toast(`"${other.label}" ficou sem atalho: a tecla agora é de "${SHORTCUTS.find((s) => s.id === id)!.label}".`, 'info');
    }
    set({ keys: next });
  };

  return (
    <Page title="Atalhos" lead="Clique num atalho e aperte a combinação que você quer.">
      {desktop && (
        <div className="keys-bg">
          <Switch
            label="Valer com outra janela na frente"
            description="Em chamada, silenciar, ensurdecer e sair da chamada funcionam no meio do jogo ou com a Sintonia minimizada. Enquanto isso, essas teclas não chegam nos outros programas."
            checked={background}
            onChange={(v) => set({ keysBackground: v })}
          />
        </div>
      )}
      <ul className="keys">
        {SHORTCUTS.map((s) => {
          const combo = comboOf(s.id, keys);
          return (
            <li key={s.id}>
              <span className="keys-what">
                {s.label}
                {desktop && s.background && combo && background && calling && busy.includes(s.id) && (
                  <small className="keys-busy">
                    <Warning size={13} weight="fill" /> Outro programa já usa essa tecla: ela só vale com a Sintonia na frente.
                  </small>
                )}
              </span>
              {rec === s.id ? (
                <Recorder
                  onDone={(c) => {
                    setRec(null);
                    if (c !== undefined) choose(s.id, c);
                  }}
                />
              ) : (
                <button type="button" className={`keys-edit${combo ? '' : ' is-empty'}`} onClick={() => setRec(s.id)} aria-label={`${s.label}: ${combo ? comboKeys(combo).join(' ') : 'sem atalho'}. Trocar`}>
                  {combo ? comboKeys(combo).map((k) => <Kbd key={k}>{k}</Kbd>) : 'Escolher'}
                </button>
              )}
              <IconButton label="Deixar sem atalho" tipSide="left" className={combo ? '' : 'is-gone'} disabled={!combo} onClick={() => choose(s.id, null)}>
                <Prohibit size={15} weight="bold" />
              </IconButton>
            </li>
          );
        })}
        {FIXED.map(([label, combo]) => (
          <li key={label} className="is-fixed">
            <span className="keys-what">{label}</span>
            <span className="keys-combo">
              {combo.map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {changed && (
        <button type="button" className="link-btn keys-reset" onClick={() => set({ keys: {} })}>
          <ArrowCounterClockwise size={14} weight="bold" /> Voltar todos ao padrão
        </button>
      )}
      {!desktop && (
        <p className="field-hint keys-bg">No site, os atalhos valem com a aba da Sintonia na frente. No aplicativo, dá para silenciar no meio do jogo ou com a janela minimizada.</p>
      )}
    </Page>
  );
}

/** Esperando a combinação. undefined = desistiu; null = sem atalho. */
function Recorder({ onDone }: { onDone: (combo: string | null | undefined) => void }) {
  const [problem, setProblem] = useState('');
  const [held, setHeld] = useState('');
  const box = useRef<HTMLButtonElement>(null);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    setRecording(true);
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      // nada mais na página vê as teclas enquanto grava (nem o Esc das configurações)
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.key === 'Escape') return done.current(undefined);
      const combo = comboFrom(e);
      if (!combo) return setHeld([e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean).join(' + '));
      if (combo === 'Backspace' || combo === 'Delete') return done.current(null);
      const why = comboProblem(combo);
      if (why) return setProblem(why);
      done.current(combo);
    };
    const onUp = () => setHeld('');
    const cancel = () => done.current(undefined);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onUp, true);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onUp, true);
      window.removeEventListener('blur', cancel);
      setRecording(false);
    };
  }, []);
  return (
    <span className="keys-rec-wrap">
      <button type="button" ref={box} className="keys-edit is-rec" onBlur={() => done.current(undefined)}>
        {held ? `${held} + …` : 'Aperte as teclas'}
      </button>
      <small role="status">{problem || 'Esc desiste'}</small>
    </span>
  );
}
