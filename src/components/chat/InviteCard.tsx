// Link de convite no chat vira um cartão com o servidor e o botão de entrar,
// como no Discord. Só links deste servidor da Sintonia (o mesmo endereço).
import { useEffect, useMemo, useState } from 'react';
import { findInviteCodes } from '../../../shared/invite.ts';
import type { InvitePreview } from '../../../shared/protocol.ts';
import { joinInvite, previewInvite } from '../../lib/actions.ts';
import { publicOrigin } from '../../lib/api.ts';
import { plural } from '../../lib/format.ts';
import { openServer, toast, useStore } from '../../lib/store.ts';
import { Button, ServerIcon } from '../ui/index.tsx';

/** Um minuto de memória por código: rolar o chat não refaz a busca. */
const cache = new Map<string, { at: number; job: Promise<InvitePreview> }>();
function lookup(code: string) {
  const hit = cache.get(code);
  if (hit && Date.now() - hit.at < 60_000) return hit.job;
  const job = previewInvite(code);
  cache.set(code, { at: Date.now(), job });
  job.catch(() => {});
  return job;
}

export function MessageInvites({ content }: { content: string }) {
  const codes = useMemo(() => {
    if (!content.includes('/convite/')) return [];
    try {
      return findInviteCodes(content, new URL(publicOrigin()).host);
    } catch {
      return [];
    }
  }, [content]);
  if (!codes.length) return null;
  return (
    <>
      {codes.map((code) => (
        <InviteCard key={code} code={code} />
      ))}
    </>
  );
}

function InviteCard({ code }: { code: string }) {
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inside = useStore((s) => Boolean(preview && s.servers[preview.server.id]));

  useEffect(() => {
    let alive = true;
    lookup(code)
      .then((p) => alive && setPreview(p))
      .catch((err) => alive && setError(err?.message || 'Esse convite não vale mais.'));
    return () => {
      alive = false;
    };
  }, [code]);

  const join = async () => {
    if (!preview) return;
    if (inside) return openServer(preview.server.id);
    setBusy(true);
    try {
      await joinInvite(code);
      toast(`Você entrou em ${preview.server.name}.`, 'ok');
    } catch (err: any) {
      toast(err?.message || 'Não deu para entrar.', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <div className="invite-card is-gone">
        <span className="invite-card-kicker label">Convite</span>
        <div className="invite-card-row">
          <span className="invite-card-void" aria-hidden="true" />
          <div className="invite-card-text">
            <strong>Sem sinal</strong>
            <small>{error}</small>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className={`invite-card${preview ? '' : ' is-loading'}`}>
      <span className="invite-card-kicker label">Te chamaram para um servidor</span>
      <div className="invite-card-row">
        {preview ? <ServerIcon server={preview.server} size={44} /> : <span className="invite-card-void" aria-hidden="true" />}
        <div className="invite-card-text">
          <strong>{preview?.server.name ?? 'Sintonizando…'}</strong>
          <small>{preview ? plural(preview.server.memberCount, 'membro', 'membros') : ' '}</small>
        </div>
        <Button variant={inside ? 'ghost' : 'primary'} size="sm" onClick={join} loading={busy} disabled={!preview}>
          {inside ? 'Abrir' : 'Entrar'}
        </Button>
      </div>
    </div>
  );
}
