// Avisos da atualização que não cabem na pílula da barra de título: a que não
// instalou (com o plano B) e a cópia antiga "para todos os usuários".
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { dismissFailed, downloadInstaller, oldCopyPostponed, openSafeVersion, postponeOldCopy, removeOldCopy, STORE_URL, useUpdate } from '../../lib/updates.ts';
import { Button, Modal } from '../ui/index.tsx';

export function UpdateNotice() {
  const { failed, oldCopy, current, sac } = useUpdate(
    useShallow((s) => ({ failed: s.failed, oldCopy: s.oldCopy, current: s.current, sac: s.smartAppControl })),
  );
  const [later, setLater] = useState(oldCopyPostponed);

  if (failed) {
    return (
      <Modal
        title={`A atualização para a ${failed} não instalou`}
        eyebrow="atualização"
        onClose={dismissFailed}
        footer={
          <>
            <Button variant="quiet" onClick={dismissFailed}>
              Agora não
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                if (sac) openSafeVersion();
                else downloadInstaller();
                dismissFailed();
              }}
            >
              {!sac ? 'Baixar o instalador' : STORE_URL ? 'Abrir a Microsoft Store' : 'Abrir a versão web'}
            </Button>
          </>
        }
      >
        {sac ? (
          <p>
            Você continua na {current}, e nada foi perdido. O Controle inteligente de aplicativos deste PC barra programas sem assinatura, e o
            instalador da Sintonia é um deles.{' '}
            {STORE_URL ? 'Instale pela Microsoft Store: lá o app é assinado e se atualiza sozinho.' : 'Enquanto isso, use a versão web: é a mesma conta, no navegador.'}
          </p>
        ) : (
          <p>
            Você continua na {current}, e nada foi perdido. O Windows ou o antivírus pode ter barrado a instalação automática. Baixe o instalador
            pelo navegador, feche a Sintonia e abra o arquivo: sua conta e seus ajustes continuam aqui.
          </p>
        )}
      </Modal>
    );
  }

  if (oldCopy && !later) {
    const postpone = () => {
      postponeOldCopy();
      setLater(true);
    };
    return (
      <Modal
        title="Sobrou uma cópia antiga da Sintonia"
        eyebrow="atualização"
        onClose={postpone}
        footer={
          <>
            <Button variant="quiet" onClick={postpone}>
              Agora não
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                removeOldCopy();
                postpone();
              }}
            >
              Remover a cópia antiga
            </Button>
          </>
        }
      >
        <p>
          A Sintonia {current} agora fica só na sua conta e se atualiza sem pedir administrador. A cópia
          {oldCopy.version ? ` ${oldCopy.version}` : ''}, instalada para todos os usuários, continua no PC e o atalho dela abre a versão velha.
          O Windows vai pedir permissão para remover. Sua conta e seus ajustes continuam.
        </p>
      </Modal>
    );
  }

  return null;
}
