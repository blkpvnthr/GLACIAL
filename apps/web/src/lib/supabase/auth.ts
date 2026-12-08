/**
 * Typed GLACIAL auth helpers wrapping `supabase.auth`.
 *
 * Every helper DELEGATES to `@supabase/supabase-js` — GLACIAL never hand-rolls
 * crypto, PKCE, or token handling. Each helper also no-ops gracefully when the
 * client is null (guest/mock mode, see `client.ts`): it returns a uniform
 * `AuthResult` carrying an `auth_unavailable` failure (for mutating actions) or a
 * safe empty value (for reads), so callers render a clean "not configured" state
 * instead of crashing.
 *
 * Results are normalized to `{ data, error }` with a plain `AuthFailure` error so
 * pages have ONE error surface to render — supabase's `AuthError`/`PostgrestError`
 * shapes never leak into the UI layer.
 */
import { supabase } from './client'
import type {
  AuthChangeEvent,
  Factor,
  Session,
  User,
  UserIdentity,
} from '@supabase/supabase-js'

export type OAuthProvider = 'google' | 'github'
export type SignOutScope = 'global' | 'local' | 'others'
// Mirror supabase's loose AAL union (`'aal1' | 'aal2' | (string & {})`) so future
// levels don't break assignment, while keeping literal autocomplete for comparisons.
export type Aal = 'aal1' | 'aal2' | (string & {}) | null

export interface AssuranceLevel {
  currentLevel: Aal
  nextLevel: Aal
}

export interface AuthFailure {
  message: string
  code?: string
  status?: number
}

export interface AuthResult<T = null> {
  data: T | null
  error: AuthFailure | null
}

export interface TotpEnrollment {
  factorId: string
  /** `data:image/svg+xml;...` QR code — render directly in an <img>. */
  qrCode: string
  /** Base32 secret for manual authenticator-app entry. */
  secret: string
  /** otpauth:// provisioning URI. */
  uri: string
}

const GUEST_FAILURE: AuthFailure = {
  message: 'Authentication is not configured in this environment (guest mode).',
  code: 'auth_unavailable',
}

function guest<T = null>(): AuthResult<T> {
  return { data: null, error: GUEST_FAILURE }
}

/** Normalize a supabase AuthError / PostgrestError into a plain AuthFailure. */
function toFailure(
  error: { message: string; code?: string; status?: number } | null,
): AuthFailure | null {
  if (!error) return null
  return { message: error.message, code: error.code, status: error.status }
}

const CALLBACK_PATH = '/auth/callback'
const RESET_PATH = '/reset-password'
const VERIFY_PATH = '/verify-email'

function origin(): string {
  return typeof window !== 'undefined' ? window.location.origin : ''
}

/* ------------------------------------------------------------------ */
/* Email / password                                                   */
/* ------------------------------------------------------------------ */

