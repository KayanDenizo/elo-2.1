import { X } from '@phosphor-icons/react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import type { PresenceStatus, PublicUser } from '../../../shared/protocol.ts';
import { initials } from '../../lib/format.ts';
import { USER_VOLUME_MAX } from '../../lib/settings.ts';
import { useBack } from '../../lib/back.ts';
import { isTouch } from '../../lib/device.ts';
import { layers } from '../../lib/leaveChat.ts';
import { useLeaving } from '../../lib/motion.ts';
import { subscribeLevel } from '../../lib/voice/levels.ts';
import { CroppedImg } from '../profile/Media.tsx';

// ------------------------------------------------------------- Avatar -----
export function Avatar({
  user,
  size = 32,
  status,
  speaking,
  levelKey,
  ring = 'var(--ink-1)',
  animate,
}: {
  user: (Pick<PublicUser, 'displayName' | 'accent' | 'avatar'> & Partial<Pick<PublicUser, 'avatarAnim'>>) | null | undefined;
  size?: number;
  status?: PresenceStatus;
  /** Liga o balãozinho de fala. */
  speaking?: boolean;
  /** Fonte de nível que mexe as barrinhas do balão (ex.: "self", "voice:<sessão>"). */
  levelKey?: string | null;
  ring?: string;
  /** Roda a foto animada (GIF) sempre. Sem isso, só enquanto a pessoa fala ou com o mouse em cima. */
  animate?: boolean;
}) {
  const name = user?.displayName || '?';
  const ref = useRef<HTMLSpanElement>(null);
  const lively = useLively(ref, Boolean(user?.avatarAnim) && !animate, Boolean(speaking));
  const style = {
    '--size': `${size}px`,
    '--accent': user?.accent || 'var(--paper-4)',
    '--ring': ring,
  } as CSSProperties;
  return (
    <span ref={ref} className={`avatar${speaking ? ' is-speaking' : ''}`} style={style} aria-hidden="true">
      {user?.avatar ? <img src={user.avatar} alt="" draggable={false} /> : <span className="avatar-initials">{initials(name)}</span>}
      {(animate || lively) && user?.avatarAnim && (
        <span className="avatar-anim">
          <CroppedImg media={user.avatarAnim} />
        </span>
      )}
      {status && <i className={`status-dot status-${status}`} />}
      {levelKey !== undefined && <SpeechBubble on={Boolean(speaking)} levelKey={levelKey} />}
    </span>
  );
}

/** O que conta como "passar o mouse na pessoa": a linha ou o cartão inteiro, não só a foto. */
const HOVER_AREA = '.msg, .voice-user, .tile, .member';
/** Segura o GIF entre uma palavra e outra, para ele não recomeçar a cada sílaba. */
const LIVELY_LINGER_MS = 1400;

/** A foto animada roda quando a pessoa fala ou quando o mouse passa nela. */
function useLively(ref: RefObject<HTMLElement | null>, enabled: boolean, speaking: boolean): boolean {
  const [hover, setHover] = useState(false);
  const [talking, setTalking] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    const area = el.closest(HOVER_AREA) ?? el.closest('button, a') ?? el;
    // no dedo não existe "passar por cima": o toque deixaria o GIF preso rodando
    const over = (e: Event) => (e as PointerEvent).pointerType !== 'touch' && setHover(true);
    const out = () => setHover(false);
    area.addEventListener('pointerenter', over);
    area.addEventListener('pointerleave', out);
    return () => {
      area.removeEventListener('pointerenter', over);
      area.removeEventListener('pointerleave', out);
      setHover(false);
    };
  }, [enabled, ref]);
  useEffect(() => {
    if (!enabled) return setTalking(false);
    if (speaking) return setTalking(true);
    const t = setTimeout(() => setTalking(false), LIVELY_LINGER_MS);
    return () => clearTimeout(t);
  }, [enabled, speaking]);
  return enabled && (hover || talking);
}

/**
 * Balãozinho de fala — no lugar do anel verde. Aparece com uma molinha quando
 * a pessoa fala, e as três barrinhas dentro dele seguem o volume da voz de
 * verdade (mexendo no DOM direto, sem re-render). A cor é a da pessoa.
 */
