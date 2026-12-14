import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MailCheck } from 'lucide-react'
import {
  Alert,
  AuthShell,
  Field,
  PasswordField,
  PrimaryButton,
} from '../components/AuthUi'
import { isPasswordValid, passwordRules } from '../password'
import { signUpEmail } from '@/lib/supabase/auth'

export default function RegisterPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [sent, setSent] = useState(false)

  const rules = passwordRules(password)
  const mismatch = confirm.length > 0 && confirm !== password
  const canSubmit = email.trim().length > 0 && isPasswordValid(password) && !mismatch

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!canSubmit) {
      setError('Please enter a valid email and a password that meets every requirement.')
      return
    }
    setSubmitting(true)
    const { data, error } = await signUpEmail(email.trim(), password)
    setSubmitting(false)
    if (error) {
      setError(error.message)
      return
    }
    // Email confirmation is ON — a session is not issued until the user verifies.
    if (data?.needsConfirmation === false) {
      // Rare (confirmation disabled server-side): still land them on verify for continuity.
      setSent(true)
      return
    }
    setSent(true)
  }

  if (sent) {
    return (
      <AuthShell
        eyebrow="Investment Intelligence"
        title="Check your email"
        subtitle={<>We sent a verification link to <strong>{email.trim()}</strong>. Open it to activate your account.</>}
        footer={<><Link className="ga-link" to="/login">Return to sign in</Link></>}
      >
        <div style={{ marginTop: 22 }}>
          <Alert tone="ok">
            Didn&apos;t get it? Check spam, or resend from the{' '}
            <Link className="ga-link" to={`/verify-email?email=${encodeURIComponent(email.trim())}`}>verification page</Link>.
          </Alert>
        </div>
        <div className="ga-center" style={{ marginTop: 18 }}>
          <MailCheck size={30} color="var(--ga-accent-ink)" aria-hidden />
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      eyebrow="Investment Intelligence"
      title="Create your account"
      subtitle="One account for strategy research, verification, and deployment."
      footer={<>Already have an account? <Link className="ga-link" to="/login">Sign in</Link></>}
    >
      {error && <div style={{ marginTop: 20 }}><Alert tone="error">{error}</Alert></div>}

      <form className="ga-form" onSubmit={onSubmit} noValidate>
        <Field
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@firm.com"
          value={email}
          onChange={setEmail}
          disabled={submitting}
          required
        />
        <PasswordField
          label="Password"
          autoComplete="new-password"
          placeholder="Create a password"
          value={password}
          onChange={setPassword}
          disabled={submitting}
          invalid={password.length > 0 && !isPasswordValid(password)}
        >
          <div className="ga-hints" aria-live="polite">
            {rules.map((r) => (
              <span key={r.label} className={`ga-hint${r.ok ? ' ga-hint--ok' : ''}`}>
                <span className="ga-hint__dot" aria-hidden />
                {r.label}
              </span>
            ))}
          </div>
        </PasswordField>
        <PasswordField
          label="Confirm password"
          autoComplete="new-password"
          placeholder="Re-enter your password"
          value={confirm}
          onChange={setConfirm}
          disabled={submitting}
          invalid={mismatch}
        >
          {mismatch && (
            <span className="ga-hint" style={{ color: 'var(--ga-danger)' }}>
              <span className="ga-hint__dot" aria-hidden />
              Passwords don&apos;t match
            </span>
          )}
        </PasswordField>
        <PrimaryButton loading={submitting} disabled={submitting || !canSubmit}>Create account</PrimaryButton>
      </form>

      <p className="ga-fine">
        By creating an account you agree to GLACIAL&apos;s{' '}
        <Link to="/legal/terms">Terms of Service</Link> and{' '}
        <Link to="/legal/privacy">Privacy Policy</Link>.
      </p>
    </AuthShell>
  )
}
