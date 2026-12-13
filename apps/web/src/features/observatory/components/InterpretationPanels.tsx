/**
 * Scientific-interpretation UI (CP7.2 §9–§16). Accessible, always-visible educational panels that
 * explain the GENUINE computation being observed in plain English, with progressive depth. Content
 * comes from the deterministic education registries (no external AI). Honest throughout: applications
 * are tagged, limitations are shown, and classical runs never get a quantum explanation.
 */
import { useMemo, useState } from 'react'
import type { OptimizationView, RunRecord } from '../api/types'
import type { AlgorithmExplanation } from '../education'
import {
  BROADER_APPLICATIONS, EDUCATIONAL_MODULES, FINANCIAL_APPLICATIONS, QSPHERE_CONCEPTS, QSPHERE_LEGEND,
  searchGlossary, type ApplicationItem,
} from '../education'
import type { ObservationModeInfo } from '../observationLogic'
import { Card, Pill } from '../../trading/components/ui'

/** §A — Observatory introduction: purpose in plain English + current observation mode. */
export function ObservatoryIntro({ modeInfo, atlasAvailable }: {
  modeInfo: ObservationModeInfo
  atlasAvailable: boolean
}) {
  return (
    <Card
      title="ATLAS Quantum Observatory"
      right={<Pill tone={modeInfo.tone}>{modeInfo.label}</Pill>}
    >
      <div style={{ fontSize: 11, color: 'var(--accent)', fontWeight: 600, letterSpacing: '.04em', marginBottom: 6 }}>
        ADAPTIVE COMPUTATIONAL OPTIMIZATION
      </div>
      <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.55, margin: '0 0 8px' }}>
        A window into the computational intelligence behind GLACIAL. Watch how classical mathematical
        algorithms and simulated quantum computations explore possible solutions, evaluate complex
        problems, and support computational optimization — no prior background required.
      </p>
      <p style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 }}>
        ATLAS is the adaptive computational-optimization infrastructure supporting this architecture —
        not an independent financial trading engine. GLACIAL Financial Intelligence is one application
        of that broader decision-intelligence architecture.
      </p>
      <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-muted)' }}>
        {modeInfo.detail} {atlasAvailable ? '' : '· ATLAS telemetry unavailable (showing recorded evidence).'}
      </div>
    </Card>
  )
}

/** §C — "What am I looking at?": live narration + the visual legend + the algorithm's viz meaning. */
export function WhatAmILookingAt({ narration, explanation, isQuantum }: {
  narration: string
  explanation: AlgorithmExplanation
  isQuantum: boolean
}) {
  return (
    <Card title="What am I looking at?">
      <div className="obs-narration" data-testid="obs-narration">{narration}</div>
      <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5, margin: '8px 0' }}>
        <strong>{explanation.name}.</strong> {explanation.vizInterpretation}
      </div>
      {isQuantum ? (
        <div className="obs-legend" data-testid="obs-legend">
          {QSPHERE_LEGEND.map((l) => (
            <div key={l.id} className="obs-legend__row">
              <span className="obs-legend__label">{l.label}</span>
              <span className="obs-legend__meaning">{l.meaning}</span>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          This is a classical optimization workload — there is no quantum state, so no Q-sphere is shown.
          The convergence of the objective is the genuine computation to watch.
        </div>
      )}
    </Card>
  )
}

/** §D — "What is ATLAS doing?": objective, current stage, metric interpretation, results. */
export function WhatIsAtlasDoing({ explanation, optimization }: {
  explanation: AlgorithmExplanation
  optimization: OptimizationView | null
}) {
  return (
    <Card title="What is ATLAS doing?">
      <dl className="obs-kv">
        <dt>Purpose</dt><dd>{explanation.purpose}</dd>
        <dt>How to read the numbers</dt><dd>{explanation.metrics}</dd>
        <dt>Expected result</dt><dd>{explanation.expectedResults}</dd>
      </dl>
      {optimization && (
        <div style={{ marginTop: 8, borderTop: '1px solid var(--divider)', paddingTop: 8, fontSize: 11.5 }}>
          <div style={{ color: 'var(--text-muted)', marginBottom: 4 }}>Genuine result for this run</div>
          <div className="num" style={{ color: 'var(--text-primary)' }}>
            objective {optimization.objective_value ?? '—'}
            {optimization.optimality_gap != null && <> · gap {optimization.optimality_gap}</>}
            {optimization.convergence && <> · {optimization.convergence}</>}
            {optimization.selected_algorithm && <> · {optimization.selected_algorithm}</>}
          </div>
        </div>
      )}
    </Card>
  )
}

function ApplicationList({ title, items }: { title: string; items: ApplicationItem[] }) {
  const tone = (s: ApplicationItem['status']) =>
    s === 'implemented' ? 'ok' : s === 'demonstrated' ? 'accent' : 'stale'
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.05em', color: 'var(--text-muted)', marginBottom: 4 }}>{title}</div>
      {items.map((a) => (
        <div key={a.title} className="obs-app__row">
          <Pill tone={tone(a.status)}>{a.status}</Pill>
          <span><strong>{a.title}.</strong> <span className="muted">{a.description}</span></span>
        </div>
      ))}
    </div>
  )
}

