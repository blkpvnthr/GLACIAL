/**
 * PKCE callback exchange for the `/auth/callback` route.
 *
 * The Supabase client is deliberately configured with `detectSessionInUrl: false`
 * (see `client.ts`), so THIS module owns the one-time code→session exchange. It
 * surfaces every failure explicitly — there is NO silent guest fallback: a failed
 * OAuth sign-in must become a visible error, never a quiet downgrade to guest.
 */
import { supabase } from './client'
import type { AuthFailure } from './auth'

export interface CallbackResult {
  ok: boolean
  error: AuthFailure | null
}

/**
 * Exchange the authorization `code` in the current URL for a session.
 *
 * NOTE: `supabase.auth.exchangeCodeForSession` expects the BARE auth code (it POSTs
 * it to `/token?grant_type=pkce`), not the full href — so we read `?code=` from the
 * URL and pass that. The URL may instead carry a provider `?error=` / `?error_description=`
 * (e.g. the user cancelled consent); those are surfaced verbatim.
 */
export async function exchangeOAuthCode(): Promise<CallbackResult> {
  if (!supabase) {
    return {
      ok: false,
      error: {
        message: 'Authentication is not configured in this environment (guest mode).',
        code: 'auth_unavailable',
      },
    }
  }

  const params = new URLSearchParams(window.location.search)

  // Provider-side failure (consent denied, misconfiguration, …) comes back as a query error.
  const providerError = params.get('error_description') ?? params.get('error')
  if (providerError) {
    return {
      ok: false,
      error: { message: providerError, code: params.get('error') ?? 'oauth_error' },
    }
  }

  const code = params.get('code')
  if (!code) {
    return {
      ok: false,
      error: {
        message: 'No authorization code was present in the callback URL.',
        code: 'missing_code',
      },
    }
  }

  const { error } = await supabase.auth.exchangeCodeForSession(code)
  if (error) {
    return {
      ok: false,
      error: { message: error.message, code: error.code, status: error.status },
    }
  }

  // Clear the one-time code from the address bar so a reload can't replay it.
  const clean = new URL(window.location.href)
  clean.searchParams.delete('code')
  clean.searchParams.delete('state')
  window.history.replaceState(window.history.state, '', clean.toString())

  return { ok: true, error: null }
}
