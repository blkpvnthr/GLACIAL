import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import type { Factor } from '@supabase/supabase-js'
import {
  Alert,
  AuthShell,
  AuthSpinnerScreen,
  PrimaryButton,
} from '../components/AuthUi'
import { getAssuranceLevel, mfaChallengeAndVerify, mfaListFactors } from '@/lib/supabase/auth'
import { useAuth } from '@/app/auth/AuthProvider'

interface ChallengeState {
  next?: string
}

export default function MfaChallengePage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { refresh } = useAuth()
  const next = (location.state as ChallengeState | null)?.next ?? '/overview'

  const [phase, setPhase] = useState<'loading' | 'ready'>('loading')
  const [factors, setFactors] = useState<Factor[]>([])
  const [factorId, setFactorId] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [verifying, setVerifying] = useState(false)
  const ran = useRef(false)

  useEffect(() => {
    if (ran.current) return
    ran.current = true
    void (async () => {
      // Already elevated, or no step-up configured → nothing to challenge.
      const aal = await getAssuranceLevel()
      if (aal.currentLevel === 'aal2') {
        navigate(next, { replace: true })
        return
      }
      const { data } = await mfaListFactors()
      const verified = (data?.totp ?? []).filter((f) => f.status === 'verified')
      if (verified.length === 0) {
        navigate(next, { replace: true })
        return
      }
      setFactors(verified)
      setFactorId(verified[0].id)
      setPhase('ready')
    })()
  }, [navigate, next])

  const onVerify = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!factorId) return
    setError(null)
    setVerifying(true)
    const { error } = await mfaChallengeAndVerify(factorId, code)
    if (error) {
      setVerifying(false)
      setError(error.message)
      return
    }
    await refresh() // propagate the new AAL2 session into the app
    navigate(next, { replace: true })
  }

  if (phase === 'loading') return <AuthSpinnerScreen label="Checking security requirements" />

  return (
    <AuthShell
      eyebrow="Two-factor authentication"
      title="Confirm it's you"
      subtitle="Enter the 6-digit code from your authenticator app to continue."
    >
      <div className="ga-center" style={{ marginTop: 18 }}>
        <ShieldCheck size={28} color="var(--ga-accent-ink)" aria-hidden />
      </div>

      {error && <div style={{ marginTop: 16 }}><Alert tone="error">{error}</Alert></div>}

      <form className="ga-form" onSubmit={onVerify} noValidate>
        {factors.length > 1 && (
          <div className="ga-field">
            <label className="ga-label" htmlFor="ga-factor">Authenticator</label>
            <select
              id="ga-factor"
              className="ga-input"
              value={factorId}
              onChange={(e) => setFactorId(e.target.value)}
              disabled={verifying}
            >
              {factors.map((f) => (
                <option key={f.id} value={f.id}>{f.friendly_name || 'Authenticator app'}</option>
              ))}
            </select>
          </div>
        )}
        <input
          className="ga-otp"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={6}
          placeholder="000000"
          aria-label="6-digit verification code"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          disabled={verifying}
          autoFocus
        />
        <PrimaryButton loading={verifying} disabled={verifying || code.length !== 6}>Verify</PrimaryButton>
      </form>
    </AuthShell>
  )
}
