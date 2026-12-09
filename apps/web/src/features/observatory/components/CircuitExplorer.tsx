/**
 * Horizontal circuit diagram built directly from `CircuitView.gates` (one column per gate, aligned
 * with the per-step playback cursor). Single-qubit gates render as a labelled box; controlled gates
 * (Cx/Cz/Cp) render a control dot joined to the target box; other 2-qubit gates (e.g. Rzz) render
 * joined boxes. The gate(s) corresponding to the current playback layer are highlighted. Params are
 * shown on hover. Scrolls horizontally. Depth/count are derived from the gates (no extra ATLAS data).
 */
import type { CircuitView, GateView } from '../api/types'
import { circuitDepth } from '../logic'
import { Card, Pill } from '../../trading/components/ui'

const ROWH = 40
const COLW = 50
const PAD_LEFT = 46
const PAD_TOP = 16
const BOX_W = 32
const BOX_H = 26

function isControlled(g: GateView): boolean {
  return g.qubits.length >= 2 && /^C/i.test(g.op)
}

function paramText(g: GateView): string {
  if (!g.params.length) return g.op
  return `${g.op}(${g.params.map((p) => p.toFixed(4)).join(', ')})`
}

export function CircuitExplorer({ circuit, highlighted }: {
  circuit: CircuitView | null
  highlighted: number[]
}) {
  const gates = circuit?.gates ?? []
  const nQubits = circuit?.n_qubits ?? 0
  const hi = new Set(highlighted)

  const width = PAD_LEFT + Math.max(gates.length, 1) * COLW + 20
  const height = PAD_TOP * 2 + Math.max(nQubits, 1) * ROWH
  const qy = (q: number) => PAD_TOP + q * ROWH + ROWH / 2
  const gx = (col: number) => PAD_LEFT + col * COLW + COLW / 2

  return (
    <Card
      title="Circuit Explorer"
      right={
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <Pill tone="accent">{nQubits} qubits</Pill>
          <Pill>{gates.length} gates</Pill>
          <Pill>depth {circuitDepth(gates)}</Pill>
        </div>
      }
    >
      {gates.length === 0 || nQubits === 0 ? (
        <div style={{ padding: 18, textAlign: 'center', color: 'var(--text-muted)' }}>
          No circuit for this run.
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <svg width={width} height={height} role="img" aria-label="Quantum circuit diagram"
            style={{ display: 'block', fontFamily: 'var(--font-family)' }}>
            {/* qubit wires + labels */}
            {Array.from({ length: nQubits }, (_, q) => (
              <g key={`wire-${q}`}>
                <text x={10} y={qy(q) + 4} fontSize={11} fill="var(--text-secondary)">q{q}</text>
                <line x1={PAD_LEFT - 6} y1={qy(q)} x2={width - 10} y2={qy(q)} stroke="var(--divider)" strokeWidth={1.2} />
              </g>
            ))}
            {/* gates: one column each */}
            {gates.map((g, col) => {
              const on = hi.has(col)
              const stroke = on ? 'var(--accent)' : 'var(--card-border)'
              const fill = on ? 'color-mix(in srgb, var(--accent) 16%, var(--surface))' : 'var(--surface-2)'
              const dotFill = on ? 'var(--accent)' : 'var(--text-primary)'
              const cx = gx(col)
              const controlled = isControlled(g)
              const touched = g.qubits
              const minQ = Math.min(...touched)
              const maxQ = Math.max(...touched)
              return (
                <g key={`g-${col}`}>
                  <title>{paramText(g)} · qubits [{g.qubits.join(', ')}]</title>
                  {/* vertical connector across all touched qubits */}
                  {touched.length > 1 && (
                    <line x1={cx} y1={qy(minQ)} x2={cx} y2={qy(maxQ)} stroke={on ? 'var(--accent)' : 'var(--text-secondary)'} strokeWidth={1.4} />
                  )}
                  {controlled ? (
                    <>
                      {/* control dot(s): all but the last qubit */}
                      {touched.slice(0, -1).map((q, i) => (
                        <circle key={`c-${i}`} cx={cx} cy={qy(q)} r={4.5} fill={dotFill} />
                      ))}
                      {/* target box: last qubit */}
                      {(() => {
                        const t = touched[touched.length - 1]
                        return (
                          <>
                            <rect x={cx - BOX_W / 2} y={qy(t) - BOX_H / 2} width={BOX_W} height={BOX_H} rx={5}
                              fill={fill} stroke={stroke} strokeWidth={on ? 2 : 1.2} />
                            <text x={cx} y={qy(t) + 4} fontSize={10.5} textAnchor="middle" fill="var(--text-primary)" fontWeight={600}>{g.op}</text>
                          </>
                        )
                      })()}
                    </>
                  ) : (
                    touched.map((q) => (
                      <g key={`b-${q}`}>
                        <rect x={cx - BOX_W / 2} y={qy(q) - BOX_H / 2} width={BOX_W} height={BOX_H} rx={5}
                          fill={fill} stroke={stroke} strokeWidth={on ? 2 : 1.2} />
                        <text x={cx} y={qy(q) + 4} fontSize={10.5} textAnchor="middle" fill="var(--text-primary)" fontWeight={600}>{g.op}</text>
                      </g>
                    ))
                  )}
                </g>
              )
            })}
          </svg>
        </div>
      )}
    </Card>
  )
}
