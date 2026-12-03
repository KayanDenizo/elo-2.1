// Quem já tinha conta (ou quando as regras mudam) aceita antes de continuar.
import { useState } from 'react';
import { MIN_AGE, TERMS_VERSION } from '../../../shared/protocol.ts';
import { signOut } from '../../lib/actions.ts';
import { acceptTerms, privacyUrl, termsUrl } from '../../lib/safety.ts';
import { toast, useStore } from '../../lib/store.ts';
import { useVoice } from '../../lib/voice/engine.ts';
import { Button, Modal } from '../ui/index.tsx';

export function TermsGate() {
  const pending = useStore((s) => s.connection === 'ready' && s.me != null && typeof s.me.termsVersion === 'number' && s.me.termsVersion < TERMS_VERSION);
  // Não interrompe uma call: pergunta quando ela acabar.
  const inCall = useVoice((s) => Boolean(s.channelId));
  const [busy, setBusy] = useState(false);
  if (!pending || inCall) return null;

  const accept = async () => {
    setBusy(true);
    try {
      await acceptTerms();
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setBusy(false);
  };

  return (
    <Modal
      title="As regras da Sintonia"
      eyebrow="antes de continuar"
      onClose={() => {}}
      width={460}
      className="is-gate"
      footer={
        <>
          <Button variant="quiet" className="foot-left" onClick={() => signOut()}>
            Sair da conta
          </Button>
          <Button variant="primary" onClick={accept} loading={busy}>
            Aceito
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <p className="confirm-body">
          A Sintonia agora tem <TermsLink /> e <PrivacyLink />. Em resumo: respeite as pessoas, nada ilegal, e você precisa ter {MIN_AGE} anos ou mais.
        </p>
        <p className="field-hint">Também dá para denunciar, bloquear, baixar seus dados e apagar a conta em Configurações, Conta e segurança.</p>
      </div>
    </Modal>
  );
}

export function TermsLink() {
  return (
    <a href={termsUrl()} target="_blank" rel="noreferrer">
      regras de uso
    </a>
  );
}

export function PrivacyLink() {
  return (
    <a href={privacyUrl()} target="_blank" rel="noreferrer">
      política de privacidade
    </a>
  );
}
