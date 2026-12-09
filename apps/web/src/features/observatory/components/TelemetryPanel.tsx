/**
 * ATLAS runtime telemetry. Queue depth, worker slots, and total runs come straight from the
 * backend; host metrics (CPU, memory) that ATLAS does not expose render as an explicit UNAVAILABLE
 * badge rather than a fabricated number. An honest DataStateBadge reflects overall freshness, and
 * the whole panel degrades to UNAVAILABLE when the backend is unreachable.
 */
import { usePolling } from '../../trading/api/hooks'
import { observatoryApi } from '../api/client'
import type { ObservatoryTelemetry } from '../api/types'
import { Card, DataStateBadge, Pill } from '../../trading/components/ui'

function Metric({ label, value, unavailable }: { label: string; value?: React.ReactNode; unavailable?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0', borderBottom: '1px solid var(--divider)' }}>
      <span style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)' }}>{label}</span>
      {unavailable
        ? <Pill tone="down">UNAVAILABLE</Pill>
        : <span className="num" style={{ fontSize: 12, fontWeight: 600 }}>{value}</span>}
    </div>
  )
}

function fmt(n: number | null | undefined): string {
  return n == null ? '—' : n.toLocaleString()
}

export function TelemetryPanel() {
  const res = usePolling((s) => observatoryApi.telemetry(s), [], 5000)
  // Observatory endpoints return the RAW payload on success, or an {state:'unavailable',...}
  // envelope on upstream failure — the queue/worker counts are flat fields, never wrapped, and
  // nothing is fabricated.
  const raw = res.data as Record<string, unknown> | null
  const unavailableEnv = !!raw && 'state' in raw && (raw as { state?: string }).state === 'unavailable'
  const t = (unavailableEnv ? null : raw) as ObservatoryTelemetry | null
  const reachable = !res.error && t != null
  const state: 'ok' | 'stale' | 'unavailable' = reachable ? 'ok' : 'unavailable'
  const detail: string = res.error
    ? res.error
    : unavailableEnv
      ? ((raw as { detail?: string }).detail ?? 'ATLAS upstream unavailable')
      : 'ATLAS worker telemetry'

  const hardwareNote = (t?.hardware && typeof t.hardware === 'object'
    ? (t.hardware as { note?: unknown }).note : null)

  return (
    <Card
      title="ATLAS Runtime Telemetry"
      right={<DataStateBadge state={state} detail={detail} />}
    >
      <Metric label="total runs" value={fmt(t?.total_runs)} unavailable={!reachable} />
      <Metric label="queued" value={`${fmt(t?.queued)} / ${fmt(t?.max_queue)}`} unavailable={!reachable} />
      <Metric label="free slots" value={`${fmt(t?.available_slots)} / ${fmt(t?.max_concurrency)}`} unavailable={!reachable} />
      <Metric label="throughput" value={t?.throughput != null ? `${t.throughput.toFixed(2)}/s` : undefined} unavailable={!reachable || t?.throughput == null} />
      <Metric label="cpu" value={t?.cpu_utilization != null ? `${(t.cpu_utilization * 100).toFixed(0)}%` : undefined} unavailable={!reachable || t?.cpu_utilization == null} />
      <Metric label="memory" value={t?.process_memory_mb != null ? `${t.process_memory_mb.toFixed(0)} MB` : undefined} unavailable={!reachable || t?.process_memory_mb == null} />
      <div style={{ marginTop: 8, fontSize: 10.5, color: 'var(--text-muted)' }}>
        {typeof hardwareNote === 'string'
          ? hardwareNote
          : reachable
            ? 'Rust-native simulation backend (local, zero-cost). Host CPU/memory probe not exposed by this ATLAS build.'
            : 'ATLAS telemetry endpoint unreachable — values are not fabricated.'}
      </div>
    </Card>
  )
}
