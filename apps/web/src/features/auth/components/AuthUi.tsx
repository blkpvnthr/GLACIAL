/**
 * Shared presentation primitives for the GLACIAL auth "front door". These keep the
 * eight auth pages consistent (one card, one type scale, one error surface) and
 * accessible (labels, aria, visible focus). Styling lives in `../auth.css`.
 */
import { forwardRef, useId, useState, type ReactNode } from 'react'
import { AlertCircle, CheckCircle2, Eye, EyeOff, Info } from 'lucide-react'

import '../auth.css'

/** Full-viewport branded shell: heather field + centered white card + logo. */
export function AuthShell({
  eyebrow,
  title,
  subtitle,
  children,
  footer,
}: {
  eyebrow?: string
  title: string
  subtitle?: ReactNode
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <div className="glacial-auth">
      <main className="ga-card" role="main">
        <div className="ga-card__inner">
          <div className="ga-brand">
            {/* Official GLACIAL lockup reused from the app shell (public/glacial-logo.png). */}
            <img src="/glacial-logo.png" alt="GLACIAL" />
          </div>
          {eyebrow && <div className="ga-eyebrow">{eyebrow}</div>}
          <header className="ga-head">
            <h1 className="ga-title">{title}</h1>
            {subtitle && <p className="ga-sub">{subtitle}</p>}
          </header>
          {children}
          {footer && <div className="ga-foot">{footer}</div>}
        </div>
      </main>
    </div>
  )
}

/** Branded full-screen spinner — used by route guards and interstitial exchanges. */
export function AuthSpinnerScreen({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="glacial-auth">
      <main className="ga-card" role="status" aria-live="polite">
        <div className="ga-card__inner">
          <div className="ga-brand">
            <img src="/glacial-logo.png" alt="GLACIAL" />
          </div>
          <div className="ga-center" style={{ marginTop: 26 }}>
            <span className="ga-spin ga-spin--lg" aria-hidden />
            <p>{label}…</p>
          </div>
        </div>
      </main>
    </div>
  )
}

export function Spinner({ large = false }: { large?: boolean }) {
  return <span className={`ga-spin${large ? ' ga-spin--lg' : ''}`} aria-hidden />
}

export type AlertTone = 'error' | 'ok' | 'info'

export function Alert({ tone, children }: { tone: AlertTone; children: ReactNode }) {
  const Icon = tone === 'error' ? AlertCircle : tone === 'ok' ? CheckCircle2 : Info
  return (
    <div
      className={`ga-alert ga-alert--${tone}`}
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
    >
      <Icon size={16} aria-hidden />
      <span>{children}</span>
    </div>
  )
}

/** Labeled text input. Forwards the id to the label for a11y. */
export const Field = forwardRef<
  HTMLInputElement,
  {
    label: string
    type?: string
    value: string
    onChange: (v: string) => void
    autoComplete?: string
    placeholder?: string
    required?: boolean
    disabled?: boolean
    invalid?: boolean
    inputMode?: 'text' | 'email' | 'numeric'
    name?: string
  }
>(function Field(
  { label, type = 'text', value, onChange, autoComplete, placeholder, required, disabled, invalid, inputMode, name },
  ref,
) {
  const id = useId()
  return (
    <div className="ga-field">
      <label className="ga-label" htmlFor={id}>{label}</label>
      <input
        ref={ref}
        id={id}
        name={name}
        type={type}
        className={`ga-input${invalid ? ' ga-input--invalid' : ''}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        inputMode={inputMode}
        aria-invalid={invalid || undefined}
      />
    </div>
  )
})

/** Password input with a show/hide toggle. */
export function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  placeholder,
  disabled,
  invalid,
  children,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  autoComplete?: string
  placeholder?: string
  disabled?: boolean
  invalid?: boolean
  /** Optional policy hints rendered beneath the field. */
  children?: ReactNode
}) {
  const id = useId()
  const [show, setShow] = useState(false)
  return (
    <div className="ga-field">
      <label className="ga-label" htmlFor={id}>{label}</label>
      <div className="ga-pw">
        <input
          id={id}
          type={show ? 'text' : 'password'}
          className={`ga-input${invalid ? ' ga-input--invalid' : ''}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={invalid || undefined}
        />
        <button
          type="button"
          className="ga-pw__toggle"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? 'Hide password' : 'Show password'}
          aria-pressed={show}
          disabled={disabled}
        >
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
      {children}
    </div>
  )
}

export function PrimaryButton({
  children,
  loading,
  disabled,
  type = 'submit',
  onClick,
}: {
  children: ReactNode
  loading?: boolean
  disabled?: boolean
  type?: 'submit' | 'button'
  onClick?: () => void
}) {
  return (
    <button
      type={type}
      className="ga-btn ga-btn--primary"
      disabled={disabled || loading}
      onClick={onClick}
      aria-busy={loading || undefined}
    >
      {loading && <Spinner />}
      {children}
    </button>
  )
}

/** Divider with a label, e.g. "or". */
export function OrDivider({ label = 'or' }: { label?: string }) {
  return <div className="ga-or" role="separator" aria-label={label}><span>{label}</span></div>
}

/* ---- brand marks (lucide 1.88 dropped brand glyphs, so inline the real marks) ---- */

export function GoogleMark() {
  return (
    <svg width={17} height={17} viewBox="0 0 48 48" aria-hidden focusable="false">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.9 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.5 6.1 29.5 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.3-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.5 6.1 29.5 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.5-5.2l-6.2-5.3C29.2 35 26.7 36 24 36c-5.3 0-9.7-3.1-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.1-4 5.5l6.2 5.3C41.4 35.9 44 30.4 44 24c0-1.3-.1-2.3-.4-3.5z" />
    </svg>
  )
}

export function GithubMark() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" aria-hidden focusable="false" fill="#1b1f24">
      <path d="M12 .5C5.37.5 0 5.87 0 12.5c0 5.3 3.44 9.8 8.21 11.39.6.11.82-.26.82-.58v-2.03c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.09-.75.08-.73.08-.73 1.21.08 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5.99.11-.78.42-1.3.76-1.6-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.13-.3-.54-1.52.12-3.17 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.29-1.55 3.3-1.23 3.3-1.23.66 1.65.25 2.87.12 3.17.77.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.62-5.49 5.92.43.37.82 1.1.82 2.22v3.29c0 .32.21.7.82.58A12 12 0 0 0 24 12.5C24 5.87 18.63.5 12 .5z" />
    </svg>
  )
}
