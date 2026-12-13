/**
 * Discovery category chips (M7.5, directive §5D). A controlled `.md-discovery` row that lets
 * the user pick WHICH universe of securities the screener surfaces. Each category maps to a
 * distinct, honest data source in the page (catalog / movers / scanner / screen / draft) — the
 * chips themselves are pure presentation and never fetch or fabricate anything.
 */
import type { DiscoveryCategory } from '../api/types'

export interface DiscoveryTabsProps {
  value: DiscoveryCategory
  onChange: (category: DiscoveryCategory) => void
  /** Optional live count badge for the "Selected" chip (the draft universe size). */
  selectedCount?: number
}

interface TabDef {
  key: DiscoveryCategory
  label: string
}

// Order follows the directive: market-wide discovery first, then asset-class slices, then draft.
export const DISCOVERY_TABS: TabDef[] = [
  { key: 'all', label: 'All' },
  { key: 'gainers', label: 'Top gainers' },
  { key: 'losers', label: 'Top losers' },
  { key: 'most_active', label: 'Most active' },
  { key: 'trending', label: 'Trending' },
  { key: 'high_volatility', label: 'High volatility' },
  { key: 'stocks', label: 'Stocks' },
  { key: 'etfs', label: 'ETFs' },
  { key: 'leveraged_etfs', label: 'Leveraged ETFs' },
  { key: 'inverse_etfs', label: 'Inverse ETFs' },
  { key: 'crypto', label: 'Crypto' },
  { key: 'selected', label: 'Selected' },
]

export function DiscoveryTabs({ value, onChange, selectedCount }: DiscoveryTabsProps) {
  return (
    <div className="md-discovery" role="group" aria-label="Discovery categories">
      {DISCOVERY_TABS.map((t) => {
        const active = t.key === value
        const showN = t.key === 'selected' && selectedCount != null && selectedCount > 0
        return (
          <button
            key={t.key}
            type="button"
            className="md-chip"
            aria-pressed={active}
            onClick={() => onChange(t.key)}
          >
            {t.label}
            {showN && <span className="md-chip__n">{selectedCount}</span>}
          </button>
        )
      })}
    </div>
  )
}
