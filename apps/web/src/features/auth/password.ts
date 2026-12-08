/**
 * Client-side password policy — a UX hint only. The backend enforces the real
 * policy; this just gives immediate feedback (directive: 8+ chars, upper, lower, digit).
 */
export interface PasswordRule {
  label: string
  ok: boolean
}

export function passwordRules(pw: string): PasswordRule[] {
  return [
    { label: 'At least 8 characters', ok: pw.length >= 8 },
    { label: 'An uppercase letter', ok: /[A-Z]/.test(pw) },
    { label: 'A lowercase letter', ok: /[a-z]/.test(pw) },
    { label: 'A number', ok: /\d/.test(pw) },
  ]
}

export function isPasswordValid(pw: string): boolean {
  return passwordRules(pw).every((r) => r.ok)
}
