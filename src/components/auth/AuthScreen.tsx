import { ArrowLeft, ArrowRight } from '@phosphor-icons/react';
import { useEffect, useState, type FormEvent } from 'react';
import { LIMITS, MIN_AGE } from '../../../shared/protocol.ts';
import { login, recoverAccount, register, setServerUrl } from '../../lib/actions.ts';
import { ApiError, normalizeServerUrl, probeServer } from '../../lib/api.ts';
import { isTouch } from '../../lib/device.ts';
import { useSettings } from '../../lib/settings.ts';
import { useStore } from '../../lib/store.ts';
import { Button, Field, Segmented } from '../ui/index.tsx';
import { PrivacyLink, TermsLink } from '../safety/TermsGate.tsx';
import { RadioScene } from './LazyRadioScene.tsx';
import { hasPendingInvite } from '../../lib/inviteOpen.ts';

type Mode = 'login' | 'register' | 'recover';

const TITLE: Record<Mode, { title: string; lead: string }> = {
  login: { title: 'De volta ao ar.', lead: 'Entre com o usuário e a senha que você criou.' },
  register: { title: 'Sua conta na Sintonia.', lead: 'Leva meio minuto. Seus amigos te acham pelo nome de usuário.' },
  recover: { title: 'Esqueceu a senha?', lead: 'Use o código de recuperação que você guardou ao criar a conta e escolha outra senha.' },
};

export function AuthScreen() {
  const [mode, setMode] = useState<Mode>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const scene3d = useSettings((s) => s.scene3d);
  const reduceMotion = useSettings((s) => s.reduceMotion);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'login') await login(username, password);
      else if (mode === 'recover') await recoverAccount(username, code.trim(), password);
      else await register(username, password, displayName.trim());
    } catch (err) {
      const apiErr = err as ApiError;
      setError({ field: apiErr.field, message: apiErr.message });
      setBusy(false);
    }
  }

  const switchTo = (m: Mode) => {
    setMode(m);
    setPassword('');
    setError(null);
  };
  const ready = Boolean(username && password && (mode !== 'register' || agreed) && (mode !== 'recover' || code.trim()));

  const errFor = (field: string) => (error?.field === field ? error.message : null);

  return (
    <div className="auth">
      <section className="auth-hero">
        {scene3d && <RadioScene className="auth-scene" zoom={1.25} animate={!reduceMotion} />}

        <header className="auth-brand">
          <span className="wordmark display">sintonia</span>
          <span className="label auth-version">v{__APP_VERSION__} · {window.eloDesktop ? 'desktop' : 'web'}</span>
        </header>

        <div className="auth-pitch">
          <h1 className="display auth-headline">
            Transmita o jogo,
            <br />
            <span>não o eco.</span>
          </h1>
          <p className="auth-sub">
            Servidores, canais de voz e transmissão de tela para o seu grupo. O som que vai na transmissão é só o do
            jogo — sua voz não volta para você.
          </p>
          <dl className="spec">
            <div>
              <dt className="label">Voz</dt>
              <dd>ponto a ponto · Opus</dd>
            </div>
            <div>
              <dt className="label">Tela</dt>
              <dd>até 1080p a 60 quadros</dd>
            </div>
            <div>
              <dt className="label">Som</dt>
              <dd>só o app escolhido, em estéreo</dd>
            </div>
          </dl>
        </div>

        <Dial />
      </section>

      <section className="auth-panel">
        <form className="auth-form" onSubmit={submit} noValidate>
          {mode === 'recover' ? (
            <Button type="button" size="sm" variant="quiet" className="auth-back" icon={<ArrowLeft size={15} weight="bold" />} onClick={() => switchTo('login')}>
              Voltar
            </Button>
          ) : (
            <Segmented
              label="Entrar ou criar conta"
              value={mode}
              onChange={(m) => {
                setMode(m);
                setError(null);
              }}
              options={[
                { value: 'login', label: 'Entrar' },
                { value: 'register', label: 'Criar conta' },
              ]}
            />
          )}

          <div className="auth-title" key={mode}>
            <h2>{TITLE[mode].title}</h2>
            <p>{TITLE[mode].lead}</p>
          </div>
          {mode !== 'recover' && hasPendingInvite() && (
            <p className="auth-invite">Te chamaram para um servidor. Entre ou crie sua conta e o convite abre em seguida.</p>
          )}

          <Field
            label={mode === 'register' ? 'Nome de usuário' : 'Usuário'}
            htmlFor="auth-user"
            error={errFor('username')}
            hint={mode === 'register' ? 'Minúsculas, números, ponto e _' : undefined}
          >
            <input
              id="auth-user"
              className="input"
              autoComplete="username"
              spellCheck={false}
              maxLength={LIMITS.usernameMax}
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ''))}
              autoCapitalize="none"
              autoCorrect="off"
              autoFocus={!isTouch()}
            />
          </Field>

          {mode === 'register' && (
            <div className="auth-extra">
              <Field label="Como te chamam" htmlFor="auth-name" error={errFor('displayName')} hint="Aparece nas conversas. Dá para mudar depois.">
                <input
                  id="auth-name"
                  className="input"
                  maxLength={LIMITS.displayNameMax}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </Field>
            </div>
          )}

          {mode === 'recover' && (
            <div className="auth-extra">
              <Field label="Código de recuperação" htmlFor="auth-code" error={errFor('code')}>
                <input
                  id="auth-code"
                  className="input mono"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={40}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                />
              </Field>
            </div>
          )}

          <Field
            label={mode === 'recover' ? 'Senha nova' : 'Senha'}
            htmlFor="auth-pass"
            error={errFor('password')}
            hint={mode === 'login' ? undefined : `${LIMITS.passwordMin} caracteres ou mais`}
          >
            <input
              id="auth-pass"
              className="input"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>

          {mode === 'login' && (
            <button type="button" className="link-btn auth-forgot" onClick={() => switchTo('recover')}>
              Esqueci a senha
            </button>
          )}

          {mode === 'register' && (
            <label className="auth-agree">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>
                Tenho {MIN_AGE} anos ou mais e aceito as <TermsLink /> e a <PrivacyLink />.
              </span>
            </label>
          )}

          {error && !error.field && (
            <p className="auth-error" role="alert">
              {error.message}
            </p>
          )}

          <Button
            variant="primary"
            size="lg"
            type="submit"
            loading={busy}
            disabled={!ready}
            icon={<ArrowRight size={18} weight="bold" />}
            className="auth-submit"
          >
            {mode === 'login' ? 'Entrar' : mode === 'recover' ? 'Trocar senha e entrar' : 'Criar conta'}
          </Button>
        </form>

        <ServerPicker />
      </section>
    </div>
  );
}

