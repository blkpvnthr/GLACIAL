import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, Copy } from 'lucide-react'
import {
  Alert,
  AuthShell,
  AuthSpinnerScreen,
  PrimaryButton,
} from '../components/AuthUi'
import {
  mfaChallengeAndVerify,
  mfaEnrollTotp,
  mfaUnenroll,
  type TotpEnrollment,
} from '@/lib/supabase/auth'

type Phase = 'enrolling' | 'ready' | 'error'

export default function MfaEnrollPage() {
  const navigate = useNavigate()
  const [phase, setPhase] = useState<Phase>('enrolling')
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null)
  const [enrollError, setEnrollError] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [verifying, setVerifying] = useState(false)
  const [copied, setCopied] = useState(false)
  const ran = useRef(false)

  useEffect(() => {
    if (ran.current) return
    ran.current = true
    void (async () => {
      const { data, error } = await mfaEnrollTotp('GLACIAL')
      if (error || !data) {
        setEnrollError(error?.message ?? 'Could not start authenticator enrollment.')
        setPhase('error')
        return
      }
      setEnrollment(data)
      setPhase('ready')
    })()
  }, [])

  const onVerify = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!enrollment) return
    setError(null)
    setVerifying(true)
    const { error } = await mfaChallengeAndVerify(enrollment.factorId, code)
    setVerifying(false)
    if (error) {
      setError(error.message)
      return
    }
    navigate('/settings/security', { replace: true })
  }

  const onCancel = async () => {
    // Remove the just-created (still unverified) factor so it doesn't linger.
    if (enrollment) await mfaUnenroll(enrollment.factorId)
    navigate('/settings/security', { replace: true })
  }

  const copySecret = async () => {
    if (!enrollment) return
    try {
      await navigator.clipboard.writeText(enrollment.secret)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard unavailable — the secret is visible to copy manually */
    }
  }

  if (phase === 'enrolling') return <AuthSpinnerScreen label="Preparing authenticator setup" />

  if (phase === 'error') {
    return (
      <AuthShell
        eyebrow="Two-factor authentication"
        title="Couldn't start setup"
        subtitle="Authenticator enrollment is unavailable right now."
        footer={<button type="button" className="ga-link" style={{ background: 'none', border: 'none', cursor: 'pointer' }} onClick={() => navigate('/settings/security')}>Back to security settings</button>}
      >
        <div style={{ marginTop: 22 }}>
          <Alert tone="error">{enrollError}</Alert>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      eyebrow="Two-factor authentication"
      title="Add an authenticator app"
      subtitle="Scan the code with Google Authenticator, 1Password, Authy, or similar, then enter the 6-digit code to confirm."
    >
      <div className="ga-steps">
        <div className="ga-step">
          <span className="ga-step__n">1</span>
          <div className="ga-step__body">
            <span className="ga-step__title">Scan this QR code</span>
            {enrollment?.qrCode && (
              <div className="ga-qr">
                <img src={enrollment.qrCode} alt="Authenticator QR code" />
              </div>
            )}
            <span className="ga-step__hint">Can&apos;t scan? Enter this setup key manually:</span>
            {enrollment?.secret && (
              <div className="ga-secret">
                <span>{enrollment.secret}</span>
                <button type="button" onClick={copySecret} aria-label="Copy setup key">
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="ga-step">
          <span className="ga-step__n">2</span>
          <div className="ga-step__body">
            <span className="ga-step__title">Enter the 6-digit code</span>
            {error && <Alert tone="error">{error}</Alert>}
            <form className="ga-form" onSubmit={onVerify} noValidate style={{ marginTop: 0 }}>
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
              />
              <PrimaryButton loading={verifying} disabled={verifying || code.length !== 6}>
                Verify and enable
              </PrimaryButton>
              <button type="button" className="ga-btn ga-btn--oauth" onClick={onCancel} disabled={verifying}>
                Cancel
              </button>
            </form>
          </div>
        </div>
      </div>
    </AuthShell>
  )
}