export function SpeechBubble({ on, levelKey, className = '' }: { on: boolean; levelKey?: string | null; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !on || !levelKey) return;
    return subscribeLevel(levelKey, (level) => {
      // 0.3 ≈ limiar de fala; 0.85 ≈ grito. Abaixo/acima disso, satura.
      const v = Math.max(0, Math.min(1, (level - 0.3) / 0.55));
      el.style.setProperty('--lvl', v.toFixed(3));
    });
  }, [on, levelKey]);
  return (
    <span ref={ref} className={`speech${on ? ' is-on' : ''} ${className}`} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

export function ServerIcon({
  server,
  size = 48,
}: {
  server: { name: string; accent: string; icon: string | null };
  size?: number;
}) {
  return (
    <span className="server-icon" style={{ '--size': `${size}px`, '--accent': server.accent } as CSSProperties}>
      {server.icon ? <img src={server.icon} alt="" draggable={false} /> : <span>{initials(server.name, 3)}</span>}
    </span>
  );
}

// ------------------------------------------------------------- Button -----
type Variant = 'primary' | 'ghost' | 'quiet' | 'danger' | 'live';
export function Button({
  variant = 'ghost',
  size = 'md',
  loading,
  icon,
  children,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: ReactNode;
}) {
  return (
    <button
      {...rest}
      className={`btn btn-${variant} btn-${size}${loading ? ' is-loading' : ''} ${className}`}
      disabled={loading || rest.disabled}
    >
      {icon && <span className="btn-icon">{icon}</span>}
      {children && <span className="btn-text">{children}</span>}
    </button>
  );
}

export function IconButton({
  label,
  children,
  active,
  danger,
  className = '',
  tipSide = 'top',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean; danger?: boolean; tipSide?: 'top' | 'bottom' | 'right' | 'left' }) {
  return (
    <button
      className={`icon-btn${active ? ' is-active' : ''}${danger ? ' is-danger' : ''} ${className}`}
      aria-label={label}
      data-tip={label}
      data-tip-side={tipSide}
      {...rest}
    >
      {children}
    </button>
  );
}

// -------------------------------------------------------------- Field -----
export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className={`field${error ? ' has-error' : ''}`}>
      <label className="field-label label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="field-hint">{hint}</p>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------- Switch -----
export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className={`switch-row${disabled ? ' is-disabled' : ''}`}>
      <div className="grow">
        <label htmlFor={id} className="switch-label">
          {label}
        </label>
        {description && <p className="switch-desc">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        className={`switch${checked ? ' is-on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <i />
      </button>
    </div>
  );
}

// ------------------------------------------------------------- Slider -----
export function Slider({
  value,
  min = 0,
  max = 1,
  step = 0.01,
  onChange,
  label,
  format = (v) => `${Math.round(v * 100)}%`,
  marks,
}: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (v: number) => void;
  label: string;
  format?: (v: number) => string;
  marks?: number[];
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="slider">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        aria-valuetext={format(value)}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ '--pct': `${pct}%` } as CSSProperties}
      />
      <output className="slider-value mono">{format(value)}</output>
      {marks && (
        <div className="slider-marks" aria-hidden="true">
          {marks.map((m) => (
            <i key={m} style={{ left: `${((m - min) / (max - min)) * 100}%` }} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Volume de uma pessoa, de 0 a 200%. O 100% tem um risquinho e "gruda" quando
 * o controle passa perto dele, para voltar ao normal sem caçar o ponto.
 */
export function UserVolumeSlider({ name, value, onChange }: { name: string; value: number; onChange: (v: number) => void }) {
  return (
    <Slider
      label={`Volume de ${name}`}
      value={value}
      max={USER_VOLUME_MAX}
      marks={[1]}
      onChange={(v) => onChange(Math.abs(v - 1) < 0.05 ? 1 : v)}
    />
  );
}

// ---------------------------------------------------------- Segmented -----
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string; disabled?: boolean }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  // Um "trilho" desliza até a opção escolhida (em vez de trocar de fundo seco).
  const ref = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const on = el.querySelector<HTMLElement>('button[aria-checked="true"]');
      setThumb(on ? { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, options.length]);
  useEffect(() => {
    // Só anima depois da primeira medida — senão o trilho "voa" do canto ao abrir.
    if (thumb && !ready) requestAnimationFrame(() => setReady(true));
  }, [thumb, ready]);

  return (
    <div className={`segmented${ready ? ' is-ready' : ''}`} role="radiogroup" aria-label={label} ref={ref}>
      {thumb && (
        <span
          className="segmented-thumb"
          aria-hidden="true"
          style={{ width: thumb.w, height: thumb.h, transform: `translate(${thumb.x}px, ${thumb.y}px)` }}
        />
      )}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={o.disabled}
          className={value === o.value ? 'is-on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// -------------------------------------------------------------- Modal -----
// --------------------------------------------------------- foco preso -----
// Com um diálogo aberto, o Tab dá a volta dentro dele (não escapa para o app
// lá atrás) e, ao fechar, o foco volta para quem abriu. Diálogos empilhados:
// só o de cima prende.
const traps: RefObject<HTMLElement | null>[] = [];
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** `polite`: ao fechar, só devolve o foco se ele ficou perdido (a pessoa pode já ter clicado em outro lugar). */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active = true, polite = false) {
  useEffect(() => {
    if (!active) return;
    const opener = document.activeElement as HTMLElement | null;
    traps.push(ref);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || traps[traps.length - 1] !== ref) return;
      const box = ref.current;
      if (!box) return;
      const els = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
      if (!els.length) {
        e.preventDefault();
        box.focus();
        return;
      }
      const first = els[0];
      const last = els[els.length - 1];
      const at = document.activeElement;
      const inside = box.contains(at);
      if (e.shiftKey && (!inside || at === first || at === box)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || at === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      const i = traps.lastIndexOf(ref);
      if (i >= 0) traps.splice(i, 1);
      const lost = !document.activeElement || document.activeElement === document.body;
      if (opener?.isConnected && (lost || !polite)) opener.focus({ preventScroll: true });
    };
  }, [active, ref, polite]);
}

export function Modal({
  title,
  sub,
  onClose,
  children,
  footer,
  width = 480,
  className = '',
}: {
  title: ReactNode;
  /** uma linha embaixo do título, só se ela disser algo que o título não disse */
  sub?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const leaving = useLeaving();
  useFocusTrap(ref);
  useBack(!leaving, onClose);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (leaving) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [leaving]);

  // Foco no primeiro campo só ao abrir — e só se nenhum campo com autoFocus
  // já pegou o foco antes.
  // Sem campo de texto, o foco vai para o próprio diálogo (Tab segue dali) —
  // focar um botão sozinho acenderia o anel de foco e a dica dele à toa.
  useEffect(() => {
    const el = ref.current;
    if (!el || el.contains(document.activeElement)) return;
    // com dedo não: o teclado subiria por cima da janela antes de dar para ler
    const field = isTouch() ? null : el.querySelector<HTMLElement>('input:not([type=hidden]), textarea, select');
    (field ?? el).focus({ preventScroll: true });
  }, []);

  return (
    <div
      className={`modal-backdrop${leaving ? ' is-leaving' : ''}`}
      onMouseDown={(e) => !leaving && e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        className={`modal ${className}`}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-sheet
        style={{ width }}
      >
        <header className="modal-head" data-grip>
          <div>
            <h2 id={titleId} className="modal-title">
              {title}
            </h2>
            {sub && <p className="modal-sub">{sub}</p>}
          </div>
          <button className="modal-close" onClick={onClose} aria-label="Fechar">
            <X size={18} weight="bold" />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

// ------------------------------------------------- VU meter (LEDs) --------
/**
 * Medidor de segmentos, tipo mesa de som. Lê o nível por assinatura e
 * acende os LEDs direto no DOM — sem re-render do React.
 */
export function VuMeter({
  levelKey,
  segments = 14,
  threshold,
  className = '',
}: {
  levelKey: string;
  segments?: number;
  threshold?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const leds = [...el.children] as HTMLElement[];
    return subscribeLevel(levelKey, (level) => {
      const lit = Math.round(level * segments);
      for (let i = 0; i < leds.length; i++) leds[i].classList.toggle('on', i < lit);
    });
  }, [levelKey, segments]);
  return (
    <div className={`vu ${className}`} ref={ref} aria-hidden="true">
      {Array.from({ length: segments }, (_, i) => {
        const pos = i / segments;
        const zone = pos > 0.84 ? 'hot' : pos > 0.64 ? 'warm' : 'ok';
        return <i key={i} className={`vu-${zone}`} />;
      })}
      {threshold !== undefined && <b className="vu-threshold" style={{ left: `${threshold * 100}%` }} />}
    </div>
  );
}

/** Fecha um popover ao clicar fora, apertar Esc ou a janela perder o foco. */
export function useDismiss(ref: React.RefObject<HTMLElement | null>, open: boolean, onClose: () => void, ignore?: React.RefObject<HTMLElement | null>) {
  const cb = useRef(onClose);
  cb.current = onClose;
  useBack(open, onClose);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || ignore?.current?.contains(t)) return;
      cb.current();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), cb.current());
    const onBlur = () => !isTouch() && cb.current();
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
    layers.open++;
    return () => {
      layers.open--;
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, [open, ref, ignore]);
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function StatusDot({ status }: { status: PresenceStatus }) {
  return <i className={`status-dot status-${status} is-inline`} />;
}
