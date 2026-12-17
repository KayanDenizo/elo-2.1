// A caixa de novidades: o que mudou nesta versão (veja lib/whatsNew.ts).
import { Newspaper } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { TERMS_VERSION } from '../../../shared/protocol.ts';
import { get, openModal, useStore } from '../../lib/store.ts';
import { oldCopyPostponed, useUpdate } from '../../lib/updates.ts';
import { useVoice } from '../../lib/voice/engine.ts';
import { currentRelease, markReleasesSeen, pendingReleases, RELEASES, type ReleaseItem } from '../../lib/whatsNew.ts';
import { Button, IconButton, Modal } from '../ui/index.tsx';
import { useCurtain } from './Curtain.tsx';

const KIND: Record<ReleaseItem['kind'], string> = { new: 'Novo', better: 'Melhorou', fix: 'Corrigido' };

/** Abre sozinha depois de uma atualização, quando não atrapalha nada. */
export function WhatsNewGate() {
  const free = useStore(
    (s) =>
      s.connection === 'ready' &&
      s.me != null &&
      !s.modal &&
      !s.settingsOpen &&
      // as regras de uso vêm antes
      !(typeof s.me.termsVersion === 'number' && s.me.termsVersion < TERMS_VERSION),
  );
  const inCall = useVoice((s) => Boolean(s.channelId));
  const notice = useUpdate((s) => Boolean(s.failed || (s.oldCopy && !oldCopyPostponed())));
  // a abertura da 4.0 vem primeiro; a caixa abre quando as cortinas saem
  const curtain = useCurtain((s) => s.playing);

  useEffect(() => {
    if (!free || inCall || notice || curtain) return;
    const t = setTimeout(() => {
      const me = get().me;
      if (!me || get().modal) return;
      const list = pendingReleases(me);
      markReleasesSeen();
      if (list.length) openModal({ kind: 'whats-new', releases: list.map((r) => r.version) });
    }, 700);
    return () => clearTimeout(t);
  }, [free, inCall, notice, curtain]);

  return null;
}

/** Todas as novidades, pelo botão das configurações. */
export const openWhatsNew = () => openModal({ kind: 'whats-new', releases: RELEASES.map((r) => r.version) });

/** O botão do topo: abre de novo o que mudou na versão de agora. */
export function NewsButton({ size = 19 }: { size?: number }) {
  // `modal` só está aqui para o aviso sumir assim que a caixa é aberta
  const fresh = useStore((s) => s.modal?.kind !== 'whats-new' && s.me != null && pendingReleases(s.me).length > 0);
  return (
    <IconButton
      label={fresh ? 'Novidades desta versão (você ainda não viu)' : 'Novidades desta versão'}
      tipSide="bottom"
      className={`news-btn${fresh ? ' is-fresh' : ''}`}
      onClick={() => {
        const me = get().me;
        const list = me ? pendingReleases(me) : [];
        markReleasesSeen();
        openModal({ kind: 'whats-new', releases: (list.length ? list : [currentRelease()]).map((r) => r.version) });
      }}
    >
      <Newspaper size={size} weight="bold" />
    </IconButton>
  );
}

/** No aplicativo o botão já mora na barra de cima; no site, no cabeçalho de cada tela. */
export const HeadNews = () => (window.eloDesktop ? null : <NewsButton />);

export function WhatsNewModal({ versions, onClose }: { versions: string[]; onClose: () => void }) {
  const [all, setAll] = useState(false);
  const list = RELEASES.filter((r) => all || versions.includes(r.version));
  return (
    <Modal
      title="O que mudou na Sintonia"
      onClose={onClose}
      width={500}
      className="whatsnew"
      footer={
        <>
          {list.length < RELEASES.length && (
            <Button variant="quiet" onClick={() => setAll(true)}>
              Ver as anteriores
            </Button>
          )}
          <Button variant="primary" onClick={onClose}>
            Entendi
          </Button>
        </>
      }
    >
      {list.map((r) => (
        <section key={r.version} className="whatsnew-release">
          <h3>Versão {r.version}</h3>
          <ul>
            {r.items.map((item) => (
              <li key={item.title} className={`is-${item.kind}`}>
                <em>{KIND[item.kind]}</em>
                <div>
                  <strong>{item.title}</strong>
                  <p>{item.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Modal>
  );
}
