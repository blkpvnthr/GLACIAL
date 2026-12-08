import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Alert, AuthShell, AuthSpinnerScreen } from '../components/AuthUi'
import { exchangeOAuthCode } from '@/lib/supabase/oauth-callback'
import { getAssuranceLevel, provisionMe } from '@/lib/supabase/auth'

/**
 * `/auth/callback` — completes an OAuth (or identity-link) sign-in by exchanging the
 * PKCE code for a session, then routes the user on. Failures are SURFACED, never
 * downgraded to a silent guest session.
 */
export default function AuthCallbackPage() {
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const ran = useRef(false)

  useEffect(() => {
    if (ran.current) return
    ran.current = true
    void (async () => {
      const result = await exchangeOAuthCode()
      if (!result.ok) {
        setError(result.error?.message ?? 'Sign-in could not be completed.')
        return
      }
      // Ensure the workspace exists for a first-time OAuth user (idempotent).
      await provisionMe()
      // Honor MFA step-up for OAuth users with a verified factor.
      const aal = await getAssuranceLevel()
      if (aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
        navigate('/mfa-challenge', { replace: true })
        return
      }
      navigate('/overview', { replace: true })
    })()
  }, [navigate])

  if (!error) return <AuthSpinnerScreen label="Completing sign-in" />

  return (
    <AuthShell
      eyebrow="Sign-in"
      title="Sign-in failed"
      subtitle="We couldn't complete your sign-in."
      footer={<Link className="ga-link" to="/login">Back to sign in</Link>}
    >
      <div style={{ marginTop: 22 }}>
        <Alert tone="error">{error}</Alert>
      </div>
    </AuthShell>
  )
}