/** Mostra (e deixa trocar) em qual servidor da Sintonia a pessoa está entrando. */
function ServerPicker() {
  const serverUrl = useStore((s) => s.serverUrl);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(serverUrl);
  const [status, setStatus] = useState<'checking' | 'ok' | 'down'>('checking');

  useEffect(() => {
    let alive = true;
    setStatus('checking');
    probeServer(serverUrl).then((r) => alive && setStatus(r.ok ? 'ok' : 'down'));
    const iv = setInterval(() => probeServer(serverUrl).then((r) => alive && setStatus(r.ok ? 'ok' : 'down')), 8000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [serverUrl]);

  if (editing) {
    return (
      <form
        className="server-picker is-editing"
        onSubmit={(e) => {
          e.preventDefault();
          const url = normalizeServerUrl(draft);
          if (url) setServerUrl(url);
          setEditing(false);
        }}
      >
        <input
          className="input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="https://elo.seudominio.com"
          aria-label="Endereço do servidor"
          autoFocus
          spellCheck={false}
        />
        <Button size="sm" type="submit" variant="ghost">
          Usar
        </Button>
      </form>
    );
  }

  const host = serverUrl.replace(/^https?:\/\//, '');
  return (
    <div className="server-picker">
      <i className={`server-led is-${status}`} aria-hidden="true" />
      <span className="label">Servidor</span>
      <span className="server-host mono">{host}</span>
      <span className="server-state">{status === 'ok' ? 'no ar' : status === 'down' ? 'sem resposta' : '…'}</span>
      <button className="link-btn" onClick={() => (setDraft(serverUrl), setEditing(true))}>
        trocar
      </button>
    </div>
  );
}

/** Régua de dial de rádio, com o ponteiro passeando devagar. Puro enfeite. */
function Dial() {
  const ticks = Array.from({ length: 61 }, (_, i) => i);
  return (
    <div className="dial" aria-hidden="true">
      <div className="dial-ticks">
        {ticks.map((i) => (
          <i key={i} className={i % 10 === 0 ? 'major' : i % 5 === 0 ? 'mid' : ''} />
        ))}
      </div>
      <div className="dial-nums mono">
        {[88, 92, 96, 100, 104, 108, 112].map((n) => (
          <span key={n}>{n}</span>
        ))}
      </div>
      <b className="dial-needle" />
    </div>
  );
}
