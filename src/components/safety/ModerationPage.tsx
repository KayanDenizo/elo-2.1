// Configurações → Denúncias. Só para quem está em ADMIN_USERS no servidor.
import { CheckCircle, ShieldWarning } from '@phosphor-icons/react';
import { useCallback, useEffect, useState } from 'react';
import type { Report, SuspendedUser } from '../../../shared/protocol.ts';
import { apiBase } from '../../lib/api.ts';
import { fmtFull, fmtStamp } from '../../lib/format.ts';
import { CATEGORY_LABEL, listReports, listSuspended, resolveReport, unsuspend } from '../../lib/safety.ts';
import { openLightbox, toast, useStore } from '../../lib/store.ts';
import { Block, Page } from '../settings/parts.tsx';
import { Avatar, Button, Segmented } from '../ui/index.tsx';

type Tab = 'open' | 'closed' | 'suspended';

const STATUS_LABEL: Record<Report['status'], string> = {
  open: 'aberta',
  removed: 'conteúdo removido',
  suspended: 'conta suspensa',
  removed_suspended: 'removido e conta suspensa',
  dismissed: 'nada a fazer',
};

export function ModerationPage() {
  const [tab, setTab] = useState<Tab>('open');
  const open = useStore((s) => s.openReports);
  const [reports, setReports] = useState<Report[] | null>(null);
  const [suspended, setSuspended] = useState<SuspendedUser[] | null>(null);

  const load = useCallback(async () => {
    try {
      if (tab === 'suspended') setSuspended(await listSuspended());
      else setReports(await listReports(tab));
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }, [tab]);

  // Recarrega ao trocar de aba e quando chega (ou sai) uma denúncia.
  useEffect(() => {
    load();
  }, [load, open]);

  return (
    <Page title="Denúncias" lead="O que as pessoas denunciaram neste servidor da Sintonia. Só você e os outros responsáveis veem.">
      <Segmented
        label="Ver"
        value={tab}
        onChange={(t) => {
          setReports(null);
          setSuspended(null);
          setTab(t);
        }}
        options={[
          { value: 'open', label: open ? `Abertas (${open})` : 'Abertas' },
          { value: 'closed', label: 'Respondidas' },
          { value: 'suspended', label: 'Contas suspensas' },
        ]}
      />
      {tab === 'suspended' ? (
        <SuspendedList users={suspended} onChange={setSuspended} />
      ) : reports === null ? (
        <p className="field-hint">carregando…</p>
      ) : reports.length === 0 ? (
        <div className="reports-empty">
          <CheckCircle size={28} weight="duotone" />
          <p>{tab === 'open' ? 'Nenhuma denúncia esperando.' : 'Nada respondido ainda.'}</p>
        </div>
      ) : (
        <ul className="reports">
          {uniq(reports, tab === 'open').map((r) => (
            <ReportCard key={r.id} report={r} others={reports.filter((o) => o !== r && sameThing(o, r) && tab === 'open')} onDone={load} />
          ))}
        </ul>
      )}
    </Page>
  );
}

const sameThing = (a: Report, b: Report) =>
  a.kind === b.kind && a.target?.id === b.target?.id && a.snapshot.createdAt === b.snapshot.createdAt && a.snapshot.serverName === b.snapshot.serverName && a.snapshot.content === b.snapshot.content;

/** Várias denúncias da mesma coisa viram um cartão só. */
function uniq(list: Report[], group: boolean) {
  return group ? list.filter((r, i) => list.findIndex((o) => sameThing(o, r)) === i) : list;
}

function ReportCard({ report: r, others, onDone }: { report: Report; others: Report[]; onDone: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const s = r.snapshot;

  const resolve = async (key: string, input: { remove: boolean; suspend: boolean }) => {
    setBusy(key);
    try {
      await resolveReport(r.id, { ...input, reason: reason.trim() });
      toast('Denúncia respondida.', 'ok');
      onDone();
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setBusy(null);
  };

  const removeLabel = r.kind === 'message' ? 'Apagar mensagem' : r.kind === 'user' ? 'Limpar perfil' : 'Apagar servidor';
  const canSuspend = r.target && !r.target.suspended && !r.target.isAdmin;

  return (
    <li className="report">
      <header className="report-head">
        <ShieldWarning size={18} weight="fill" />
        <strong>{CATEGORY_LABEL[r.category]}</strong>
        {r.count > 1 && <span className="cap-chip mono">{r.count} denúncias</span>}
        <time className="mono" title={fmtFull(r.createdAt)}>
          {fmtStamp(r.createdAt)}
        </time>
      </header>

      <div className="report-body">
        {r.kind === 'message' && (
          <>
            <p className="report-who">
              <b>{r.target?.displayName ?? 'conta apagada'}</b> {r.target && <span className="mono">@{r.target.username}</span>} em {s.where}
              {s.createdAt ? `, ${fmtStamp(s.createdAt)}` : ''}
            </p>
            {s.content && <blockquote>{s.content}</blockquote>}
            {s.attachments && s.attachments.length > 0 && <Images list={s.attachments} />}
          </>
        )}
        {r.kind === 'user' && (
          <>
            <p className="report-who">
              Perfil de <b>{s.displayName}</b> <span className="mono">@{s.username}</span>
            </p>
            <div className="report-profile">
              {s.avatar && <img src={s.avatar} alt="Foto denunciada" />}
              <div>
                {s.statusText && <p>{s.statusText}</p>}
                {s.bio && <blockquote>{s.bio}</blockquote>}
                {!s.statusText && !s.bio && !s.avatar && !s.banner && <p className="field-hint">Sem foto, recado ou texto.</p>}
              </div>
            </div>
            {(s.avatarAnim || s.banner) && (
              <div className="report-media">
                {s.avatarAnim && <img src={apiBase() + s.avatarAnim} alt="Foto animada denunciada (arquivo inteiro)" />}
                {s.banner && <img src={apiBase() + s.banner} alt="Banner denunciado (arquivo inteiro)" />}
              </div>
            )}
          </>
        )}
        {r.kind === 'server' && (
          <p className="report-who">
            Servidor <b>{s.serverName}</b>, {s.memberCount} pessoas. Dono: <b>{r.target?.displayName ?? 'conta apagada'}</b> {r.target && <span className="mono">@{r.target.username}</span>}
          </p>
        )}
        {[r, ...others]
          .filter((x) => x.details)
          .map((x) => (
            <p key={x.id} className="report-details">
              <b>{x.reporter?.displayName ?? 'Alguém'}:</b> {x.details}
            </p>
          ))}
        {!r.details && others.every((o) => !o.details) && <p className="field-hint">Denunciado por {r.reporter?.displayName ?? 'uma conta apagada'}, sem comentário.</p>}
        {!r.live && <p className="field-hint">O conteúdo já não existe mais.</p>}
        {r.target?.suspended && <p className="field-hint">Esta conta já está suspensa.</p>}
      </div>

      {r.status === 'open' ? (
        <footer className="report-foot">
          {asking ? (
            <>
              <input className="input grow" placeholder="Motivo (a pessoa vê ao tentar entrar)" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus aria-label="Motivo da suspensão" />
              <Button size="sm" variant="quiet" onClick={() => setAsking(false)}>
                Voltar
              </Button>
              <Button size="sm" variant="danger" disabled={!reason.trim()} loading={busy === 'suspend'} onClick={() => resolve('suspend', { remove: r.live && r.kind !== 'server', suspend: true })}>
                {r.live && r.kind !== 'server' ? `${removeLabel} e suspender` : 'Suspender'}
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="quiet" loading={busy === 'dismiss'} onClick={() => resolve('dismiss', { remove: false, suspend: false })}>
                Nada a fazer
              </Button>
              <span className="grow" />
              {r.live && (
                <Button size="sm" variant="ghost" loading={busy === 'remove'} onClick={() => resolve('remove', { remove: true, suspend: false })}>
                  {removeLabel}
                </Button>
              )}
              {canSuspend && (
                <Button size="sm" variant="danger" onClick={() => setAsking(true)}>
                  Suspender conta…
                </Button>
              )}
            </>
          )}
        </footer>
      ) : (
        <footer className="report-foot">
          <span className="role-chip label">{STATUS_LABEL[r.status]}</span>
          {r.resolvedAt && <span className="field-hint">{fmtStamp(r.resolvedAt)}</span>}
        </footer>
      )}
    </li>
  );
}

/** Imagem denunciada começa borrada: só aparece se a pessoa quiser ver. */
function Images({ list }: { list: NonNullable<Report['snapshot']['attachments']> }) {
  const [shown, setShown] = useState<Record<string, boolean>>({});
  return (
    <div className="report-images">
      {list.map((a) => {
        const src = apiBase() + a.url;
        return (
          <button
            key={a.id}
            className={shown[a.id] ? '' : 'is-hidden'}
            onClick={() => (shown[a.id] ? openLightbox({ src, name: a.name, width: a.width, height: a.height }) : setShown((s) => ({ ...s, [a.id]: true })))}
          >
            <img src={src} alt={shown[a.id] ? a.name || 'Imagem denunciada' : 'Imagem escondida'} />
            {!shown[a.id] && <span className="label">mostrar</span>}
          </button>
        );
      })}
    </div>
  );
}

function SuspendedList({ users, onChange }: { users: SuspendedUser[] | null; onChange: (u: SuspendedUser[]) => void }) {
  if (!users) return <p className="field-hint">carregando…</p>;
  return (
    <Block title="Contas suspensas">
      {users.length === 0 ? (
        <p className="field-hint">Nenhuma conta suspensa.</p>
      ) : (
        <ul className="member-admin">
          {users.map(({ user, reason, suspendedAt }) => (
            <li key={user.id}>
              <Avatar user={user} size={34} />
              <span className="grow">
                <strong>{user.displayName}</strong>
                <small>
                  <span className="mono">@{user.username}</span> · {fmtStamp(suspendedAt)}
                  {reason ? ` · ${reason}` : ''}
                </small>
              </span>
              <Button
                size="sm"
                variant="quiet"
                onClick={() =>
                  unsuspend(user.id)
                    .then(onChange)
                    .catch((e) => toast(e.message, 'error'))
                }
              >
                Reativar
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}
