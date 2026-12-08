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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [aal, setAal] = useState<AssuranceLevel>(EMPTY_AAL)
  const [loading, setLoading] = useState(true)
  // Persists across auth-state callbacks within a single mount; ref ⇒ not a dep.
  const provisioned = useRef(false)

  useEffect(() => {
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
