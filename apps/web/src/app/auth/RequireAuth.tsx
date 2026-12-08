/**
 * Client-side route guard: requires a Supabase session to render its subtree.
 *
 * SUPPLEMENTARY CONTROL ONLY. This improves the user experience (redirect to login,
 * preserve the intended destination) but is NOT a security boundary. The backend —
 * Supabase RLS and the GLACIAL API's JWT verification on every protected call — is
 * the authoritative control; bypassing this guard grants access to nothing.
 */
import { Navigate, useLocation, type Location } from 'react-router-dom'
import type { ReactNode } from 'react'
import { useAuth } from './AuthProvider'
import { AuthSpinnerScreen } from '@/features/auth/components/AuthUi'

export interface FromLocationState {
  from?: Location
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth()
  const location = useLocation()

  if (loading) return <AuthSpinnerScreen label="Securing your session" />

  if (!session) {
    // Preserve the intended path so login can return the user here.
    return <Navigate to="/login" replace state={{ from: location } satisfies FromLocationState} />
  }

  return <>{children}</>
}
