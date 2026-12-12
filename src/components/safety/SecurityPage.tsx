// Configurações → Conta e segurança.
import { DownloadSimple, Eye, EyeSlash, Key, Trash } from '@phosphor-icons/react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { LIMITS } from '../../../shared/protocol.ts';
import { changePassword } from '../../lib/actions.ts';
import { fmtDate } from '../../lib/format.ts';
import { downloadMyData, setBlocked } from '../../lib/safety.ts';
import { openModal, toast, useStore } from '../../lib/store.ts';
import { Block, Page } from '../settings/parts.tsx';
import { Avatar, Button, Field } from '../ui/index.tsx';
import { PrivacyLink, TermsLink } from './TermsGate.tsx';
import { isTouch } from '../../lib/device.ts';

export function SecurityPage() {
  const me = useStore((s) => s.me)!;
  return (
    <Page title="Conta e segurança" lead="Sua senha, quem você bloqueou e o que a Sintonia guarda sobre você.">
      <Block title="Conta">
        <dl className="conn-list">
          <div>
            <dt className="label">usuário</dt>
            <dd className="mono">@{me.username}</dd>
          </div>
          {me.createdAt ? (
            <div>
              <dt className="label">criada em</dt>
              <dd>{fmtDate(me.createdAt)}</dd>
            </div>
          ) : null}
        </dl>
      </Block>
      <PasswordBlock />
      <RecoveryBlock />
      <BlockedList />
      <DataBlock />
    </Page>
  );
}

function PasswordBlock() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      toast('Senha trocada. As outras sessões foram desconectadas.', 'ok');
    } catch (err: any) {
      setError({ field: err.field, message: err.message });
    }
    setBusy(false);
  };
  const type = show ? 'text' : 'password';
  return (
    <Block
      title="Senha"
      aside={
        <button type="button" className="link-btn" onClick={() => setShow((v) => !v)}>
          {show ? <EyeSlash size={14} weight="bold" /> : <Eye size={14} weight="bold" />} {show ? 'esconder' : 'mostrar'}
        </button>
      }
    >
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (current && next.length >= LIMITS.passwordMin) submit();
        }}
      >
        <div className="form-row">
          <Field label="Senha atual" htmlFor="pw-cur" error={error?.field === 'current' ? error.message : null}>
            <input id="pw-cur" type={type} className="input" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
          </Field>
          <Field
            label="Nova senha"
            htmlFor="pw-new"
            error={error && error.field !== 'current' ? error.message : null}
            hint={next && next.length < LIMITS.passwordMin ? `Faltam ${LIMITS.passwordMin - next.length} caracteres` : `${LIMITS.passwordMin}+ caracteres`}
          >
            <input id="pw-new" type={type} className="input" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
          </Field>
        </div>
        <div>
          <Button type="submit" variant="ghost" loading={busy} disabled={!current || next.length < LIMITS.passwordMin}>
            Trocar senha
          </Button>
        </div>
      </form>
    </Block>
  );
}

function RecoveryBlock() {
  const has = useStore((s) => s.me?.hasRecovery);
  return (
    <Block title="Se esquecer a senha" aside={<span className={`cap-chip mono${has ? ' is-ok' : ''}`}>{has ? 'código gerado' : 'sem código'}</span>}>
      <p className="field-hint">
        {has
          ? 'Você já gerou um código de recuperação. Perdeu? Gere outro: o antigo deixa de valer.'
          : 'A Sintonia não pede e-mail nem telefone. Sem um código de recuperação, quem esquece a senha perde a conta.'}
      </p>
      <div className="row-gap">
        <Button variant={has ? 'ghost' : 'primary'} icon={<Key size={16} weight="bold" />} onClick={() => openModal({ kind: 'new-recovery' })}>
          {has ? 'Gerar outro código' : 'Gerar código'}
        </Button>
      </div>
    </Block>
  );
}

function BlockedList() {
  const ids = useStore((s) => s.blocked);
  const users = useStore(useShallow((s) => s.blocked.map((id) => s.users[id])));
  return (
    <Block title="Pessoas bloqueadas">
      {ids.length === 0 ? (
        <p className="field-hint">Ninguém. Para bloquear, {isTouch() ? 'segure o dedo em cima da pessoa' : 'clique com o botão direito na pessoa'} ou abra o perfil dela.</p>
      ) : (
        <ul className="member-admin">
          {ids.map((id, i) => (
            <li key={id}>
              <Avatar user={users[i]} size={34} />
              <span className="grow">
                <strong>{users[i]?.displayName ?? 'Alguém de outro servidor'}</strong>
                {users[i] && <small className="mono">@{users[i].username}</small>}
              </span>
              <Button size="sm" variant="quiet" onClick={() => setBlocked(id, false)}>
                Desbloquear
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

function DataBlock() {
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      await downloadMyData();
      toast('Seus dados foram baixados.', 'ok');
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setBusy(false);
  };
  return (
    <Block title="Seus dados">
      <p className="field-hint">
        Veja a <PrivacyLink /> e as <TermsLink />.
      </p>
      <div className="row-gap">
        <Button variant="ghost" icon={<DownloadSimple size={16} weight="bold" />} onClick={download} loading={busy}>
          Baixar meus dados
        </Button>
        <Button variant="quiet" className="is-danger" icon={<Trash size={16} weight="bold" />} onClick={() => openModal({ kind: 'delete-account' })}>
          Apagar minha conta
        </Button>
      </div>
    </Block>
  );
}
