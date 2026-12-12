import { CaretLeft } from '@phosphor-icons/react';
import { useDevice } from '../../lib/device.ts';
import { dmList, goBack, isDmUnread, serverPingCount, useStore } from '../../lib/store.ts';

/** Celular: volta para a lista. Acende um ponto se tem gente me chamando em outro lugar. */
export function BackButton() {
  const phone = useDevice((s) => s.phone);
  const waiting = useStore((s) => {
    const here = s.view.kind === 'dm' ? s.view.threadId : null;
    return dmList(s).some((t) => t.id !== here && isDmUnread(s, t)) || s.serverOrder.some((id) => serverPingCount(s, id) > 0);
  });
  if (!phone) return null;
  return (
    <button type="button" className="back-btn" onClick={goBack} aria-label={waiting ? 'Voltar. Tem mensagem para você em outra conversa' : 'Voltar'}>
      <CaretLeft size={22} weight="bold" />
      {waiting && <i aria-hidden="true" />}
    </button>
  );
}
