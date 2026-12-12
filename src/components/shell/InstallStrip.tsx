// Início do celular: convite para pôr a Sintonia na tela de início. Aparece uma
// vez e some de vez no X (continua em Configurações → Notificações).
import { Export, X } from '@phosphor-icons/react';
import { install, useInstall } from '../../lib/install.ts';
import { useSettings } from '../../lib/settings.ts';
import { Button } from '../ui/index.tsx';

/** iPhone: não existe botão de instalar, só este caminho. */
export function ShareHint() {
  return (
    <span>
      Toque em <Export size={17} weight="bold" className="share-glyph" aria-hidden /> <b>Compartilhar</b> e escolha <b>Adicionar à Tela de Início</b>.
    </span>
  );
}

export function InstallStrip() {
  const how = useInstall((s) => s.how);
  const hidden = useSettings((s) => s.installHidden);
  const set = useSettings((s) => s.set);
  if (!how || hidden) return null;
  return (
    <section className="install-strip" aria-label="Instalar a Sintonia">
      <img src="./icons/icon-192.png" width={46} height={46} alt="" />
      <div>
        <p>
          <b>Sintonia na tela de início</b>
        </p>
        <p className="install-how">{how === 'share' ? <ShareHint /> : 'Abre em tela cheia, sem a barra do navegador.'}</p>
      </div>
      <button className="icon-btn" aria-label="Agora não" onClick={() => set({ installHidden: true })}>
        <X size={16} weight="bold" />
      </button>
      {how === 'button' && (
        <Button size="sm" variant="primary" onClick={() => void install()}>
          Instalar
        </Button>
      )}
    </section>
  );
}
