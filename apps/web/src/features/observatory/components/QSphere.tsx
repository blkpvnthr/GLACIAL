/**
 * THE CENTERPIECE — an interactive 3D Q-sphere rendered from a genuine ATLAS StateView.
 *
 * One node per basis state at the fixed `qSphereLayout` position (latitude = Hamming weight).
 * Node radius ∝ √probability, node color = phase (periodic hue wheel). A faint wireframe sphere,
 * latitude rings, and center spokes give structure. OrbitControls rotate/zoom; a Reset button
 * restores the camera. Hover shows a tooltip; clicking selects a basis state (synced to the store).
 *
 * HONESTY: if the state is truncated or carries no amplitudes, NO nodes are drawn — an explicit
 * notice is shown instead. If a state has more populated basis states than we can render
 * interactively, we draw the top-N and say so. Nothing here is ever fabricated.
 */
import { Canvas, type ThreeEvent } from '@react-three/fiber'
import { Html, Line, OrbitControls } from '@react-three/drei'
import { type ComponentRef, type RefObject, useMemo, useRef, useState } from 'react'
import type { StateView } from '../api/types'
import { ket, phaseColor, phaseOf, probabilityOf, qSphereLayout, qSphereLayoutFor } from '../api/quantum'

type Controls = ComponentRef<typeof OrbitControls>

const DISPLAY_R = 2.4
const MAX_NODES = 1024
const PROB_EPS = 1e-6

interface SphereNode {
  index: number
  pos: [number, number, number]
  prob: number
  phase: number
  re: number
  im: number
  color: string
  radius: number
}

function nodeRadius(prob: number): number {
  return 0.1 + 0.4 * Math.sqrt(Math.max(0, Math.min(1, prob)))
}

interface BuiltNodes { nodes: SphereNode[]; populated: number; capped: boolean; topk: boolean; omittedMass: number }

function buildNodes(state: StateView, nQubits: number): BuiltNodes {
  // Top-k mode (ATLAS resource-aware truncation): amplitudes hold only the retained states and
  // basis_indices gives their GLOBAL basis index. Otherwise the arrays are the full statevector
  // indexed 0..2^n. Both render only genuine amplitudes — nothing is fabricated or renormalized.
  const topk = (state.basis_indices?.length ?? 0) > 0
  const pairs: Array<{ g: number; a: number }> = topk
    ? state.basis_indices!.map((g, a) => ({ g, a }))
    : Array.from({ length: 1 << nQubits }, (_, i) => ({ g: i, a: i }))
  const posByIndex = topk
    ? new Map(qSphereLayoutFor(state.basis_indices!, nQubits).map((n) => [n.index, n]))
    : null
  const layout = topk ? null : qSphereLayout(nQubits)

  const all: SphereNode[] = []
  for (const { g, a } of pairs) {
    const amp = state.amplitudes[a] ?? [0, 0]
    const prob = state.probabilities[a] ?? probabilityOf(amp)
    if (prob <= PROB_EPS) continue
    const phase = state.phases[a] ?? phaseOf(amp)
    const l = topk ? posByIndex!.get(g)! : layout![g]
    all.push({
      index: g,
      pos: [l.x * DISPLAY_R, l.y * DISPLAY_R, l.z * DISPLAY_R],
      prob, phase, re: amp[0], im: amp[1],
      color: phaseColor(phase), radius: nodeRadius(prob),
    })
  }
  const populated = all.length
  let capped = false
  let nodes = all
  if (populated > MAX_NODES) {
    nodes = [...all].sort((a, b) => b.prob - a.prob).slice(0, MAX_NODES)
    capped = true
  }
  return { nodes, populated, capped, topk, omittedMass: state.omitted_probability_mass ?? 0 }
}

function circlePoints(y: number, radius: number, segments = 64): [number, number, number][] {
  const pts: [number, number, number][] = []
  for (let i = 0; i <= segments; i++) {
    const t = (i / segments) * Math.PI * 2
    pts.push([radius * Math.cos(t), y, radius * Math.sin(t)])
  }
  return pts
}