/** Email confirmation is ON — on success the user must verify before a session exists. */
export async function signUpEmail(
  email: string,
  password: string,
): Promise<AuthResult<{ needsConfirmation: boolean }>> {
  if (!supabase) return guest()
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${origin()}${VERIFY_PATH}` },
  })
  if (error) return { data: null, error: toFailure(error) }
  return { data: { needsConfirmation: !data.session }, error: null }
}

export async function signInEmail(
  email: string,
  password: string,
): Promise<AuthResult<{ session: Session | null }>> {
  if (!supabase) return guest()
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) return { data: null, error: toFailure(error) }
  return { data: { session: data.session }, error: null }
}

/**
 * Starts an OAuth sign-in. On success supabase-js redirects the browser to the
 * provider; control returns here only if the authorize URL could not be built.
 */
export async function signInWithOAuth(provider: OAuthProvider): Promise<AuthResult> {
  if (!supabase) return guest()
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: `${origin()}${CALLBACK_PATH}` },
  })
  return { data: null, error: toFailure(error) }
}

export async function signOut(scope: SignOutScope = 'local'): Promise<AuthResult> {
  if (!supabase) return { data: null, error: null }
  const { error } = await supabase.auth.signOut({ scope })
  return { data: null, error: toFailure(error) }
}

export async function resetPasswordForEmail(
  email: string,
  redirectTo: string = `${origin()}${RESET_PATH}`,
): Promise<AuthResult> {
  if (!supabase) return guest()
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo })
  return { data: null, error: toFailure(error) }
}

/** Set a new password for the signed-in (or recovery-session) user. */
export async function updatePassword(password: string): Promise<AuthResult<{ user: User | null }>> {
  if (!supabase) return guest()
  const { data, error } = await supabase.auth.updateUser({ password })
  if (error) return { data: null, error: toFailure(error) }
  return { data: { user: data.user }, error: null }
}

/** Re-send the email-confirmation message for a pending sign-up. */
export async function resendVerification(email: string): Promise<AuthResult> {
  if (!supabase) return guest()
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo: `${origin()}${VERIFY_PATH}` },
  })
  return { data: null, error: toFailure(error) }
}

/** Verify an email-confirmation / recovery token hash (non-PKCE link variant). */
export async function verifyEmailToken(
  tokenHash: string,
  type: 'signup' | 'email' | 'recovery' | 'email_change' = 'signup',
): Promise<AuthResult<{ session: Session | null }>> {
  if (!supabase) return guest()
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
  if (error) return { data: null, error: toFailure(error) }
  return { data: { session: data.session }, error: null }
}

/* ------------------------------------------------------------------ */
/* Session                                                            */
/* ------------------------------------------------------------------ */

export async function getSession(): Promise<Session | null> {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data.session ?? null
}

export async function refreshSession(): Promise<Session | null> {
  if (!supabase) return null
  const { data } = await supabase.auth.refreshSession()
  return data.session ?? null
}

/** Subscribe to auth state. Returns an unsubscribe fn (no-op in guest mode). */
export function onAuthStateChange(
  cb: (event: AuthChangeEvent, session: Session | null) => void,
): () => void {
  if (!supabase) return () => {}
  const { data } = supabase.auth.onAuthStateChange((event, session) => cb(event, session))
  return () => data.subscription.unsubscribe()
}

/* ------------------------------------------------------------------ */
/* Multi-factor authentication (TOTP)                                 */
/* ------------------------------------------------------------------ */

export async function mfaEnrollTotp(friendlyName?: string): Promise<AuthResult<TotpEnrollment>> {
  if (!supabase) return guest()
  // Build a single typed literal so TS resolves the TOTP enroll overload cleanly.
  const params: { factorType: 'totp'; friendlyName?: string } = { factorType: 'totp' }
  if (friendlyName) params.friendlyName = friendlyName
  const { data, error } = await supabase.auth.mfa.enroll(params)
  if (error) return { data: null, error: toFailure(error) }
  return {
    data: {
      factorId: data.id,
      qrCode: data.totp.qr_code,
      secret: data.totp.secret,
      uri: data.totp.uri,
    },
    error: null,
  }
}

/** Challenge a factor and verify a 6-digit code in one step — elevates to AAL2. */
export async function mfaChallengeAndVerify(factorId: string, code: string): Promise<AuthResult> {
  if (!supabase) return guest()
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code })
  return { data: null, error: toFailure(error) }
}

export async function mfaListFactors(): Promise<AuthResult<{ totp: Factor[]; all: Factor[] }>> {
  if (!supabase) return guest()
  const { data, error } = await supabase.auth.mfa.listFactors()
  if (error) return { data: null, error: toFailure(error) }
  return { data: { totp: data.totp, all: data.all }, error: null }
}

export async function mfaUnenroll(factorId: string): Promise<AuthResult> {
  if (!supabase) return guest()
  const { error } = await supabase.auth.mfa.unenroll({ factorId })
  return { data: null, error: toFailure(error) }
}

export async function getAssuranceLevel(): Promise<AssuranceLevel> {
  if (!supabase) return { currentLevel: null, nextLevel: null }
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (error || !data) return { currentLevel: null, nextLevel: null }
  return { currentLevel: data.currentLevel, nextLevel: data.nextLevel }
}

/* ------------------------------------------------------------------ */
/* Identities (OAuth linking)                                         */
/* ------------------------------------------------------------------ */

export async function listIdentities(): Promise<AuthResult<{ identities: UserIdentity[] }>> {
  if (!supabase) return guest()
  const { data, error } = await supabase.auth.getUserIdentities()
  if (error) return { data: null, error: toFailure(error) }
  return { data: { identities: data.identities }, error: null }
}

/** Link an additional OAuth identity. Redirects the browser on success. */
export async function linkIdentity(provider: OAuthProvider): Promise<AuthResult> {
  if (!supabase) return guest()
  const { error } = await supabase.auth.linkIdentity({
    provider,
    options: { redirectTo: `${origin()}${CALLBACK_PATH}` },
  })
  return { data: null, error: toFailure(error) }
}

export async function unlinkIdentity(identity: UserIdentity): Promise<AuthResult> {
  if (!supabase) return guest()
  const { error } = await supabase.auth.unlinkIdentity(identity)
  return { data: null, error: toFailure(error) }
}

/* ------------------------------------------------------------------ */
/* Workspace provisioning                                             */
/* ------------------------------------------------------------------ */

/**
 * Idempotently ensure the signed-in user's workspace exists. Safe to call after
 * every successful sign-in / OAuth callback — the backing `provision_me` RPC is
 * a no-op when the workspace is already present.
 */
export async function provisionMe(): Promise<AuthResult> {
  if (!supabase) return { data: null, error: null }
  const { error } = await supabase.rpc('provision_me')
  return { data: null, error: toFailure(error) }
}
