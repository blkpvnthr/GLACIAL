import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  Alert,
  AuthShell,
  Field,
  GithubMark,
  GoogleMark,
  OrDivider,
  PasswordField,
  PrimaryButton,
} from '../components/AuthUi'
import type { FromLocationState } from '@/app/auth/RequireAuth'
import {
  getAssuranceLevel,
  signInEmail,
  signInWithOAuth,
  type OAuthProvider,
} from '@/lib/supabase/auth'

export default function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as FromLocationState | null)?.from?.pathname ?? '/overview'

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [oauthBusy, setOauthBusy] = useState<OAuthProvider | null>(null)

  const onOAuth = async (provider: OAuthProvider) => {
    setError(null)
    setOauthBusy(provider)
    const { error } = await signInWithOAuth(provider)
    if (error) {
      // On success the browser has already navigated to the provider.
      setError(error.message)
      setOauthBusy(null)
    }
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    const { error } = await signInEmail(email.trim(), password)
    if (error) {
      setError(error.message)
      setSubmitting(false)
      return
    }
    // MFA step-up: if a verified factor raises the required level to aal2 and we're
    // not there yet, send the user through the challenge, preserving their destination.
    const aal = await getAssuranceLevel()
    if (aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
      navigate('/mfa-challenge', { replace: true, state: { next: from } })
      return
    }
    navigate(from, { replace: true })
  }

  const busy = submitting || oauthBusy !== null

  return (
    <AuthShell
      eyebrow="Investment Intelligence"
      title="Sign in to GLACIAL"
      subtitle="Describe, verify, optimize, and deploy algorithmic trading strategies."
      footer={
        <>New to GLACIAL? <Link className="ga-link" to="/register">Create an account</Link></>
      }
    >
      {error && <div style={{ marginTop: 20 }}><Alert tone="error">{error}</Alert></div>}

      <div className="ga-oauth" style={{ marginTop: 22 }}>
        <button type="button" className="ga-btn ga-btn--oauth" onClick={() => onOAuth('google')} disabled={busy}>
          <GoogleMark /> Continue with Google
        </button>
        <button type="button" className="ga-btn ga-btn--oauth" onClick={() => onOAuth('github')} disabled={busy}>
          <GithubMark /> Continue with GitHub
        </button>
      </div>

      <OrDivider label="or continue with email" />

      <form className="ga-form" onSubmit={onSubmit} noValidate style={{ marginTop: 0 }}>
        <Field
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@firm.com"
          value={email}
          onChange={setEmail}
          disabled={busy}
          required
        />
        <PasswordField
          label="Password"
          autoComplete="current-password"
          placeholder="••••••••"
          value={password}
          onChange={setPassword}
          disabled={busy}
        />
        <div className="ga-row">
          <span />
          <Link className="ga-link" to="/forgot-password">Forgot password?</Link>
        </div>
        <PrimaryButton loading={submitting} disabled={busy}>Sign in</PrimaryButton>
      </form>

      <p className="ga-fine">
        By continuing you agree to GLACIAL&apos;s{' '}
        <Link to="/legal/terms">Terms of Service</Link> and{' '}
        <Link to="/legal/privacy">Privacy Policy</Link>.
      </p>
    </AuthShell>
  )
}
