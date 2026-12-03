// Denunciar, banir, guardar o código de recuperação e apagar a conta.
import { Check, Copy, DownloadSimple, Warning } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { LIMITS, REPORT_CATEGORIES, type DeletionPlan, type ID, type ReportCategory, type ReportKind } from '../../../shared/protocol.ts';
import { plural } from '../../lib/format.ts';
import { banMember, CATEGORY_LABEL, deleteAccount, deletionPlan, newRecoveryCode, sendReport, setBlocked } from '../../lib/safety.ts';
import { get, openModal, toast, useStore } from '../../lib/store.ts';
import { Button, Field, Modal, Switch } from '../ui/index.tsx';

// ------------------------------------------------------------ denunciar --
/** Quem responde pela coisa denunciada (para oferecer o bloqueio junto). */
function authorOf(kind: ReportKind, id: ID): ID | null {
  const s = get();
  if (kind === 'user') return id;
  if (kind === 'server') return null;
  return (
    Object.values(s.history)
      .flatMap((h) => h.items)
      .find((m) => m.id === id)?.authorId ?? null
  );
}

export function ReportModal({ what: kind, id, onClose }: { what: ReportKind; id: ID; onClose: () => void }) {
  const [author] = useState(() => authorOf(kind, id));
  const name = useStore((s) => (author ? (s.users[author]?.displayName ?? 'alguém') : (s.servers[id]?.name ?? 'servidor')));
  const alreadyBlocked = useStore((s) => Boolean(author && s.blocked.includes(author)));
  const [category, setCategory] = useState<ReportCategory | null>(null);
  const [details, setDetails] = useState('');
  const [block, setBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!category) return;
    setBusy(true);
    setError(null);
    try {
      await sendReport(kind, id, category, details.trim());
      if (block && author) await setBlocked(author, true);
      toast('Denúncia enviada. Quem cuida da Sintonia vai avaliar.', 'ok');
      onClose();
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };

  const title = kind === 'message' ? `Denunciar mensagem de ${name}` : kind === 'user' ? `Denunciar ${name}` : `Denunciar o servidor ${name}`;
  return (
    <Modal
      title={title}
      eyebrow="a pessoa não fica sabendo que foi você"
      onClose={onClose}
      width={580}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={submit} loading={busy} disabled={!category}>
            Enviar denúncia
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <div className="reasons" role="radiogroup" aria-label="Motivo">
          {REPORT_CATEGORIES.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={category === c} className={`reason${category === c ? ' is-on' : ''}`} onClick={() => setCategory(c)}>
              <i aria-hidden="true" />
              {CATEGORY_LABEL[c]}
            </button>
          ))}
        </div>
        <Field label="Quer contar mais? (opcional)" htmlFor="rep-details" error={error}>
          <textarea
            id="rep-details"
            className="textarea"
            rows={2}
            maxLength={LIMITS.reportDetailsMax}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="O que aconteceu, desde quando…"
          />
        </Field>
        {author && !alreadyBlocked && (
          <Switch checked={block} onChange={setBlock} label={`Bloquear ${name} também`} description="Vocês não trocam mais mensagem privada e o que ela diz fica escondido para você." />
        )}
        <p className="field-hint">
          {kind === 'message' ? 'Vai junto uma cópia da mensagem e das imagens dela.' : kind === 'user' ? 'Vai junto uma cópia do perfil.' : 'Vai junto o nome e o ícone do servidor.'} Em caso de
          risco imediato, ligue para o 190.
        </p>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- banir --
