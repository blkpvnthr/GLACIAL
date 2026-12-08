import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import {
  Alert,
  AuthShell,
  AuthSpinnerScreen,
  PasswordField,
  PrimaryButton,
} from '../components/AuthUi'
import { isPasswordValid, passwordRules } from '../password'
import { getSession, updatePassword, verifyEmailToken } from '@/lib/supabase/auth'
import { exchangeOAuthCode } from '@/lib/supabase/oauth-callback'

type Phase = 'verifying' | 'ready' | 'invalid' | 'done'

export default function ResetPasswordPage() {
  const navigate = useNavigate()
  const [phase, setPhase] = useState<Phase>('verifying')
  const [linkError, setLinkError] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const ran = useRef(false)

  // Establish the recovery session from the link (PKCE code or token_hash) before
  // allowing a password change. detectSessionInUrl is OFF, so we do it explicitly.
  useEffect(() => {
    if (ran.current) return
    ran.current = true
    void (async () => {
      const params = new URLSearchParams(window.location.search)
      if (params.get('code')) {
        const res = await exchangeOAuthCode()
        setPhase(res.ok ? 'ready' : 'invalid')
        if (!res.ok) setLinkError(res.error?.message ?? null)
        return
      }
      const tokenHash = params.get('token_hash')
      if (tokenHash) {
        const { error } = await verifyEmailToken(tokenHash, 'recovery')
        setPhase(error ? 'invalid' : 'ready')
        if (error) setLinkError(error.message)
        return
      }
      // No link params — maybe a recovery session is already active (rare).
      const session = await getSession()
      setPhase(session ? 'ready' : 'invalid')
      if (!session) setLinkError('This reset link is invalid or has expired.')
    })()
  }, [])

  const rules = passwordRules(password)
  const mismatch = confirm.length > 0 && confirm !== password
  const canSubmit = isPasswordValid(password) && !mismatch

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!canSubmit) {
      setError('Choose a password that meets every requirement.')
      return
    }
    setSubmitting(true)
    const { error } = await updatePassword(password)
    setSubmitting(false)
    if (error) {
      setError(error.message)
      return
    }
    setPhase('done')
  }

  if (phase === 'verifying') return <AuthSpinnerScreen label="Verifying your reset link" />

  if (phase === 'invalid') {
    return (
      <AuthShell
        eyebrow="Account recovery"
        title="Link expired"
        subtitle="This password-reset link is no longer valid."
        footer={<Link className="ga-link" to="/forgot-password">Request a new link</Link>}
      >
        <div style={{ marginTop: 22 }}>
          <Alert tone="error">{linkError ?? 'Please request a fresh reset link and try again.'}</Alert>
        </div>
      </AuthShell>
    )
  }

  if (phase === 'done') {
    return (
      <AuthShell
        eyebrow="Account recovery"
        title="Password updated"
        subtitle="Your new password is active and you're signed in."
      >
        <div className="ga-center" style={{ marginTop: 22 }}>
          <ShieldCheck size={30} color="var(--ga-ok)" aria-hidden />
        </div>
        <div style={{ marginTop: 20 }}>
          <PrimaryButton type="button" onClick={() => navigate('/overview', { replace: true })}>
            Continue to GLACIAL
          </PrimaryButton>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      eyebrow="Account recovery"
      title="Set a new password"
      subtitle="Choose a strong password you don't use anywhere else."
      footer={<Link className="ga-link" to="/login">Back to sign in</Link>}
    >
      {error && <div style={{ marginTop: 20 }}><Alert tone="error">{error}</Alert></div>}
      <form className="ga-form" onSubmit={onSubmit} noValidate>
        <PasswordField
          label="New password"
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
          label="Confirm new password"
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
        <PrimaryButton loading={submitting} disabled={submitting || !canSubmit}>Update password</PrimaryButton>
      </form>
    </AuthShell>
  )
}
