// "Com a Sintonia fechada": liga o aviso neste aparelho (lib/push.ts). No
// iPhone o navegador só deixa depois de ir para a tela de início, então em vez
// do botão aparece o caminho até lá.
import { useState } from 'react';
import { api, ApiError } from '../../lib/api.ts';
import { canPush, disablePush, enablePush, needsInstallToPush, usePush } from '../../lib/push.ts';
import { useSettings } from '../../lib/settings.ts';
import { toast } from '../../lib/store.ts';
import { ShareHint } from '../shell/InstallStrip.tsx';
import { Button, Switch } from '../ui/index.tsx';
import { Block } from './parts.tsx';

export function PushBlock() {
  const wanted = useSettings((s) => s.pushClosed);
  const on = usePush((s) => s.on);
  const [busy, setBusy] = useState(false);

  if (needsInstallToPush()) {
    return (
      <Block title="Com a Sintonia fechada">
        <p className="field-hint">
          No iPhone, os avisos só chegam com a Sintonia na tela de início. <ShareHint /> Depois abra por lá e volte aqui para ligar.
        </p>
      </Block>
    );
  }
  if (!canPush()) return null;

  const run = async (job: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await job();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
    setBusy(false);
  };

  return (
    <Block title="Com a Sintonia fechada">
      <Switch
        label="Avisar neste aparelho"
        description="Mensagem no privado, alguém te chamando num canal e ligação. Só quando você não está com a Sintonia na frente em nenhum lugar."
        checked={wanted}
        disabled={busy}
        onChange={(v) => void run(v ? enablePush : disablePush)}
      />
      {wanted && on && (
        <div>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() =>
              void run(() =>
                api('POST', '/push/test', {}).catch((err) => {
                  throw new Error(err instanceof ApiError ? err.message : 'Sem conexão com a Sintonia agora.');
                }),
              )
            }
          >
            Mandar um teste
          </Button>
        </div>
      )}
    </Block>
  );
}