function LatitudeRings({ nQubits }: { nQubits: number }) {
  const rings = useMemo(() => {
    const out: [number, number, number][][] = []
    for (let w = 1; w < nQubits; w++) {
      const theta = (Math.PI * w) / nQubits
      out.push(circlePoints(Math.cos(theta) * DISPLAY_R, Math.sin(theta) * DISPLAY_R))
    }
    return out
  }, [nQubits])
  return (
    <>
      {rings.map((pts, i) => (
        <Line key={i} points={pts} color="#8a93a0" lineWidth={1} transparent opacity={0.25} />
      ))}
      <Line points={[[0, -DISPLAY_R, 0], [0, DISPLAY_R, 0]]} color="#8a93a0" lineWidth={1} transparent opacity={0.25} />
    </>
  )
}

function Node({ node, selected, onHover, onSelect }: {
  node: SphereNode
  selected: boolean
  onHover: (n: SphereNode | null) => void
  onSelect: (i: number) => void
}) {
  return (
    <group position={node.pos}>
      {/* spoke from sphere center to the node */}
      <Line points={[[-node.pos[0], -node.pos[1], -node.pos[2]], [0, 0, 0]]} color={node.color} lineWidth={1.2} transparent opacity={0.45} />
      <mesh
        onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover(node); document.body.style.cursor = 'pointer' }}
        onPointerOut={() => { onHover(null); document.body.style.cursor = '' }}
        onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onSelect(node.index) }}
      >
        <sphereGeometry args={[node.radius, 28, 20]} />
        <meshStandardMaterial color={node.color} emissive={node.color} emissiveIntensity={0.35} roughness={0.35} metalness={0.05} />
      </mesh>
      {selected && (
        <mesh>
          <sphereGeometry args={[node.radius + 0.08, 28, 20]} />
          <meshBasicMaterial color="#03e3fc" wireframe transparent opacity={0.9} />
        </mesh>
      )}
    </group>
  )
}

function Scene({ nodes, selectedBasis, nQubits, onSelect, controlsRef }: {
  nodes: SphereNode[]
  selectedBasis: number | null
  nQubits: number
  onSelect: (i: number) => void
  controlsRef: RefObject<Controls | null>
}) {
  const [hovered, setHovered] = useState<SphereNode | null>(null)
  return (
    <>
      <ambientLight intensity={0.85} />
      <pointLight position={[6, 8, 6]} intensity={0.7} decay={0} />
      <pointLight position={[-6, -4, -6]} intensity={0.35} decay={0} />
      <mesh>
        <sphereGeometry args={[DISPLAY_R, 32, 24]} />
        <meshBasicMaterial color="#b8bec8" wireframe transparent opacity={0.1} />
      </mesh>
      <LatitudeRings nQubits={nQubits} />
      {nodes.map((n) => (
        <Node key={n.index} node={n} selected={selectedBasis === n.index} onHover={setHovered} onSelect={onSelect} />
      ))}
      {hovered && (
        <Html position={hovered.pos} center distanceFactor={9} zIndexRange={[50, 0]} style={{ pointerEvents: 'none' }}>
          <div style={{
            transform: 'translateY(-130%)', background: 'var(--surface)', border: '1px solid var(--card-border)',
            borderRadius: 6, padding: '6px 9px', fontSize: 10.5, fontFamily: 'var(--font-family)',
            color: 'var(--text-primary)', whiteSpace: 'nowrap', boxShadow: '0 2px 8px rgba(48,52,59,0.18)',
          }}>
            <div style={{ fontWeight: 700 }}>{ket(hovered.index, nQubits)}</div>
            <div className="muted">p = {hovered.prob.toFixed(4)}</div>
            <div className="muted">φ = {hovered.phase.toFixed(3)} rad</div>
          </div>
        </Html>
      )}
      <OrbitControls ref={controlsRef} makeDefault enablePan={false} enableDamping={false} minDistance={3.4} maxDistance={14} />
    </>
  )
}