/** §E — "Why does this matter?": financial + broader applications (honestly tagged) + limitations. */
export function WhyDoesThisMatter({ explanation }: { explanation: AlgorithmExplanation }) {
  return (
    <Card title="Why does this matter?">
      <ApplicationList title="GLACIAL financial intelligence (illustrative / demonstrated)" items={FINANCIAL_APPLICATIONS} />
      <ApplicationList title="Broader decision intelligence (illustrative)" items={BROADER_APPLICATIONS} />
      <div style={{ marginTop: 6, borderTop: '1px solid var(--divider)', paddingTop: 6 }}>
        <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.05em', color: 'var(--text-muted)', marginBottom: 2 }}>Limitations</div>
        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{explanation.limitations}</div>
        <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4 }}>
          Simulated quantum computation (not physical hardware); verified by a local harness, not independent
          STRIX. Nothing here implies quantum advantage or guaranteed financial returns.
        </div>
      </div>
    </Card>
  )
}

/** §G — "Understand the science": expandable Level-2 modules + a searchable glossary + concepts. */
export function UnderstandTheScience() {
  const [q, setQ] = useState('')
  const terms = useMemo(() => searchGlossary(q), [q])
  return (
    <Card title="Understand the science">
      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8 }}>
        Expandable explanations — no prior quantum, mathematics, or finance knowledge needed.
      </div>
      {EDUCATIONAL_MODULES.map((m) => (
        <details key={m.id} className="obs-edu__module">
          <summary>{m.title}</summary>
          {m.body.map((p, i) => <p key={i} style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.5, margin: '6px 0' }}>{p}</p>)}
        </details>
      ))}
      <details className="obs-edu__module">
        <summary>Q-sphere concepts</summary>
        {QSPHERE_CONCEPTS.map((c) => (
          <div key={c.id} style={{ margin: '6px 0' }}>
            <div style={{ fontWeight: 600, fontSize: 11.5 }}>{c.term}</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{c.plain}</div>
          </div>
        ))}
      </details>
      <details className="obs-edu__module" open>
        <summary>Scientific glossary</summary>
        <input className="cengine-input" placeholder="Search terms…" value={q} onChange={(e) => setQ(e.target.value)}
          aria-label="Search the scientific glossary" style={{ margin: '6px 0' }} />
        {terms.length === 0 && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>No matching terms.</div>}
        {terms.map((t) => (
          <div key={t.term} style={{ margin: '5px 0' }}>
            <span style={{ fontWeight: 600, fontSize: 11.5 }}>{t.term}</span>
            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}> — {t.definition}</span>
          </div>
        ))}
      </details>
    </Card>
  )
}
