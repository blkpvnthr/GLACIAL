import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Ban,
  KeyRound,
  Link2,
  LogOut,
  Monitor,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Unlink2,
  Zap,
} from 'lucide-react'
import type { Factor, UserIdentity } from '@supabase/supabase-js'
import { Card, Pill } from '@/features/trading/components/ui'
import { useAuth } from '@/app/auth/AuthProvider'
import {
  linkIdentity,
  listIdentities,
  mfaListFactors,
  mfaUnenroll,
  unlinkIdentity,
  type OAuthProvider,
} from '@/lib/supabase/auth'
import { fetchMe, type Me } from '../me'

const OAUTH_PROVIDERS: { key: OAuthProvider; label: string }[] = [
  { key: 'google', label: 'Google' },
  { key: 'github', label: 'GitHub' },
]

function row(key: string, label: React.ReactNode, value: React.ReactNode) {
  return (
    <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, padding: '9px 0', borderBottom: '1px solid var(--divider)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: '0 0 auto' }}>{value}</div>
    </div>
  )
}

export default function AccountSecurityPage() {
  const navigate = useNavigate()
  const { user, session, aal, signOut } = useAuth()

  const [identities, setIdentities] = useState<UserIdentity[] | null>(null)
  const [factors, setFactors] = useState<Factor[] | null>(null)
  const [me, setMe] = useState<Me | null>(null)
  const [meError, setMeError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [idRes, fRes] = await Promise.all([listIdentities(), mfaListFactors()])
    setIdentities(idRes.data?.identities ?? [])
    setFactors(fRes.data?.totp ?? [])
    try {
      setMe(await fetchMe())
      setMeError(null)
    } catch (err) {
      setMe(null)
      setMeError(err instanceof Error ? err.message : 'Live-trading status is unavailable.')
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const verifiedFactors = (factors ?? []).filter((f) => f.status === 'verified')
  const mfaEnabled = verifiedFactors.length > 0
  const onlyOneIdentity = (identities?.length ?? 0) <= 1

  const onLink = async (provider: OAuthProvider) => {
    setActionError(null)
    setBusy(`link:${provider}`)
    const { error } = await linkIdentity(provider) // redirects on success
    if (error) {
      setActionError(error.message)
      setBusy(null)
    }
  }

  const onUnlink = async (identity: UserIdentity) => {
    setActionError(null)
    setBusy(`unlink:${identity.identity_id}`)
    const { error } = await unlinkIdentity(identity)
    setBusy(null)
    if (error) { setActionError(error.message); return }
    await load()
  }

  const onRemoveFactor = async (factorId: string) => {
    setActionError(null)
    setBusy(`factor:${factorId}`)
    const { error } = await mfaUnenroll(factorId)
    setBusy(null)
    if (error) { setActionError(error.message); return }
    await load()
  }

  const doSignOut = async (scope: 'local' | 'global') => {
    setBusy(`signout:${scope}`)
    await signOut(scope)
    navigate('/login', { replace: true })
  }

  const expiresAt = session?.expires_at ? new Date(session.expires_at * 1000) : null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--sp-lg)', maxWidth: 820 }}>
      {actionError && (
        <div className="cengine-pill cengine-pill--down" style={{ alignSelf: 'flex-start' }}>{actionError}</div>
      )}

      {/* ---- Connected identities ---- */}
      <Card title="Connected sign-in methods">
        <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '0 0 8px', lineHeight: 1.6 }}>
          How you sign in to GLACIAL. You must always keep at least one method.
        </p>
        {row(
          'email',
          <>
            <KeyRound size={16} color="var(--text-secondary)" />
            <span style={{ fontSize: 12.5 }}>Email &amp; password</span>
          </>,
          identities?.some((i) => i.provider === 'email')
            ? <Pill tone="ok">ENABLED</Pill>
            : <Pill>NOT SET</Pill>,
        )}
        {OAUTH_PROVIDERS.map(({ key, label }) => {
          const identity = identities?.find((i) => i.provider === key)
          const linked = Boolean(identity)
          const idEmail = identity?.identity_data?.email as string | undefined
          return row(
            key,
            <>
              <Link2 size={16} color="var(--text-secondary)" />
              <span style={{ fontSize: 12.5 }}>{label}</span>
              {linked && idEmail && (
                <span className="muted" style={{ fontSize: 11 }}>{idEmail}</span>
              )}
            </>,
            linked ? (
              <>
                <Pill tone="ok">CONNECTED</Pill>
                <button
                  className="cengine-btn"
                  onClick={() => identity && onUnlink(identity)}
                  disabled={onlyOneIdentity || busy === `unlink:${identity?.identity_id}`}
                  title={onlyOneIdentity ? 'You can’t remove your only sign-in method' : `Disconnect ${label}`}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <Unlink2 size={14} /> Disconnect
                </button>
              </>
            ) : (
              <button
                className="cengine-btn"
                onClick={() => onLink(key)}
                disabled={busy === `link:${key}`}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <Link2 size={14} /> Connect
              </button>
            ),
          )
        })}
        {identities === null && <p className="muted" style={{ fontSize: 11.5, margin: '10px 0 0' }}>Loading…</p>}
      </Card>

      {/* ---- MFA ---- */}
      <Card title="Multi-factor authentication">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          {mfaEnabled
            ? <Pill tone="ok"><ShieldCheck size={12} /> AUTHENTICATOR ENABLED</Pill>
            : <Pill tone="stale"><ShieldAlert size={12} /> NOT ENABLED</Pill>}
          <span className="muted" style={{ fontSize: 11 }}>
            Assurance level: <span className="accent">{(aal.currentLevel ?? 'aal1').toUpperCase()}</span>
            {aal.nextLevel && aal.nextLevel !== aal.currentLevel && <> → required {aal.nextLevel.toUpperCase()}</>}
          </span>
        </div>
        <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '0 0 12px', lineHeight: 1.6 }}>
          An authenticator app protects your account with a time-based 6-digit code.
          <strong> Live trading requires MFA</strong> — enabling it now unlocks a smoother path to live authorization.
        </p>

        {verifiedFactors.map((f) => row(
          f.id,
          <>
            <Smartphone size={16} color="var(--text-secondary)" />
            <span style={{ fontSize: 12.5 }}>{f.friendly_name || 'Authenticator app'}</span>
          </>,
          <button
            className="cengine-btn"
            onClick={() => onRemoveFactor(f.id)}
            disabled={busy === `factor:${f.id}`}
          >
            Remove
          </button>,
        ))}

        <div style={{ marginTop: 12 }}>
          <button className="cengine-btn cengine-btn--accent" onClick={() => navigate('/mfa-enroll')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Smartphone size={14} /> {mfaEnabled ? 'Add another authenticator' : 'Enroll authenticator app'}
          </button>
        </div>
      </Card>

      {/* ---- Sessions ---- */}
      <Card title="Sessions">
        {row('signed-in', <span style={{ fontSize: 12.5 }}>Signed in as</span>, <span style={{ fontSize: 12 }}>{user?.email ?? '—'}</span>)}
        {row('expires', <span style={{ fontSize: 12.5 }}>This session expires</span>, <span className="muted" style={{ fontSize: 12 }}>{expiresAt ? expiresAt.toLocaleString() : '—'}</span>)}
        <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
          <button className="cengine-btn" onClick={() => doSignOut('local')} disabled={busy === 'signout:local'} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <LogOut size={14} /> Sign out
          </button>
          <button className="cengine-btn" onClick={() => doSignOut('global')} disabled={busy === 'signout:global'} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Monitor size={14} /> Sign out of all sessions
          </button>
        </div>
      </Card>

      {/* ---- Live trading security ---- */}
      <Card title="Live trading security">
        {meError ? (
          <div className="cengine-pill cengine-pill--stale" style={{ alignSelf: 'flex-start' }}>
            STATUS UNAVAILABLE — {meError}
          </div>
        ) : me === null ? (
          <p className="muted" style={{ fontSize: 11.5, margin: 0 }}>Loading…</p>
        ) : (
          <>
            {row(
              'mfa-req',
              <span style={{ fontSize: 12.5 }}>MFA requirement</span>,
              me.assurance.mfa_required
                ? (me.assurance.mfa_satisfied ? <Pill tone="ok">SATISFIED</Pill> : <Pill tone="stale">REQUIRED</Pill>)
                : <Pill>NOT REQUIRED</Pill>,
            )}
            {me.tenants.length === 0 && <p className="muted" style={{ fontSize: 11.5, margin: '10px 0 0' }}>No workspace entitlements.</p>}
            {me.tenants.map((t) => row(
              t.tenant_id,
              <>
                <Zap size={15} color="var(--text-secondary)" />
                <span style={{ fontSize: 12.5 }}>{t.tenant_id}</span>
                <span className="muted" style={{ fontSize: 11 }}>{t.entitlement.plan} · {t.entitlement.status}</span>
              </>,
              t.entitlement.live_trading_capable
                ? <Pill tone="ok">LIVE-CAPABLE</Pill>
                : <Pill tone="stale">NOT AUTHORIZED</Pill>,
            ))}
          </>
        )}

        <div style={{ borderTop: '1px solid var(--divider)', marginTop: 14, paddingTop: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button
              className="cengine-btn"
              disabled
              title="Emergency revoke activates with live trading in a later milestone — it is intentionally inactive in M0."
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Ban size={14} /> Emergency revoke
            </button>
            <span className="muted" style={{ fontSize: 10.5 }}>
              Inactive in M0 — live trading is not yet enabled. The backend remains the authority on every live action.
            </span>
          </div>
        </div>
      </Card>
    </div>
  )
}
