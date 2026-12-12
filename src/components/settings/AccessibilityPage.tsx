// Configurações > Acessibilidade: tamanho, contraste, movimento e leitor de
// tela num lugar só. Algumas chaves também aparecem em Aparência (é a mesma
// configuração, só mais fácil de achar aqui).

import { useSettings } from '../../lib/settings.ts';
import { useComboLabel } from '../../lib/shortcuts.ts';
import { setState } from '../../lib/store.ts';
import { DEFAULT_THEME } from '../../lib/theme.ts';
import { Field, Kbd, Slider, Switch } from '../ui/index.tsx';
import { Block, Page } from './parts.tsx';

const CONTRAST = 'contraste';

export function AccessibilityPage() {
  const s = useSettings();
  const desktopZoom = Boolean(window.eloDesktop?.setZoom);
  const contrastOn = s.themeId === CONTRAST;
  const muteKey = useComboLabel('mute');

  const toggleContrast = (on: boolean) => {
    if (on) s.set({ themeBeforeContrast: s.themeId, themeId: CONTRAST });
    else {
      const back = s.themeBeforeContrast && s.themeBeforeContrast !== CONTRAST ? s.themeBeforeContrast : DEFAULT_THEME;
      s.set({ themeId: back, themeBeforeContrast: null });
    }
  };

  return (
    <Page title="Acessibilidade" lead="Para enxergar melhor, usar só o teclado ou ouvir com um leitor de tela. Tudo muda na hora.">
      <Block title="Tamanho">
        <div className="form-stack">
          {desktopZoom ? (
            <Field label="Tamanho da interface" hint="Aumenta o app inteiro, como o zoom de um navegador.">
              <Slider
                label="Tamanho da interface"
                value={s.uiScale}
                min={0.8}
                max={1.5}
                step={0.1}
                marks={[1]}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => s.set({ uiScale: Math.round(v * 10) / 10 })}
              />
            </Field>
          ) : (
            <p className="field-hint">
              Na versão web, o tamanho da interface é o do navegador: <Kbd>Ctrl</Kbd> <Kbd>+</Kbd> aumenta e <Kbd>Ctrl</Kbd> <Kbd>-</Kbd> diminui.
            </p>
          )}
          <Field label="Texto das mensagens">
            <Slider label="Tamanho do texto das mensagens" value={s.chatFontSize} min={13} max={22} step={1} onChange={(v) => s.set({ chatFontSize: v })} format={(v) => `${v}px`} />
          </Field>
        </div>
        <Switch
          label="Letras pequenas maiores"
          description="Rótulos, horários, contadores e dicas ficam com pelo menos 12px."
          checked={s.bigSmallText}
          onChange={(v) => s.set({ bigSmallText: v })}
        />
      </Block>

      <Block title="Ver melhor">
        <Switch
          label="Alto contraste"
          description="Fundo preto, texto branco e bordas mais fortes. Desligando, volta o tema que você usava."
          checked={contrastOn}
          onChange={toggleContrast}
        />
        <Switch
          label="Sublinhar links"
          description="Links e botões de texto ficam sublinhados, sem depender só da cor."
          checked={s.underlineLinks}
          onChange={(v) => s.set({ underlineLinks: v })}
        />
        <Switch
          label="Reduzir movimento"
          description="Corta animações e transições. O rádio 3D fica parado."
          checked={s.reduceMotion}
          onChange={(v) => s.set({ reduceMotion: v })}
        />
      </Block>

      <Block title="Leitor de tela">
        <Switch
          label="Avisar quem entra e sai da sala"
          description="O leitor de tela (NVDA, Narrador) fala o nome de quem entrou ou saiu da sua sala de voz."
          checked={s.announceVoice}
          onChange={(v) => s.set({ announceVoice: v })}
        />
        <p className="field-hint">
          As mensagens novas do canal aberto são lidas sozinhas. <Kbd>Tab</Kbd> anda entre os botões, <Kbd>Esc</Kbd> fecha qualquer janela
          {muteKey ? ` e dá para mutar com ${muteKey} de qualquer lugar` : ''}.{' '}
          <button type="button" className="link-btn" onClick={() => setState({ settingsOpen: 'keys' })}>
            Ver todos os atalhos
          </button>
        </p>
      </Block>
    </Page>
  );
}
