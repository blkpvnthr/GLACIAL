/**
 * Provenance chips — the signature of this screener (directive §3/§4). Every market surface
 * states, honestly and unmissably, WHERE its data came from: SIP vs IEX feed, real-time vs
 * delayed vs historical, and the discovery source. Scanner-derived results wear a distinct
 * amber "SCANNER" chip and are NEVER shown as market-wide.
 */
import type { DiscoverySource, Feed, Latency } from '../api/types'

const SOURCE_META: Record<Exclude<DiscoverySource, 'user_selected'>, { label: string; cls: string; title: string }> = {
  market_wide: { label: 'Market', cls: 'md-prov--market', title: 'Market-wide ranking (Alpaca screener)' },
  cengine_scanner: { label: 'Scanner', cls: 'md-prov--scanner', title: 'C-Engine scanner ranking — NOT a market-wide ranking' },
  active_universe: { label: 'Active', cls: 'md-prov--active', title: 'Currently-active trading universe (read-only)' },
}

export function FeedChip({ feed, latency }: { feed?: Feed | null; latency?: Latency | null }) {
  if (!feed) return null
  const cls = feed === 'sip' ? 'md-prov--sip' : 'md-prov--iex'
  const title = `${feed.toUpperCase()} feed · ${latency ?? 'unknown latency'}`
  return (
    <span className={`md-prov ${cls}`} title={title}>
      {feed.toUpperCase()}
      {latency === 'delayed' && <span className="md-prov--delayed" aria-label="delayed"> ·15m</span>}
    </span>
  )
}

export function SourceChip({ source }: { source?: DiscoverySource | null }) {
  if (!source || source === 'user_selected') return null
  const m = SOURCE_META[source]
  return <span className={`md-prov ${m.cls}`} title={m.title}>{m.label}</span>
}

export function ProvenanceBadge(props: {
  feed?: Feed | null
  latency?: Latency | null
  source?: DiscoverySource | null
}) {
  const { feed, latency, source } = props
  if (!feed && !source) return null
  return (
    <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
      <SourceChip source={source} />
      <FeedChip feed={feed} latency={latency} />
    </span>
  )
}
