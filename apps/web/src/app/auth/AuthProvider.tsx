/**
 * GLACIAL auth context. Owns the single client-side view of the Supabase session,
 * the user's Authenticator Assurance Level (AAL), and one-time workspace provisioning.
 *
 * SECURITY NOTE: this context (and the guards built on it) are SUPPLEMENTARY UX
 * controls. The authoritative boundary is the backend — Supabase RLS plus the
 * GLACIAL API's per-request JWT verification. Nothing here is trusted server-side.
 */
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Session, User } from '@supabase/supabase-js'
import {
  getAssuranceLevel,
  getSession,
  onAuthStateChange,
  provisionMe,
  refreshSession,
  signOut as signOutHelper,
  type AssuranceLevel,
  type SignOutScope,
} from '@/lib/supabase/auth'

interface AuthContextValue {
  session: Session | null
  user: User | null
  loading: boolean
  aal: AssuranceLevel
  refresh: () => Promise<void>
  signOut: (scope?: SignOutScope) => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

const EMPTY_AAL: AssuranceLevel = { currentLevel: null, nextLevel: null }

// DEV-ONLY local-verification bypass. Double-gated: active ONLY in a `vite dev` build
// (`import.meta.env.DEV`) AND when `VITE_DEV_AUTH_BYPASS=1` is explicitly set. A production
// build has `DEV === false`, so this can NEVER be enabled in production. It is a SUPPLEMENTARY
// UX shim only — it grants access to NOTHING server-side (the GLACIAL backend still verifies a
// real Supabase JWT on every call; in local dev the backend runs dev-anon). It exists so the
// Quantum Observatory can be rendered and Playwright-verified without a live Supabase project.
const DEV_AUTH_BYPASS = import.meta.env.DEV && import.meta.env.VITE_DEV_AUTH_BYPASS === '1'
const MOCK_DEV_SESSION = {
  access_token: 'dev-anon', token_type: 'bearer', expires_in: 3600,
  refresh_token: 'dev-anon', user: { id: 'dev-anon', email: 'dev@local' },
} as unknown as Session

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(DEV_AUTH_BYPASS ? MOCK_DEV_SESSION : null)
  const [aal, setAal] = useState<AssuranceLevel>(EMPTY_AAL)
  const [loading, setLoading] = useState(!DEV_AUTH_BYPASS)
  // Persists across auth-state callbacks within a single mount; ref ⇒ not a dep.
  const provisioned = useRef(false)

  useEffect(() => {
    if (DEV_AUTH_BYPASS) return // dev bypass: static mock session, no Supabase calls
    let active = true

    const provision = async (s: Session | null) => {
      if (s && !provisioned.current) {
        provisioned.current = true
        await provisionMe() // idempotent — ensures the user's workspace exists
      }
      if (!s) provisioned.current = false
    }

    // Initial hydrate.
    void (async () => {
      const s = await getSession()
      if (!active) return
      setSession(s)
      setAal(await getAssuranceLevel())
      await provision(s)
      if (active) setLoading(false)
    })()

    // Live updates (sign-in, sign-out, token refresh, MFA elevation).
    const unsubscribe = onAuthStateChange((_event, s) => {
      setSession(s)
      void getAssuranceLevel().then((next) => { if (active) setAal(next) })
      void provision(s)
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const refresh = async () => {
    const s = await refreshSession()
    setSession(s)
    setAal(await getAssuranceLevel())
  }

  const signOut = async (scope: SignOutScope = 'local') => {
    await signOutHelper(scope)
    // onAuthStateChange(SIGNED_OUT) will also clear this; set eagerly for a snappy UI.
    setSession(null)
    setAal(EMPTY_AAL)
    provisioned.current = false
  }

  const value: AuthContextValue = {
    session,
    user: session?.user ?? null,
    loading,
    aal,
    refresh,
    signOut,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within <AuthProvider>.')
  return ctx
}
