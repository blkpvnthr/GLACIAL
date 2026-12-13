/**
 * Screening filter panel (M7.5, directive §5D). A collapsible `.md-filters` drawer that edits a
 * `ScreenFilters` object — price, % change, volume, relative volume, historical volatility, RSI,
 * MA relationship, asset class, exchange, tradable, fractionable. Controlled: the component owns
 * no filter state; it renders `value` and emits a fresh `ScreenFilters` via `onChange`.
 *
 * Honesty rule (directive §3.2 / §4 / §9): market cap and sector are shown as an explicit
 * "unavailable — no fundamentals source" note, NEVER as inputs. We never offer a control for a
 * metric we cannot genuinely compute.
 */
import { useId, useState } from 'react'
import { SlidersHorizontal, ChevronDown } from 'lucide-react'
import type { AssetClass, ScreenFilters } from '../api/types'

export interface ScreenerFiltersProps {
  value: ScreenFilters
  onChange: (filters: ScreenFilters) => void
  /** Count of non-empty filter keys (page-computed) — surfaced on the toggle for discoverability. */
  activeCount?: number
}

type NumericKey =
  | 'price_min' | 'price_max'
  | 'change_pct_min' | 'change_pct_max'
  | 'volume_min'
  | 'relative_volume_min'
  | 'hist_volatility_min' | 'hist_volatility_max'
  | 'rsi_min' | 'rsi_max'

const MA_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Any' },
  { value: 'above_sma20', label: 'Price > SMA 20' },
  { value: 'below_sma20', label: 'Price < SMA 20' },
  { value: 'above_sma50', label: 'Price > SMA 50' },
  { value: 'below_sma50', label: 'Price < SMA 50' },
  { value: 'above_sma200', label: 'Price > SMA 200' },
  { value: 'below_sma200', label: 'Price < SMA 200' },
  { value: 'golden_cross', label: 'Golden cross (50>200)' },
  { value: 'death_cross', label: 'Death cross (50<200)' },
]

const TRI_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Any' },
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
]

function parseNum(raw: string): number | null {
  if (raw.trim() === '') return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

function parseTri(raw: string): boolean | null {
  return raw === '' ? null : raw === 'true'
}

export function ScreenerFilters({ value, onChange, activeCount = 0 }: ScreenerFiltersProps) {
  const [open, setOpen] = useState(false)
  const panelId = useId()

  const set = <K extends keyof ScreenFilters>(key: K, next: ScreenFilters[K]) =>
    onChange({ ...value, [key]: next })

  const num = (key: NumericKey, label: string) => (
    <label className="cengine-field">
      <span>{label}</span>
      <input
        type="number"
        className="cengine-input"
        value={value[key] ?? ''}
        onChange={(e) => set(key, parseNum(e.target.value))}
        aria-label={label}
      />
    </label>
  )

  const clearable = activeCount > 0

  return (
    <section aria-label="Screening filters">
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--sp-md)' }}>
        <button
          type="button"
          className="cengine-btn"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
        >
          <SlidersHorizontal size={13} /> Filters
          {activeCount > 0 && <span className="md-chip__n" aria-label={`${activeCount} active filters`}>{activeCount}</span>}
          <ChevronDown size={13} style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform .12s' }} />
        </button>
        {clearable && (
          <button type="button" className="cengine-btn" onClick={() => onChange({})} aria-label="Clear all filters">
            Clear filters
          </button>
        )}
      </div>

      {open && (
        <div id={panelId} className="md-filters" style={{ marginTop: 'var(--sp-md)' }}>
          {num('price_min', 'Price min')}
          {num('price_max', 'Price max')}
          {num('change_pct_min', 'Change % min')}
          {num('change_pct_max', 'Change % max')}
          {num('volume_min', 'Volume min')}
          {num('relative_volume_min', 'Rel. volume min')}
          {num('hist_volatility_min', 'Hist. vol min')}
          {num('hist_volatility_max', 'Hist. vol max')}
          {num('rsi_min', 'RSI min')}
          {num('rsi_max', 'RSI max')}

          <label className="cengine-field">
            <span>MA relationship</span>
            <select
              className="cengine-select"
              value={value.ma_relationship ?? ''}
              onChange={(e) => set('ma_relationship', e.target.value === '' ? null : e.target.value)}
              aria-label="MA relationship"
            >
              {MA_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>

          <label className="cengine-field">
            <span>Asset class</span>
            <select
              className="cengine-select"
              value={value.asset_class ?? ''}
              onChange={(e) => set('asset_class', e.target.value === '' ? null : (e.target.value as AssetClass))}
              aria-label="Asset class"
            >
              <option value="">Any</option>
              <option value="us_equity">US equity</option>
              <option value="crypto">Crypto</option>
            </select>
          </label>

          <label className="cengine-field">
            <span>Exchange</span>
            <input
              type="text"
              className="cengine-input"
              value={value.exchange ?? ''}
              onChange={(e) => set('exchange', e.target.value === '' ? null : e.target.value.toUpperCase())}
              placeholder="e.g. NASDAQ"
              aria-label="Exchange"
              autoComplete="off"
            />
          </label>

          <label className="cengine-field">
            <span>Tradable</span>
            <select
              className="cengine-select"
              value={value.tradable == null ? '' : String(value.tradable)}
              onChange={(e) => set('tradable', parseTri(e.target.value))}
              aria-label="Tradable"
            >
              {TRI_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>

          <label className="cengine-field">
            <span>Fractionable</span>
            <select
              className="cengine-select"
              value={value.fractionable == null ? '' : String(value.fractionable)}
              onChange={(e) => set('fractionable', parseTri(e.target.value))}
              aria-label="Fractionable"
            >
              {TRI_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>

          {/* Fundamentals have no genuine source → shown unavailable, never as fabricated inputs. */}
          <div className="cengine-field" aria-label="Unavailable filters">
            <span>Market cap · Sector</span>
            <div className="md-filter-unavail" data-testid="md-filter-unavail">
              unavailable — no fundamentals source
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
