// Chart theming sourced from the `.cengine` design tokens (features/trading/theme.css).
// Charts read the live CSS custom properties off a DOM node when available (so a future
// light/dark or re-themed `.cengine` scope flows through for free) and fall back to the
// authoritative token hex values when a property is absent (e.g. jsdom/tests, SSR).

export interface ChartTheme {
  accent: string // --accent (area line / primary)
  positive: string // --positive (up candles / up volume)
  negative: string // --negative (down candles / down volume)
  text: string // --text-secondary (axis labels)
  textMuted: string // --text-muted (empty state)
  grid: string // --divider (grid lines)
  background: string // chart surface (transparent → inherits card)
}

// Authoritative fallbacks mirror features/trading/theme.css `.cengine` tokens.
export const DEFAULT_CHART_THEME: ChartTheme = {
  accent: '#03e3fc',
  positive: '#16a81f',
  negative: '#e80f00',
  text: '#646b75',
  textMuted: '#89919d',
  grid: '#d6dce5',
  background: 'transparent',
}

/**
 * Apply an alpha channel to a `#rrggbb` hex color, returning an `rgba(...)` string.
 * Non-hex inputs (CSS vars, named colors) are returned unchanged so callers degrade gracefully.
 */
export function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color.trim())
  if (!m) return color
  const int = parseInt(m[1], 16)
  const r = (int >> 16) & 0xff
  const g = (int >> 8) & 0xff
  const b = int & 0xff
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function readVar(style: CSSStyleDeclaration, name: string, fallback: string): string {
  const v = style.getPropertyValue(name).trim()
  return v.length > 0 ? v : fallback
}

/**
 * Resolve the chart theme from a DOM element's computed `.cengine` CSS variables,
 * falling back to {@link DEFAULT_CHART_THEME}. Safe to call with `null` (returns defaults).
 */
export function readChartTheme(el: Element | null): ChartTheme {
  if (!el || typeof getComputedStyle !== 'function') return { ...DEFAULT_CHART_THEME }
  const style = getComputedStyle(el)
  return {
    accent: readVar(style, '--accent', DEFAULT_CHART_THEME.accent),
    positive: readVar(style, '--positive', DEFAULT_CHART_THEME.positive),
    negative: readVar(style, '--negative', DEFAULT_CHART_THEME.negative),
    text: readVar(style, '--text-secondary', DEFAULT_CHART_THEME.text),
    textMuted: readVar(style, '--text-muted', DEFAULT_CHART_THEME.textMuted),
    grid: readVar(style, '--divider', DEFAULT_CHART_THEME.grid),
    background: DEFAULT_CHART_THEME.background,
  }
}
