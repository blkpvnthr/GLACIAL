import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { MailCheck, MailWarning } from 'lucide-react'
import {
  Alert,
  AuthShell,
  AuthSpinnerScreen,
  Field,
  PrimaryButton,
} from '../components/AuthUi'
import { resendVerification, verifyEmailToken } from '@/lib/supabase/auth'
import { exchangeOAuthCode } from '@/lib/supabase/oauth-callback'

type Phase = 'checking' | 'verified' | 'pending' | 'error'

export default function VerifyEmailPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [phase, setPhase] = useState<Phase>('checking')
  const [error, setError] = useState<string | null>(null)
  const [email, setEmail] = useState(params.get('email') ?? '')
  const [resending, setResending] = useState(false)
  const [resent, setResent] = useState(false)
  const ran = useRef(false)

  useEffect(() => {
    if (ran.current) return
    ran.current = true
    void (async () => {
      // PKCE confirmation link.
      if (params.get('code')) {
        const res = await exchangeOAuthCode()
        setPhase(res.ok ? 'verified' : 'error')
        if (!res.ok) setError(res.error?.message ?? 'We could not verify this link.')
        return
      }
      // token_hash confirmation link.
      const tokenHash = params.get('token_hash')
      if (tokenHash) {
        const { error } = await verifyEmailToken(tokenHash, 'signup')
        setPhase(error ? 'error' : 'verified')
        if (error) setError(error.message)
        return
      }
      // Reached without a token — a pending "check your inbox" state.
      setPhase('pending')
    })()
  }, [params])

  const onResend = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setResent(false)
    if (!email.trim()) {
      setError('Enter the email you signed up with.')
      return
    }
    setResending(true)
    const { error } = await resendVerification(email.trim())
    setResending(false)
    if (error) {
      setError(error.message)
      return
    }
    setResent(true)
  }

  if (phase === 'checking') return <AuthSpinnerScreen label="Verifying your email" />

  if (phase === 'verified') {
    return (
      <AuthShell
        eyebrow="Investment Intelligence"
        title="Email verified"
        subtitle="Your account is active. Welcome to GLACIAL."
      >
        <div className="ga-center" style={{ marginTop: 22 }}>
          <MailCheck size={30} color="var(--ga-ok)" aria-hidden />
        </div>
        <div style={{ marginTop: 20 }}>
          <PrimaryButton type="button" onClick={() => navigate('/overview', { replace: true })}>
            Continue to GLACIAL
          </PrimaryButton>
        </div>
      </AuthShell>
    )
  }

  // 'pending' and 'error' both offer a resend path.
  return (
    <AuthShell
      eyebrow="Investment Intelligence"
      title={phase === 'error' ? 'Verification failed' : 'Verify your email'}
      subtitle={
        phase === 'error'
          ? 'That link may have expired or already been used. Request a new one below.'
          : 'Open the link in the email we sent to activate your account. Need another?'
      }
      footer={<Link className="ga-link" to="/login">Return to sign in</Link>}
    >
      {phase === 'error' && error && <div style={{ marginTop: 20 }}><Alert tone="error">{error}</Alert></div>}
      {phase === 'pending' && (
        <div className="ga-center" style={{ marginTop: 20 }}>
          <MailWarning size={28} color="var(--ga-accent-ink)" aria-hidden />
        </div>
      )}

      {resent && <div style={{ marginTop: 16 }}><Alert tone="ok">A new verification email is on its way.</Alert></div>}
      {phase === 'pending' && error && <div style={{ marginTop: 16 }}><Alert tone="error">{error}</Alert></div>}

      <form className="ga-form" onSubmit={onResend} noValidate>
        <Field
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@firm.com"
          value={email}
          onChange={setEmail}
          disabled={resending}
          required
        />
        <PrimaryButton loading={resending} disabled={resending || email.trim().length === 0}>
          Resend verification email
        </PrimaryButton>
      </form>
    </AuthShell>
  )
}
