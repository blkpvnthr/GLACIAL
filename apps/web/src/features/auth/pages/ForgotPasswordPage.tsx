import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MailCheck } from 'lucide-react'
import { Alert, AuthShell, Field, PrimaryButton } from '../components/AuthUi'
import { resetPasswordForEmail } from '@/lib/supabase/auth'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [sent, setSent] = useState(false)

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    const { error } = await resetPasswordForEmail(email.trim())
    setSubmitting(false)
    if (error) {
      setError(error.message)
      return
    }
    setSent(true)
  }

  if (sent) {
    return (
      <AuthShell
        eyebrow="Account recovery"
        title="Reset link sent"
        subtitle={<>If an account exists for <strong>{email.trim()}</strong>, a password-reset link is on its way.</>}
        footer={<Link className="ga-link" to="/login">Return to sign in</Link>}
      >
        <div className="ga-center" style={{ marginTop: 24 }}>
          <MailCheck size={30} color="var(--ga-accent-ink)" aria-hidden />
          <p>Open the link to choose a new password. It expires shortly for your security.</p>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      eyebrow="Account recovery"
      title="Forgot your password?"
      subtitle="Enter your email and we'll send a link to reset it."
      footer={<>Remembered it? <Link className="ga-link" to="/login">Sign in</Link></>}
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
        <PrimaryButton loading={submitting} disabled={submitting || email.trim().length === 0}>
          Send reset link
        </PrimaryButton>
      </form>
    </AuthShell>
  )
}