export function QSphere({ state, nQubits, label, selectedBasis, onSelect }: {
  state: StateView | null
  nQubits: number
  label?: string
  selectedBasis: number | null
  onSelect: (basis: number | null) => void
}) {
  const controlsRef = useRef<Controls>(null)
  const hasState = state != null
  // Only a truncated state with NO retained amplitudes is unrenderable; a top-k truncated state
  // (ATLAS resource-aware mode) DOES carry its retained highest-probability basis states.
  const emptyTruncated = hasState && state!.truncated && state!.amplitudes.length === 0
  const built = useMemo(
    () => (hasState && !emptyTruncated ? buildNodes(state!, nQubits)
      : { nodes: [], populated: 0, capped: false, topk: false, omittedMass: 0 }),
    [state, nQubits, hasState, emptyTruncated],
  )
  const selected = selectedBasis != null ? built.nodes.find((n) => n.index === selectedBasis) ?? null : null

  return (
    <div className="obs-qsphere">
      <div className="obs-qsphere__overlay obs-qsphere__overlay--top">
        <span className="obs-qsphere__caption">{label ?? 'quantum state'}</span>
        <button className="cengine-btn" style={{ padding: '4px 8px', fontSize: 11 }}
          onClick={() => controlsRef.current?.reset()} disabled={emptyTruncated || built.nodes.length === 0}>Reset camera</button>
      </div>

      {!hasState ? (
        <div className="obs-qsphere__notice">
          <strong>No quantum state to visualize.</strong>
          <span className="muted">This run produced no statevector (it may have failed, been cancelled, or be a
            non-state workload). Nothing is fabricated here.</span>
        </div>
      ) : emptyTruncated ? (
        <div className="obs-qsphere__notice">
          <strong>State truncated by ATLAS — no retained amplitudes transmitted.</strong>
          <span className="muted">No nodes are rendered: the Observatory never fabricates amplitudes it did not receive.
            Inspect the measurement distribution and verification below instead.</span>
        </div>
      ) : built.nodes.length === 0 ? (
        <div className="obs-qsphere__notice">
          <strong>No populated basis states.</strong>
          <span className="muted">Load or submit a run to visualize its statevector.</span>
        </div>
      ) : (
        <>
          <Canvas camera={{ position: [3.2, 2.2, 6.2], fov: 45 }} dpr={[1, 2]} frameloop="demand">
            <Scene nodes={built.nodes} selectedBasis={selectedBasis} nQubits={nQubits} onSelect={onSelect} controlsRef={controlsRef} />
          </Canvas>

          <div className="obs-qsphere__overlay obs-qsphere__overlay--legend">
            <div className="obs-legend__title">phase arg(ψ)</div>
            <div className="obs-legend__bar" aria-hidden />
            <div className="obs-legend__ticks"><span>−π</span><span>0</span><span>+π</span></div>
          </div>

          <div className="obs-qsphere__overlay obs-qsphere__overlay--scale">
            <div className="obs-legend__title">prob (radius ∝ √p)</div>
            <div className="obs-scale">
              {[1, 0.5, 0.1].map((p) => (
                <div key={p} className="obs-scale__item">
                  <span className="obs-scale__dot" style={{ width: 8 + 22 * Math.sqrt(p), height: 8 + 22 * Math.sqrt(p) }} />
                  <span className="muted num">{p.toFixed(2)}</span>
                </div>
              ))}
            </div>
          </div>

          {selected && (
            <div className="obs-qsphere__overlay obs-qsphere__overlay--selected">
              <div className="obs-sel__head">
                <span className="obs-sel__ket">{ket(selected.index, nQubits)}</span>
                <button className="cengine-btn" style={{ padding: '2px 6px', fontSize: 10 }} onClick={() => onSelect(null)}>clear</button>
              </div>
              <dl className="obs-sel__grid">
                <dt>amplitude</dt><dd className="num">{selected.re.toFixed(4)} {selected.im >= 0 ? '+' : '−'} {Math.abs(selected.im).toFixed(4)} i</dd>
                <dt>magnitude</dt><dd className="num">{Math.hypot(selected.re, selected.im).toFixed(4)}</dd>
                <dt>probability</dt><dd className="num">{selected.prob.toFixed(6)}</dd>
                <dt>phase</dt><dd className="num">{selected.phase.toFixed(4)} rad</dd>
              </dl>
            </div>
          )}

          {(built.topk || built.capped) && (
            <div className="obs-qsphere__overlay obs-qsphere__overlay--capped muted">
              {built.topk
                ? `resource-aware top-${built.nodes.length} retained states · ${(built.omittedMass * 100).toFixed(2)}% probability mass omitted (not renormalized)`
                : `showing top ${MAX_NODES} of ${built.populated} populated basis states (render cap — not fabricated)`}
            </div>
          )}
        </>
      )}
    </div>
  )
}
