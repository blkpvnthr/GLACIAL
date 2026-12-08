/**
 * Typed client for `GET /api/me` — the backend's authoritative view of the signed-in
 * user: assurance level, per-tenant role, entitlement, and onboarding. The browser
 * attaches the user's short-lived Supabase access token; the backend verifies it and
 * resolves everything server-side (the frontend never decides eligibility itself).
 */
import { isSupabaseConfigured, supabase } from '@/lib/supabase/client'

export interface MeEntitlement {
  plan: string
  status: string
  live_trading_capable: boolean
}

export interface MeOnboarding {
  status: string
  current_step: string | null
  last_completed_step: string | null
}

export interface MeTenant {
  tenant_id: string
  role: string
  entitlement: MeEntitlement
  onboarding: MeOnboarding
}

export interface MeAssurance {
  aal: string
  mfa_required: boolean
  mfa_satisfied: boolean
}

export interface Me {
  user_id: string
  email: string
  assurance: MeAssurance
  tenants: MeTenant[]
}

const BASE = (import.meta.env.VITE_GLACIAL_API_BASE ?? '/api') as string
const API = BASE.replace(/\/$/, '')

export class MeError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'MeError'
    this.status = status
    this.code = code
  }
}

async function authHeader(): Promise<Record<string, string>> {
  if (!isSupabaseConfigured || !supabase) return {}
  try {
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    return token ? { Authorization: `Bearer ${token}` } : {}
  } catch {
    return {}
  }
}

export async function fetchMe(signal?: AbortSignal): Promise<Me> {
  const auth = await authHeader()
  let response: Response
  try {
    response = await fetch(`${API}/me`, {
      signal,
      headers: { 'Content-Type': 'application/json', ...auth },
    })
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err
    throw new MeError(0, 'no_service', 'The GLACIAL backend is unreachable.')
  }
  if (!response.ok) {
    let body: { detail?: string; code?: string } = {}
    try {
      body = await response.json()
    } catch {
      /* non-JSON error body */
    }
    throw new MeError(
      response.status,
      body.code ?? (response.status === 401 ? 'unauthenticated' : 'error'),
      body.detail ?? `Request failed (${response.status})`,
    )
  }
  return (await response.json()) as Me
}
