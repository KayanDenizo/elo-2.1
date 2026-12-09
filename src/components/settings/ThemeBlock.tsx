// Aparência > Cores: os temas prontos (cada um desenhado como a janelinha do
// dial do ícone), o editor das cinco cores e o código para trocar tema com
// os amigos. Tudo muda ao vivo: o app inteiro é a prévia.

import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSettings } from '../../lib/settings.ts';
import { toast } from '../../lib/store.ts';
import {
  contrast,
  currentTheme,
  DEFAULT_THEME,
  isHex,
  parseThemeCode,
  presetById,
  PRESETS,
  themeCode,
  themeWarnings,
  type ThemeColors,
} from '../../lib/theme.ts';
import { Button } from '../ui/index.tsx';
import { Block } from './parts.tsx';

const ROWS: { key: keyof ThemeColors; label: string; hint: string }[] = [
  { key: 'brand', label: 'Principal', hint: 'Botões, a agulha, o que está selecionado.' },
  { key: 'live', label: 'Ao vivo', hint: 'Online, transmissão, medidores de voz.' },
  { key: 'alert', label: 'Alerta', hint: 'Erros, apagar, não perturbe.' },
  { key: 'bg', label: 'Fundo', hint: 'As camadas do app (barra, canais, cartões) saem desta.' },
  { key: 'text', label: 'Texto', hint: 'Os tons mais apagados são calculados a partir dele.' },
];

const colorsOf = (t: ThemeColors): ThemeColors => ({ bg: t.bg, text: t.text, brand: t.brand, live: t.live, alert: t.alert });
const fmtRatio = (n: number) => `${n.toFixed(1).replace('.', ',')}:1`;

function cardStyle(t: ThemeColors) {
  return { '--t-bg': t.bg, '--t-text': t.text, '--t-brand': t.brand, '--t-live': t.live, '--t-alert': t.alert } as CSSProperties;
}

/** a janelinha do dial, nas cores do tema */
function MiniDial() {
  return (
    <span className="theme-dial" aria-hidden="true">
      <i className="theme-dial-ticks" />
      <i className="theme-dial-needle" />
      <i className="theme-dial-dot is-live" />
      <i className="theme-dial-dot is-alert" />
    </span>
  );
}

function HexInput({ value, label, onCommit }: { value: string; label: string; onCommit: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    let v = text.trim().toLowerCase();
    if (!v.startsWith('#')) v = `#${v}`;
    if (/^#[0-9a-f]{3}$/.test(v)) v = `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
    if (isHex(v)) onCommit(v);
    else setText(value);
  };
  return (
    <input
      className="input mono theme-hex"
      value={text}
      aria-label={`${label}, em hexadecimal`}
      spellCheck={false}
      maxLength={7}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setText(value);
      }}
    />
  );
}

export function ThemeBlock() {
  const { themeId, themeCustom, set } = useSettings(useShallow((s) => ({ themeId: s.themeId, themeCustom: s.themeCustom, set: s.set })));
  const active = colorsOf(currentTheme({ ...useSettings.getState(), themeId, themeCustom }) ?? presetById(DEFAULT_THEME)!);
  const [paste, setPaste] = useState('');
  const warnings = themeWarnings(active);
  const ratio = contrast(active.text, active.bg);

  const edit = (key: keyof ThemeColors, value: string) => set({ themeId: 'custom', themeCustom: { ...active, [key]: value } });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(themeCode(active));
      toast('Código do tema copiado. Manda pra quem quiser usar igual.');
    } catch {
      toast('Não deu para copiar. Selecione o código e copie na mão.', 'error');
    }
  };
  const usePasted = (e: FormEvent) => {
    e.preventDefault();
    const t = parseThemeCode(paste);
    if (!t) return toast('Esse código não parece um tema da Sintonia.', 'error');
    set({ themeId: 'custom', themeCustom: t });
    setPaste('');
    toast('Tema aplicado.');
  };

  return (
    <Block
      title="Cores"
      aside={
        themeId !== DEFAULT_THEME && (
          <button type="button" className="link-btn" onClick={() => set({ themeId: DEFAULT_THEME })}>
            Voltar ao padrão
          </button>
        )
      }
    >
      <div className="theme-grid" role="radiogroup" aria-label="Tema de cores">
        {PRESETS.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={themeId === p.id} className="theme-card" style={cardStyle(p)} onClick={() => set({ themeId: p.id })}>
            <MiniDial />
            <span className="theme-name">{p.name}</span>
            <span className="theme-note">{p.note}</span>
          </button>
        ))}
        {themeCustom && (
          <button type="button" role="radio" aria-checked={themeId === 'custom'} className="theme-card is-custom" style={cardStyle(themeCustom)} onClick={() => set({ themeId: 'custom' })}>
            <MiniDial />
            <span className="theme-name">Seu tema</span>
            <span className="theme-note">As cores que você montou.</span>
          </button>
        )}
      </div>

      <div className="theme-editor">
        <p className="theme-editor-lead">
          Mexa em qualquer cor e ela vira o <b>seu tema</b>. O resto da paleta acompanha sozinho.
        </p>
        {ROWS.map((r) => (
          <div className="theme-row" key={r.key}>
            <label className="theme-swatch" style={{ '--c': active[r.key] } as CSSProperties}>
              <input type="color" value={active[r.key]} aria-label={`Cor: ${r.label}`} onChange={(e) => edit(r.key, e.target.value)} />
            </label>
            <div className="grow">
              <p className="theme-row-label">{r.label}</p>
              <p className="theme-row-hint">{r.hint}</p>
            </div>
            <HexInput value={active[r.key]} label={r.label} onCommit={(v) => edit(r.key, v)} />
          </div>
        ))}
        <p className={`theme-ratio${ratio < 4.5 ? ' is-bad' : ''}`}>
          Contraste do texto com o fundo: <b className="mono">{fmtRatio(ratio)}</b>
          {ratio >= 7 ? ' (ótimo)' : ratio >= 4.5 ? ' (bom)' : ' (difícil de ler)'}
        </p>
        {warnings.length > 0 && (
          <ul className="theme-warn" role="status">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
      </div>

      <div className="theme-share">
        <div className="theme-share-row">
          <input className="input mono" readOnly value={themeCode(active)} aria-label="Código do tema atual" onFocus={(e) => e.currentTarget.select()} />
          <Button size="sm" onClick={copy}>
            Copiar
          </Button>
        </div>
        <form className="theme-share-row" onSubmit={usePasted}>
          <input className="input" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Cole o código de um tema" aria-label="Código de um tema para usar" />
          <Button size="sm" type="submit" disabled={!paste.trim()}>
            Usar
          </Button>
        </form>
      </div>
    </Block>
  );
}
