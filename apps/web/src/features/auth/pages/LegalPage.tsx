import { Link } from 'react-router-dom'
import { Scale } from 'lucide-react'
import { Alert, AuthShell } from '../components/AuthUi'

/**
 * Placeholder for the public legal documents referenced from the auth footer.
 * The authoritative Terms / Privacy copy is drafted outside the M0 frontend scope;
 * this surface never fabricates legal text.
 */
export default function LegalPage({ kind }: { kind: 'terms' | 'privacy' }) {
  const title = kind === 'terms' ? 'Terms of Service' : 'Privacy Policy'
  return (
    <AuthShell
      eyebrow="Legal"
      title={title}
      subtitle="GLACIAL Investment Intelligence"
      footer={<Link className="ga-link" to="/login">Back to sign in</Link>}
    >
      <div className="ga-center" style={{ marginTop: 20 }}>
        <Scale size={28} color="var(--ga-accent-ink)" aria-hidden />
      </div>
      <div style={{ marginTop: 16 }}>
        <Alert tone="info">
          The full {title.toLowerCase()} is being finalized and will be published here before launch.
        </Alert>
      </div>
    </AuthShell>
  )
}