export function BanModal({ serverId, userId, onClose }: { serverId: ID; userId: ID; onClose: () => void }) {
  const user = useStore((s) => s.users[userId]);
  const server = useStore((s) => s.servers[serverId]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await banMember(serverId, userId, reason.trim());
      toast(`Você baniu ${user?.displayName ?? 'a pessoa'} de ${server?.name ?? 'servidor'}.`, 'ok');
      onClose();
    } catch (err: any) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Banir ${user?.displayName ?? ''}?`}
      eyebrow={server?.name}
      onClose={onClose}
      width={440}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={submit} loading={busy}>
            Banir
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <p className="confirm-body">A pessoa sai do servidor e nenhum convite a deixa voltar, até alguém desfazer em Configurações do servidor, Banidos.</p>
        <Field label="Motivo (só os admins veem)" htmlFor="ban-reason">
          <input id="ban-reason" className="input" maxLength={160} value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
        </Field>
      </div>
    </Modal>
  );
}

// ------------------------------------------------ código de recuperação --
export function RecoveryModal({ code, onClose }: { code: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const [warned, setWarned] = useState(false);
  const username = useStore((s) => s.me?.username ?? '');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      return toast('Não deu para copiar. Salve em arquivo ou anote.', 'error');
    }
    setCopied(true);
    setSaved(true);
    setTimeout(() => setCopied(false), 1600);
  };
  const download = () => {
    const text = `Sintonia: código de recuperação\r\n\r\nUsuário: ${username}\r\nCódigo: ${code}\r\n\r\nUse em "Esqueci a senha". Vale uma vez. Não mande para ninguém.\r\n`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `sintonia-recuperacao-${username}.txt`;
    a.click();
    setSaved(true);
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  // Fechar sem guardar avisa uma vez: o código não aparece de novo.
  const close = () => (saved || warned ? onClose() : setWarned(true));
  return (
    <Modal
      title="Guarde seu código de recuperação"
      eyebrow="se esquecer a senha"
      onClose={close}
      width={480}
      footer={
        <>
          <Button variant="quiet" className="foot-left" onClick={download} icon={<DownloadSimple size={16} weight="bold" />}>
            Salvar em arquivo
          </Button>
          <Button variant="primary" onClick={saved ? onClose : copy}>
            {saved ? 'Já guardei' : 'Copiar'}
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <button className="recovery-code mono" onClick={copy} title="Copiar">
          <span>{code}</span>
          {copied ? <Check size={18} weight="bold" /> : <Copy size={18} weight="bold" />}
        </button>
        {warned && !saved && (
          <p className="auth-error" role="alert">
            Você ainda não copiou nem salvou o código. Se quiser seguir sem ele, feche de novo.
          </p>
        )}
        <p className="field-hint">
          Ele só aparece agora. Sem ele, não dá para recuperar a conta, porque a Sintonia não pede e-mail nem telefone. Quem tiver o código entra na sua conta: não mande para ninguém.
        </p>
      </div>
    </Modal>
  );
}

// --------------------------------------------------------- apagar conta --
export function DeleteAccountModal({ onClose }: { onClose: () => void }) {
  const me = useStore((s) => s.me);
  const [plan, setPlan] = useState<DeletionPlan | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    deletionPlan()
      .then((p) => alive && setPlan(p))
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, []);

  const submit = async () => {
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(password);
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Apagar @${me?.username}?`}
      eyebrow="não tem volta"
      onClose={onClose}
      width={480}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={submit} loading={busy} disabled={!password || !plan}>
            Apagar minha conta
          </Button>
        </>
      }
    >
      <div className="form-stack">
        {plan && (
          <ul className="delete-plan">
            <li>
              Somem para todo mundo: {plural(plan.messages, 'mensagem', 'mensagens')} em canais, suas imagens e {plural(plan.conversations, 'conversa privada', 'conversas privadas')} (as duas
              partes).
            </li>
            {plan.servers.map((s) =>
              s.heir ? (
                <li key={s.id}>
                  <b>{s.name}</b> passa para <b>{s.heir}</b>.
                </li>
              ) : (
                <li key={s.id} className="is-danger">
                  <Warning size={15} weight="fill" /> <b>{s.name}</b> é apagado, porque só tem você.
                </li>
              ),
            )}
          </ul>
        )}
        <Field label="Sua senha, para confirmar" htmlFor="del-pass" error={error}>
          <input
            id="del-pass"
            type="password"
            className="input"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
        </Field>
      </div>
    </Modal>
  );
}

/** Pede a senha e mostra um código novo. */
export function NewRecoveryModal({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      openModal({ kind: 'recovery', code: await newRecoveryCode(password) });
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Gerar código de recuperação"
      eyebrow="se esquecer a senha"
      onClose={onClose}
      width={420}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={submit} loading={busy} disabled={!password}>
            Gerar
          </Button>
        </>
      }
    >
      <Field label="Sua senha" htmlFor="rec-pass" error={error} hint="O código anterior, se houver, deixa de valer.">
        <input
          id="rec-pass"
          type="password"
          className="input"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
      </Field>
    </Modal>
  );
}
